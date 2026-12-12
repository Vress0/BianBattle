// Shared fixtures for AI unit tests (not imported by app code).

import { buildJudgeInput, type JudgeInput } from "@/lib/ai/judge-prompt";
import { validateJudgeResult, type JudgeResult } from "@/lib/ai/judge-schema";
import { buildBudgetedTranscript, type TranscriptSourceRow } from "@/lib/ai/judge-transcript";
import { resolveMatchPhases } from "@/lib/debate-formats";
import { validationContextOf } from "@/lib/ai/gemini-judge";

const PHASES = ["pro_opening", "con_opening", "pro_rebuttal", "con_rebuttal", "pro_closing", "con_closing"];

/** Builds `perPhase` messages for each classic phase, `len` chars each. */
export function makeRows(perPhase: number, len: number): TranscriptSourceRow[] {
  const rows: TranscriptSourceRow[] = [];
  let t = Date.UTC(2026, 0, 1);
  PHASES.forEach((phase) => {
    for (let i = 0; i < perPhase; i += 1) {
      const side = phase.startsWith("pro") ? "pro" : "con";
      const tag = `[${phase}#${i}]`;
      rows.push({
        id: `${phase}-${i}`,
        side,
        phase,
        message_type: "claim",
        content: (tag + "論".repeat(Math.max(0, len - tag.length))).slice(0, Math.max(len, tag.length)),
        created_at: new Date((t += 1000)).toISOString(),
      });
    }
  });
  return rows;
}

export function makeJudgeInput(rows: TranscriptSourceRow[] = makeRows(1, 40)): JudgeInput {
  return buildJudgeInput(
    {
      id: "match-1",
      title: "測試對戰",
      topic: "AI 生成內容是否應該強制標示？",
      pro_position: null,
      con_position: null,
      mode: "debate",
      ended_reason: "debate_finished",
    },
    { key: "classic", phases: resolveMatchPhases(null) },
    buildBudgetedTranscript(rows)
  );
}

const dims = (s: [number, number, number, number, number, number]) => ({
  argument_evidence: { score: s[0], reason: "立論清楚" },
  rebuttal_clash: { score: s[1], reason: "有回應對方" },
  cross_examination: { score: s[2], reason: "提問尚可" },
  logic: { score: s[3], reason: "推論大致成立" },
  structure_delivery: { score: s[4], reason: "條理清楚" },
  rules_conduct: { score: s[5], reason: "風度良好" },
});

/**
 * A well-formed raw model reply grounded in makeRows(1, 40):
 * seq 1 = pro_opening "[pro_opening#0]論…", seq 2 = con_opening "[con_opening#0]論…".
 * Totals: pro 76, con 60.
 */
export function rawJudgeOutput(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    winner_side: "pro",
    dimension_scores: { pro: dims([20, 18, 10, 15, 8, 5]), con: dims([15, 14, 8, 12, 7, 4]) },
    summary: "正方論證較完整，反方反駁不足。",
    key_reasoning: "正方在反駁階段有效回應反方主要質疑。",
    key_clashes: [
      {
        issue: "標示是否保障知情權",
        pro_view: "標示讓讀者知情",
        con_view: "標示成本過高",
        verdict: "pro",
        analysis: "正方提出具體情境，反方未回應。",
        evidence_seqs: [1, 2],
      },
    ],
    citations: [
      { seq: 1, side: "pro", quote: "[pro_opening#0]論論", usage: "正方核心主張" },
      { seq: 2, side: "con", quote: "[con_opening#0]", usage: "反方核心主張" },
    ],
    pro_feedback: "立論清楚，可再補充證據。",
    con_feedback: "反駁需更針對正方核心論點。",
    improvements: { pro: ["補上具體數據"], con: ["先複述正方論點再拆解"] },
    best_arguments: { pro: ["AI 標示能保障知情權"], con: ["強制標示成本過高"] },
    weaknesses: { pro: ["例證不足"], con: ["未回應知情權論點"] },
    action_analysis: {
      pro: { claim: 2, rebuttal: 1, question: 1, flaw: 0, comment: "攻守平衡" },
      con: { claim: 2, rebuttal: 0, question: 0, flaw: 1, comment: "缺乏反駁" },
    },
    ...overrides,
  };
}

/** Validated JudgeResult for the default fixture input. */
export function validJudgeResult(overrides: Record<string, unknown> = {}): JudgeResult {
  const v = validateJudgeResult(rawJudgeOutput(overrides), validationContextOf(makeJudgeInput()));
  if (!v.ok) throw new Error(`fixture invalid: ${v.error}`);
  return v.result;
}
