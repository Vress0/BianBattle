// AI judge result contract + defensive validation. Every provider (mock or a
// real LLM) must produce exactly this shape; anything else → the judgement is
// stored as failed instead of half-written.

export interface ActionSideAnalysis {
  claim: number;
  rebuttal: number;
  question: number;
  flaw: number;
  comment: string;
}

export interface JudgeResult {
  winner_side: "pro" | "con" | "draw";
  pro_score: number;
  con_score: number;
  summary: string;
  pro_feedback: string;
  con_feedback: string;
  key_reasoning: string;
  best_arguments: { pro: string[]; con: string[] };
  weaknesses: { pro: string[]; con: string[] };
  action_analysis: { pro: ActionSideAnalysis; con: ActionSideAnalysis };
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === "string");
}

function isSideAnalysis(v: unknown): v is ActionSideAnalysis {
  if (typeof v !== "object" || v === null) return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.claim === "number" &&
    typeof o.rebuttal === "number" &&
    typeof o.question === "number" &&
    typeof o.flaw === "number" &&
    typeof o.comment === "string"
  );
}

export function validateJudgeResult(raw: unknown): { ok: true; result: JudgeResult } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null) {
    return { ok: false, error: "裁決結果不是物件" };
  }
  const o = raw as Record<string, unknown>;

  if (o.winner_side !== "pro" && o.winner_side !== "con" && o.winner_side !== "draw") {
    return { ok: false, error: "winner_side 不合法" };
  }
  for (const key of ["pro_score", "con_score"] as const) {
    const v = o[key];
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 100) {
      return { ok: false, error: `${key} 必須是 0-100 的數字` };
    }
  }
  for (const key of ["summary", "pro_feedback", "con_feedback", "key_reasoning"] as const) {
    if (typeof o[key] !== "string" || (o[key] as string).length === 0) {
      return { ok: false, error: `${key} 缺失` };
    }
  }
  const ba = o.best_arguments as Record<string, unknown> | undefined;
  if (!ba || !isStringArray(ba.pro) || !isStringArray(ba.con)) {
    return { ok: false, error: "best_arguments 格式錯誤" };
  }
  const wk = o.weaknesses as Record<string, unknown> | undefined;
  if (!wk || !isStringArray(wk.pro) || !isStringArray(wk.con)) {
    return { ok: false, error: "weaknesses 格式錯誤" };
  }
  const aa = o.action_analysis as Record<string, unknown> | undefined;
  if (!aa || !isSideAnalysis(aa.pro) || !isSideAnalysis(aa.con)) {
    return { ok: false, error: "action_analysis 格式錯誤" };
  }

  const proScore = Math.round(o.pro_score as number);
  const conScore = Math.round(o.con_score as number);
  const winner = o.winner_side as JudgeResult["winner_side"];

  // Winner must be consistent with the scores (small gap → draw allowed)
  if (winner === "pro" && proScore < conScore) return { ok: false, error: "winner_side 與分數矛盾" };
  if (winner === "con" && conScore < proScore) return { ok: false, error: "winner_side 與分數矛盾" };

  return {
    ok: true,
    result: {
      winner_side: winner,
      pro_score: proScore,
      con_score: conScore,
      summary: o.summary as string,
      pro_feedback: o.pro_feedback as string,
      con_feedback: o.con_feedback as string,
      key_reasoning: o.key_reasoning as string,
      best_arguments: { pro: (ba.pro as string[]).slice(0, 5), con: (ba.con as string[]).slice(0, 5) },
      weaknesses: { pro: (wk.pro as string[]).slice(0, 5), con: (wk.con as string[]).slice(0, 5) },
      action_analysis: aa as unknown as JudgeResult["action_analysis"],
    },
  };
}
