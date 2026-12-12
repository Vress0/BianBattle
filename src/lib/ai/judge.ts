// 天機裁決 engine — dispatches to the provider chosen by resolveJudgeProvider()
// and to the verdict kind chosen by the match mode (debate: 天機裁決 rubric v2;
// banter: 修嘴裁決 rubric banter-v1).
// SERVER-ONLY: keys are read from process.env and never reach the client.
//
// There is NO automatic fallback: if the configured provider is missing or
// fails, the caller records a failed judgement. The mock judge runs only when
// AI_JUDGE_PROVIDER=mock is set explicitly; its verdicts are stored with
// provider="mock" so the UI and API label them as test output.

import type { JudgeInput, JudgeInputMessage } from "@/lib/ai/judge-prompt";
import {
  RUBRIC,
  validateVerdict,
  type ActionSideAnalysis,
  type JudgeResult,
  type SideDimensionScores,
  type ValidationAudit,
} from "@/lib/ai/judge-schema";
import {
  judgePromptSpecFor,
  runGeminiJudge,
  validationContextOf,
  type GeminiJudgeOutcome,
} from "@/lib/ai/gemini-judge";
import { mockBanterJudge } from "@/lib/ai/banter/banter-judge-prompt";
import type { GeminiGenerate } from "@/lib/ai/gemini-client";
import { createJsonGenerate } from "@/lib/ai/transport";
import { JudgeError } from "@/lib/ai/judge-errors";
import type { ResolvedJudgeProvider } from "@/lib/ai/judge-provider";
import { aggregatePasses, type ConsistencyReport } from "@/lib/ai/judge-aggregate";

export type ReadyJudgeProvider = Extract<ResolvedJudgeProvider, { ok: true }>;

export interface JudgeRunOutcome {
  provider: "gemini" | "openai" | "mock";
  model: string;
  /** Debate (rubric v2) or banter (banter-v1) verdict; see result.rubric_version. */
  result: JudgeResult<string>;
  audit: ValidationAudit;
  consistency: ConsistencyReport;
  attempts: number;
  usage: { promptTokens: number | null; outputTokens: number | null; totalTokens: number | null } | null;
  failedAttempts: { attempt: number; code: string; detail: string | null }[];
}

export interface RunJudgeDeps {
  /** Override the model transport (tests). */
  geminiGenerate?: GeminiGenerate;
}

export async function runJudge(
  input: JudgeInput,
  provider: ReadyJudgeProvider,
  deps: RunJudgeDeps = {}
): Promise<JudgeRunOutcome> {
  const spec = judgePromptSpecFor(input.match.mode);

  if (provider.provider === "gemini" || provider.provider === "openai") {
    const generate = deps.geminiGenerate ?? createJsonGenerate(provider);
    const settled = await Promise.allSettled(
      Array.from({ length: provider.passes }, () => runGeminiJudge(input, { model: provider.model, generate, spec }))
    );
    const ok = settled
      .filter((s): s is PromiseFulfilledResult<GeminiJudgeOutcome<string>> => s.status === "fulfilled")
      .map((s) => s.value);
    if (ok.length === 0) {
      // Every pass failed — surface the first failure (keeps attempt count).
      throw (settled[0] as PromiseRejectedResult).reason;
    }
    const { result, consistency } = aggregatePasses(ok.map((o) => o.result), provider.passes);
    const sum = (k: "promptTokens" | "outputTokens" | "totalTokens") =>
      ok.reduce<number | null>((acc, o) => (o.usage[k] === null ? acc : (acc ?? 0) + (o.usage[k] as number)), null);
    return {
      provider: provider.provider,
      model: provider.model,
      result,
      audit: {
        dropped_citations: ok.reduce((s, o) => s + o.audit.dropped_citations, 0),
        dropped_evidence_seqs: ok.reduce((s, o) => s + o.audit.dropped_evidence_seqs, 0),
      },
      consistency,
      attempts: ok.reduce((s, o) => s + o.attempts, 0),
      usage: { promptTokens: sum("promptTokens"), outputTokens: sum("outputTokens"), totalTokens: sum("totalTokens") },
      failedAttempts: ok.flatMap((o) => o.failedAttempts),
    };
  }

  // Explicit mock mode — still goes through the same strict validator.
  const raw = input.match.mode === "banter" ? mockBanterJudge(input) : mockJudge(input);
  const validated = validateVerdict(raw, validationContextOf(input), spec.rubric);
  if (!validated.ok) {
    throw new JudgeError("invalid_output", `mock judge produced invalid output: ${validated.error}`);
  }
  return {
    provider: "mock",
    model: provider.model,
    result: validated.result,
    audit: validated.audit,
    consistency: {
      passes_requested: 1,
      passes_succeeded: 1,
      winners: [validated.result.winner_side],
      totals: [{ pro: validated.result.pro_score, con: validated.result.con_score }],
      winner_agreement: null,
      max_dimension_gap: null,
    },
    attempts: 1,
    usage: null,
    failedAttempts: [],
  };
}

