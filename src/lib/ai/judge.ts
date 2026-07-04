// 天機裁決 engine — provider abstraction with a fully working mock.
// SERVER-ONLY: imported by API routes; keys are read from process.env and
// never reach the client.
//
// AI_JUDGE_PROVIDER = mock | openai | gemini | anthropic  (default: mock)
// AI_JUDGE_MODEL    = optional model override
// OPENAI_API_KEY / GEMINI_API_KEY / ANTHROPIC_API_KEY
//
// The Gemini provider is wired. Missing keys and unimplemented providers fall
// back to mock so the flow still works and the build never requires env.

import type { JudgeInput, JudgeInputMessage } from "@/lib/ai/judge-prompt";
import type { JudgeResult, ActionSideAnalysis } from "@/lib/ai/judge-schema";
import { getGeminiJudgeModel, runGeminiJudge } from "@/lib/ai/gemini-judge";

export type JudgeProvider = "mock" | "openai" | "gemini" | "anthropic";

interface ResolvedProvider {
  provider: JudgeProvider;
  model: string;
  note: string | null;
}

export function resolveJudgeProvider(): ResolvedProvider {
  const requestedRaw = (process.env.AI_JUDGE_PROVIDER ?? "mock").trim().toLowerCase();
  const requested: JudgeProvider =
    requestedRaw === "gemini" || requestedRaw === "openai" || requestedRaw === "anthropic" || requestedRaw === "mock"
      ? requestedRaw
      : "mock";

  if (requested === "mock") {
    return { provider: "mock", model: "mock", note: null };
  }

  if (requested === "gemini") {
    if (process.env.GEMINI_API_KEY?.trim()) {
      return { provider: "gemini", model: getGeminiJudgeModel(), note: null };
    }
    return {
      provider: "mock",
      model: "mock-fallback",
      note: "gemini 未設定 API key，已回退 mock",
    };
  }

  // Other providers are still placeholders.
  return {
    provider: "mock",
    model: "mock-fallback",
    note: `${requested} provider 尚未實作，已回退 mock`,
  };
}

export async function runJudge(input: JudgeInput): Promise<{
  provider: JudgeProvider;
  model: string;
  providerNote: string | null;
  result: JudgeResult;
}> {
  const resolved = resolveJudgeProvider();
  if (resolved.provider === "gemini") {
    const { model, result } = await runGeminiJudge(input);
    return { provider: "gemini", model, providerNote: null, result };
  }

  const result = mockJudge(input);
  return { provider: resolved.provider, model: resolved.model, providerNote: resolved.note, result };
}

// ─── Mock judge ───────────────────────────────────────────────────────────────
// Deterministic tallies over the transcript, scored against the same rubric
// buckets the real prompt uses. Honest about being a dev-mode verdict.

const FLAW_HINTS = ["矛盾", "漏洞", "證據", "前後", "偷換", "循環", "不一致", "雙標", "跳躍", "以偏概全"];
const REBUT_HINTS = ["但", "並非", "不成立", "反而", "然而", "錯", "並不能", "無法證明", "站不住"];

interface SideStats {
  msgs: JudgeInputMessage[];
  count: number;
  chars: number;
  types: { claim: number; rebuttal: number; question: number; flaw: number };
  phases: Set<string>;
  hasClosing: boolean;
  flawHintRatio: number;
  rebutHintCount: number;
  questionMarks: number;
}