// ─── Mock judge (explicit test mode only) ─────────────────────────────────────
// Deterministic tallies over the transcript mapped onto the six rubric
// dimensions. Every text field says it is a MOCK verdict.

const FLAW_HINTS = ["矛盾", "漏洞", "證據", "前後", "偷換", "循環", "不一致", "雙標", "跳躍", "以偏概全"];
const REBUT_HINTS = ["但", "並非", "不成立", "反而", "然而", "錯", "並不能", "無法證明", "站不住"];
const MOCK_TAG = "（MOCK 測試裁決：依出招統計規則產生，非真實 AI 判斷）";

interface SideStats {
  msgs: JudgeInputMessage[];
  count: number;
  chars: number;
  types: { claim: number; rebuttal: number; question: number; flaw: number };
  phases: Set<string>;
  hasClosing: boolean;
  rebutHintCount: number;
  flawHintCount: number;
  questionMarks: number;
}

function collect(messages: JudgeInputMessage[], side: "pro" | "con"): SideStats {
  const msgs = messages.filter((m) => m.side === side);
  const types = { claim: 0, rebuttal: 0, question: 0, flaw: 0 };
  const phases = new Set<string>();
  let chars = 0;
  let rebutHintCount = 0;
  let flawHintCount = 0;
  let questionMarks = 0;
  let hasClosing = false;
  for (const m of msgs) {
    chars += m.content.length;
    if (m.phase) {
      phases.add(m.phase);
      if (m.phase.endsWith("_closing")) hasClosing = true;
    }
    if (m.message_type && m.message_type in types) types[m.message_type as keyof typeof types] += 1;
    if (REBUT_HINTS.some((h) => m.content.includes(h))) rebutHintCount += 1;
    if (FLAW_HINTS.some((h) => m.content.includes(h))) flawHintCount += 1;
    if (m.content.includes("？") || m.content.includes("?")) questionMarks += 1;
  }
  return { msgs, count: msgs.length, chars, types, phases, hasClosing, rebutHintCount, flawHintCount, questionMarks };
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));

function mockScores(st: SideStats): SideDimensionScores {
  const reason = (s: string) => `MOCK：${s}`;
  if (st.count === 0) {
    return Object.fromEntries(
      RUBRIC.map((d) => [d.key, { score: d.key === "rules_conduct" ? 3 : 0, reason: reason("本方未發言") }])
    ) as SideDimensionScores;
  }
  const avgLen = st.chars / st.count;
  return {
    argument_evidence: { score: clamp(st.types.claim * 5 + (avgLen > 40 ? 6 : 3), 0, 25), reason: reason(`論點類出招 ${st.types.claim} 次`) },
    rebuttal_clash: { score: clamp(st.types.rebuttal * 5 + st.rebutHintCount * 2, 0, 25), reason: reason(`反駁類出招 ${st.types.rebuttal} 次`) },
    cross_examination: { score: clamp(st.types.question * 4 + st.questionMarks, 0, 15), reason: reason(`含問句發言 ${st.questionMarks} 則`) },
    logic: { score: clamp(st.flawHintCount * 3 + st.types.flaw * 2 + 4, 0, 20), reason: reason(`指出漏洞的關鍵詞 ${st.flawHintCount} 則`) },
    structure_delivery: { score: clamp(st.phases.size * 1.5 + (st.hasClosing ? 3 : 0), 0, 10), reason: reason(`涵蓋 ${st.phases.size} 個階段`) },
    rules_conduct: { score: clamp(5 - (st.count > 40 ? 2 : 0) - (avgLen < 4 ? 2 : 0), 0, 5), reason: reason("未偵測到洗版") },
  };
}

function sum(s: SideDimensionScores): number {
  return RUBRIC.reduce((acc, d) => acc + s[d.key].score, 0);
}

export function mockJudge(input: JudgeInput): unknown {
  const pro = collect(input.messages, "pro");
  const con = collect(input.messages, "con");
  const ps = mockScores(pro);
  const cs = mockScores(con);
  const pt = sum(ps);
  const ct = sum(cs);
  const winner = Math.abs(pt - ct) < 3 ? "draw" : pt > ct ? "pro" : "con";
  const topic = input.match.topic ?? input.match.title;

  const cite = (st: SideStats, side: "pro" | "con") =>
    st.msgs.slice(0, 2).map((m) => ({
      seq: m.seq,
      side,
      quote: m.content.slice(0, 30),
      usage: "MOCK：依出招統計選出的發言，未經語意分析",
    }));
  const action = (st: SideStats): ActionSideAnalysis => ({ ...st.types, comment: "MOCK：僅統計玩家自選的出招類型" });
  const weak = (st: SideStats): string[] => {
    if (st.count === 0) return ["整場未發言"];
    const out: string[] = [];
    if (st.types.rebuttal === 0) out.push("缺乏對對方論證的正面反駁");
    if (!st.hasClosing) out.push("未把握結辯收束論點");
    if (st.chars / st.count < 15) out.push("發言過短，論證密度不足");
    return out.slice(0, 5);
  };
  const improve = (st: SideStats): string[] => {
    const w = weak(st).map((x) => `MOCK 建議：改善「${x}」`);
    return w.length > 0 ? w : ["MOCK 建議：嘗試在反駁中引用對方原話再拆解"];
  };
  const evidence = input.messages.slice(0, 2).map((m) => m.seq);

  return {
    winner_side: winner,
    dimension_scores: { pro: ps, con: cs },
    summary: `就「${topic}」一題，正方 ${pt} 分、反方 ${ct} 分。${MOCK_TAG}`,
    key_reasoning: `MOCK 模式依出招類型與關鍵詞計分，未理解論證內容。${MOCK_TAG}`,
    key_clashes:
      input.messages.length > 0
        ? [
            {
              issue: "MOCK：未進行實際爭點分析",
              pro_view: "MOCK：未分析",
              con_view: "MOCK：未分析",
              verdict: winner === "draw" ? "even" : winner,
              analysis: MOCK_TAG,
              evidence_seqs: evidence,
            },
          ]
        : [],
    citations: [...cite(pro, "pro"), ...cite(con, "con")],
    pro_feedback: `MOCK：正方共 ${pro.count} 則發言。`,
    con_feedback: `MOCK：反方共 ${con.count} 則發言。`,
    improvements: { pro: improve(pro), con: improve(con) },
    best_arguments: {
      pro: pro.msgs.slice(0, 2).map((m) => m.content.slice(0, 60)),
      con: con.msgs.slice(0, 2).map((m) => m.content.slice(0, 60)),
    },
    weaknesses: { pro: weak(pro), con: weak(con) },
    action_analysis: { pro: action(pro), con: action(con) },
  };
}