function collect(messages: JudgeInputMessage[], side: "pro" | "con"): SideStats {
  const msgs = messages.filter((m) => m.side === side);
  const types = { claim: 0, rebuttal: 0, question: 0, flaw: 0 };
  const phases = new Set<string>();
  let chars = 0;
  let flawWithHints = 0;
  let rebutHintCount = 0;
  let questionMarks = 0;
  let hasClosing = false;

  for (const m of msgs) {
    chars += m.content.length;
    if (m.phase) {
      phases.add(m.phase);
      if (m.phase.endsWith("_closing")) hasClosing = true;
    }
    if (m.message_type && m.message_type in types) {
      types[m.message_type as keyof typeof types] += 1;
      if (m.message_type === "flaw" && FLAW_HINTS.some((h) => m.content.includes(h))) flawWithHints += 1;
    }
    if (REBUT_HINTS.some((h) => m.content.includes(h))) rebutHintCount += 1;
    if (m.content.includes("？") || m.content.includes("?")) questionMarks += 1;
  }

  return {
    msgs,
    count: msgs.length,
    chars,
    types,
    phases,
    hasClosing,
    flawHintRatio: types.flaw > 0 ? flawWithHints / types.flaw : 0,
    rebutHintCount,
    questionMarks,
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

interface Buckets {
  claim: number;    // /25
  rebuttal: number; // /25
  question: number; // /15
  flaw: number;     // /20
  structure: number; // /10
  conduct: number;  // /5
  total: number;
  flawAbuse: boolean;
  monotone: boolean;
}

function score(st: SideStats): Buckets {
  if (st.count === 0) {
    return { claim: 2, rebuttal: 2, question: 1, flaw: 1, structure: 1, conduct: 1, total: 8, flawAbuse: false, monotone: false };
  }
  const avgLen = st.chars / st.count;

  const claim = clamp(st.types.claim * 6 + (avgLen > 40 ? 7 : avgLen > 15 ? 4 : 1), 0, 25);
  const rebuttal = clamp(st.types.rebuttal * 6 + st.rebutHintCount * 2, 0, 25);
  const question = clamp(st.types.question * 5 + (st.questionMarks > 0 ? 2 : 0), 0, 15);

  // Flaw calls only count when the content actually points at a flaw;
  // spamming 破綻 with empty content zeroes the bucket.
  const flawAbuse = st.types.flaw >= 3 && st.flawHintRatio < 0.34;
  const flaw = flawAbuse
    ? 0
    : clamp(Math.round(st.types.flaw * 4 * st.flawHintRatio + st.flawHintRatio * 8 + st.rebutHintCount), 0, 20);

  const structure = clamp(Math.round((st.phases.size / 3) * 5) + (st.hasClosing ? 3 : 0) + (avgLen >= 10 && avgLen <= 400 ? 2 : 0), 0, 10);
  const conduct = clamp(5 - (st.count > 40 ? 2 : 0) - (avgLen < 4 ? 2 : 0), 0, 5);

  const typedTotal = st.types.claim + st.types.rebuttal + st.types.question + st.types.flaw;
  const maxType = Math.max(st.types.claim, st.types.rebuttal, st.types.question, st.types.flaw);
  const monotone = typedTotal >= 4 && maxType / typedTotal > 0.75;

  let total = claim + rebuttal + question + flaw + structure + conduct;
  if (monotone) total -= 4; // 出招過度單一
  total = clamp(Math.round(total), 0, 100);

  return { claim, rebuttal, question, flaw, structure, conduct, total, flawAbuse, monotone };
}

function bestLines(st: SideStats): string[] {
  return [...st.msgs]
    .sort((a, b) => {
      const rank = (m: JudgeInputMessage) =>
        (m.message_type === "claim" || m.message_type === "flaw" ? 1000 : 0) + m.content.length;
      return rank(b) - rank(a);
    })
    .slice(0, 2)
    .map((m) => (m.content.length > 60 ? `${m.content.slice(0, 60)}…` : m.content));
}

function weaknessLines(st: SideStats, b: Buckets): string[] {
  const out: string[] = [];
  if (st.count === 0) return ["整場未出招"];
  if (st.types.rebuttal === 0) out.push("缺乏對對方論證的正面反駁");
  if (!st.hasClosing && st.phases.size > 0) out.push("未把握結辯收束論點");
  if (b.flawAbuse) out.push("大量宣稱破綻但內容未指出具體漏洞");
  if (b.monotone) out.push("出招類型過度單一，攻防缺乏變化");
  if (st.chars / st.count < 10) out.push("發言過短，論證密度不足");
  return out.slice(0, 4);
}

function sideComment(st: SideStats, b: Buckets): string {
  if (st.count === 0) return "未出招，無從分析。";
  if (b.flawAbuse) return "頻繁點「破綻」但多數內容未指出實際漏洞，反成失分點。";
  if (b.monotone) return "出招集中於單一類型，建議搭配追問與破綻擴大壓迫。";
  if (st.types.rebuttal >= 2 && st.types.claim >= 1) return "攻守兼備，論點與反駁配置均衡。";
  if (st.types.claim >= 2) return "以立論為主，反擊力道可再加強。";
  return "出招節奏尚可，可強化類型運用的策略性。";
}

function mockJudge(input: JudgeInput): JudgeResult {
  const pro = collect(input.messages, "pro");
  const con = collect(input.messages, "con");
  const pb = score(pro);
  const cb = score(con);

  const winner: JudgeResult["winner_side"] =
    Math.abs(pb.total - cb.total) < 3 ? "draw" : pb.total > cb.total ? "pro" : "con";

  const topicName = input.match.topic ?? input.match.title;
  const winnerText =
    winner === "draw"
      ? "雙方勢均力敵，判為平局"
      : winner === "pro"
        ? `正方 ${input.players.pro} 較優`
        : `反方 ${input.players.con} 較優`;

  const feedback = (name: string, st: SideStats, b: Buckets): string => {
    if (st.count === 0) return `${name} 整場未發言，無法取得評分優勢。`;
    const strengths: string[] = [];
    if (b.claim >= 15) strengths.push("立論清晰");
    if (b.rebuttal >= 15) strengths.push("反駁有針對性");
    if (b.question >= 8) strengths.push("追問具壓迫感");
    if (b.flaw >= 10) strengths.push("破綻洞察到位");
    const weak = weaknessLines(st, b)[0] ?? "可再強化論證深度";
    return `${strengths.length > 0 ? strengths.join("、") : "有基本攻防"}；改進方向：${weak}。`;
  };

  const toAnalysis = (st: SideStats, b: Buckets): ActionSideAnalysis => ({
    claim: st.types.claim,
    rebuttal: st.types.rebuttal,
    question: st.types.question,
    flaw: st.types.flaw,
    comment: sideComment(st, b),
  });

  return {
    winner_side: winner,
    pro_score: pb.total,
    con_score: cb.total,
    summary: `就「${topicName}」一題，正方得 ${pb.total} 分、反方得 ${cb.total} 分，${winnerText}。（開發模式裁決：依出招統計與規則評估，非正式 AI 判斷）`,
    pro_feedback: feedback(input.players.pro, pro, pb),
    con_feedback: feedback(input.players.con, con, cb),
    key_reasoning: `評分依據六項規則：論點 ${pb.claim}:${cb.claim}、反駁 ${pb.rebuttal}:${cb.rebuttal}、追問 ${pb.question}:${cb.question}、破綻 ${pb.flaw}:${cb.flaw}、結構 ${pb.structure}:${cb.structure}、風度 ${pb.conduct}:${cb.conduct}。出招類型僅在內容相符時計分。`,
    best_arguments: { pro: bestLines(pro), con: bestLines(con) },
    weaknesses: { pro: weaknessLines(pro, pb), con: weaknessLines(con, cb) },
    action_analysis: { pro: toAnalysis(pro, pb), con: toAnalysis(con, cb) },
  };
}
