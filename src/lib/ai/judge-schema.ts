// AI judge result contract + STRICT validation, for every rubric:
//   * debate  — rubric v2, six dimensions (天機裁決)
//   * banter  — rubric banter-v1, five dimensions (修嘴裁決)
//
// Every provider (Gemini / OpenAI or the explicit mock) must produce this
// shape. Missing / malformed fields are rejected — never filled with
// placeholder text. Totals are computed on the server from the dimension
// scores, the winner must agree with those totals, and every citation is
// checked against the actual transcript (seq + side + verbatim quote).

export const RUBRIC_VERSION = "v2";

/** Debate rubric (six dimensions, 100 points). */
export const RUBRIC = [
  { key: "argument_evidence", label: "立論與舉證", max: 25 },
  { key: "rebuttal_clash", label: "反駁與攻防", max: 25 },
  { key: "cross_examination", label: "質詢與答辯", max: 15 },
  { key: "logic", label: "邏輯分析", max: 20 },
  { key: "structure_delivery", label: "結構與表達", max: 10 },
  { key: "rules_conduct", label: "規則與風度", max: 5 },
] as const;

export type DimensionKey = (typeof RUBRIC)[number]["key"];

export const BANTER_RUBRIC_VERSION = "banter-v1";

/** Banter rubric (five dimensions, 100 points): wit and comebacks, not essays. */
export const BANTER_RUBRIC_DIMENSIONS = [
  { key: "humor", label: "幽默梗力", max: 25 },
  { key: "comeback", label: "接招反擊", max: 25 },
  { key: "punchline", label: "犀利金句", max: 20 },
  { key: "on_topic", label: "扣題立場", max: 15 },
  { key: "conduct", label: "風度底線", max: 15 },
] as const;

export type BanterDimensionKey = (typeof BANTER_RUBRIC_DIMENSIONS)[number]["key"];

export interface RubricDimension<K extends string = string> {
  readonly key: K;
  readonly label: string;
  readonly max: number;
}

export interface JudgeRubric<K extends string = string> {
  version: string;
  /** Short name used in UI copy, e.g. 「六項評分」. */
  countLabel: string;
  dimensions: readonly RubricDimension<K>[];
}

export const DEBATE_RUBRIC: JudgeRubric<DimensionKey> = { version: RUBRIC_VERSION, countLabel: "六項", dimensions: RUBRIC };
export const BANTER_RUBRIC: JudgeRubric<BanterDimensionKey> = {
  version: BANTER_RUBRIC_VERSION,
  countLabel: "五項",
  dimensions: BANTER_RUBRIC_DIMENSIONS,
};

/** Rubric a match of this mode is judged with. */
export function rubricForMode(mode: string | null | undefined): JudgeRubric {
  return mode === "banter" ? BANTER_RUBRIC : DEBATE_RUBRIC;
}

/** Rubric a stored verdict was produced with (null / v1 / v2 → debate). */
export function rubricForVersion(version: string | null | undefined): JudgeRubric {
  return version === BANTER_RUBRIC_VERSION ? BANTER_RUBRIC : DEBATE_RUBRIC;
}

export interface DimensionScore {
  score: number;
  reason: string;
}
export type SideScores<K extends string> = Record<K, DimensionScore>;
export type SideDimensionScores = SideScores<DimensionKey>;

export interface KeyClash {
  issue: string;
  pro_view: string;
  con_view: string;
  verdict: "pro" | "con" | "even";
  analysis: string;
  evidence_seqs: number[];
}

export interface Citation {
  seq: number;
  side: "pro" | "con";
  quote: string;
  usage: string;
}

export interface ActionSideAnalysis {
  claim: number;
  rebuttal: number;
  question: number;
  flaw: number;
  comment: string;
}

export interface JudgeResult<K extends string = DimensionKey> {
  rubric_version: string;
  winner_side: "pro" | "con" | "draw";
  /** Server-computed: sum of the rubric's dimension scores. */
  pro_score: number;
  con_score: number;
  dimension_scores: { pro: SideScores<K>; con: SideScores<K> };
  summary: string;
  key_reasoning: string;
  key_clashes: KeyClash[];
  citations: Citation[];
  pro_feedback: string;
  con_feedback: string;
  improvements: { pro: string[]; con: string[] };
  best_arguments: { pro: string[]; con: string[] };
  weaknesses: { pro: string[]; con: string[] };
  action_analysis: { pro: ActionSideAnalysis; con: ActionSideAnalysis };
}

/** Transcript the verdict must be grounded in (what the judge actually saw). */
export interface ValidationContext {
  messages: { seq: number; side: "pro" | "con"; content: string }[];
}

export interface ValidationAudit {
  dropped_citations: number;
  dropped_evidence_seqs: number;
}

/** A draw is only allowed when the score gap is strictly below this. */
export const DRAW_MAX_GAP = 3;
export const MAX_LIST_ITEMS = 5;
export const MAX_CLASHES = 5;
export const MAX_CITATIONS = 10;

const LIMITS = {
  summary: 1500,
  feedback: 1500,
  key_reasoning: 2500,
  reason: 400,
  list_item: 400,
  comment: 600,
  clash_text: 600,
  quote: 300,
  usage: 300,
};
const MAX_ACTION_COUNT = 10_000;

export type ValidationResult<K extends string = DimensionKey> =
  | { ok: true; result: JudgeResult<K>; audit: ValidationAudit }
  | { ok: false; error: string };

class Invalid extends Error {}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function text(v: unknown, path: string, max: number): string {
  if (typeof v !== "string") throw new Invalid(`${path} 必須是字串`);
  const t = v.trim();
  if (!t) throw new Invalid(`${path} 不可為空`);
  if (t.length > max) throw new Invalid(`${path} 超過 ${max} 字上限`);
  return t;
}

function int(v: unknown, path: string, min: number, max: number): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
    throw new Invalid(`${path} 必須是 ${min}-${max} 的整數`);
  }
  return v;
}

function list(v: unknown, path: string, minItems = 0): string[] {
  if (!Array.isArray(v)) throw new Invalid(`${path} 必須是陣列`);
  if (v.length > MAX_LIST_ITEMS) throw new Invalid(`${path} 最多 ${MAX_LIST_ITEMS} 項`);
  if (v.length < minItems) throw new Invalid(`${path} 至少需要 ${minItems} 項`);
  return v.map((item, i) => text(item, `${path}[${i}]`, LIMITS.list_item));
}

function sidePair<T>(v: unknown, path: string, each: (x: unknown, p: string) => T): { pro: T; con: T } {
  if (!isRecord(v)) throw new Invalid(`${path} 缺失或格式錯誤`);
  return { pro: each(v.pro, `${path}.pro`), con: each(v.con, `${path}.con`) };
}

function sideScores<K extends string>(v: unknown, path: string, dims: readonly RubricDimension<K>[]): SideScores<K> {
  if (!isRecord(v)) throw new Invalid(`${path} 缺失或格式錯誤`);
  const out = {} as SideScores<K>;
  for (const dim of dims) {
    const d = v[dim.key];
    if (!isRecord(d)) throw new Invalid(`${path}.${dim.key} 缺失`);
    out[dim.key] = {
      score: int(d.score, `${path}.${dim.key}.score`, 0, dim.max),
      reason: text(d.reason, `${path}.${dim.key}.reason`, LIMITS.reason),
    };
  }
  return out;
}

function actionSide(v: unknown, path: string): ActionSideAnalysis {
  if (!isRecord(v)) throw new Invalid(`${path} 缺失或格式錯誤`);
  return {
    claim: int(v.claim, `${path}.claim`, 0, MAX_ACTION_COUNT),
    rebuttal: int(v.rebuttal, `${path}.rebuttal`, 0, MAX_ACTION_COUNT),
    question: int(v.question, `${path}.question`, 0, MAX_ACTION_COUNT),
    flaw: int(v.flaw, `${path}.flaw`, 0, MAX_ACTION_COUNT),
    comment: text(v.comment, `${path}.comment`, LIMITS.comment),
  };
}

/** Sum of one side's dimension scores (whatever rubric produced them). */
export function sumScores(s: Record<string, DimensionScore>): number {
  return Object.values(s).reduce((acc, d) => acc + d.score, 0);
}

/** Winner implied by totals; null when either side could legitimately win (near-tie). */
export function isWinnerConsistent(winner: JudgeResult["winner_side"], pro: number, con: number): boolean {
  const diff = pro - con;
  if (winner === "pro") return diff > 0;
  if (winner === "con") return diff < 0;
  return Math.abs(diff) < DRAW_MAX_GAP;
}

/** Whitespace-insensitive form used to match quotes against speeches. */
export function normalizeForQuote(s: string): string {
  return s
    .replace(/…［本則過長，已截斷］$/u, "")
    .replace(/[\s　]+/gu, "")
    .toLowerCase();
}

/** Debate verdict (rubric v2). */
export function validateJudgeResult(raw: unknown, ctx: ValidationContext): ValidationResult<DimensionKey> {
  return validateVerdict(raw, ctx, DEBATE_RUBRIC);
}

export function validateVerdict<K extends string>(
  raw: unknown,
  ctx: ValidationContext,
  rubric: JudgeRubric<K>
): ValidationResult<K> {
  try {
    if (!isRecord(raw)) throw new Invalid("裁決結果不是物件");

    const winner = raw.winner_side;
    if (winner !== "pro" && winner !== "con" && winner !== "draw") {
      throw new Invalid("winner_side 不合法");
    }

    const dimension_scores = sidePair(raw.dimension_scores, "dimension_scores", (v, p) =>
      sideScores(v, p, rubric.dimensions)
    );
    const proScore = sumScores(dimension_scores.pro);
    const conScore = sumScores(dimension_scores.con);
    if (!isWinnerConsistent(winner, proScore, conScore)) {
      throw new Invalid(`winner_side=${winner} 與${rubric.countLabel}總分（正 ${proScore}／反 ${conScore}）矛盾`);
    }

    const bySeq = new Map(ctx.messages.map((m) => [m.seq, m]));

    // ── citations: must quote real speeches of the stated side ──
    if (!Array.isArray(raw.citations)) throw new Invalid("citations 必須是陣列");
    if (raw.citations.length > MAX_CITATIONS) throw new Invalid(`citations 最多 ${MAX_CITATIONS} 項`);
    const validCitations: Citation[] = [];
    let dropped = 0;
    raw.citations.forEach((c, i) => {
      if (!isRecord(c)) throw new Invalid(`citations[${i}] 格式錯誤`);
      const seq = int(c.seq, `citations[${i}].seq`, 1, 1_000_000);
      const side = c.side;
      if (side !== "pro" && side !== "con") throw new Invalid(`citations[${i}].side 不合法`);
      const quote = text(c.quote, `citations[${i}].quote`, LIMITS.quote);
      const usage = text(c.usage, `citations[${i}].usage`, LIMITS.usage);
      const msg = bySeq.get(seq);
      const nq = normalizeForQuote(quote);
      if (msg && msg.side === side && nq.length >= 2 && normalizeForQuote(msg.content).includes(nq)) {
        validCitations.push({ seq, side, quote, usage });
      } else {
        dropped += 1;
      }
    });
    for (const side of ["pro", "con"] as const) {
      const spoke = ctx.messages.some((m) => m.side === side);
      if (spoke && !validCitations.some((c) => c.side === side)) {
        throw new Invalid(`缺少${side === "pro" ? "正方" : "反方"}的有效發言引用`);
      }
    }
    if (raw.citations.length > 0 && validCitations.length * 2 < raw.citations.length) {
      throw new Invalid("過半引用無法對應到實際發言");
    }

    // ── key clashes: evidence seqs must exist ──
    if (!Array.isArray(raw.key_clashes)) throw new Invalid("key_clashes 必須是陣列");
    const needClash = ctx.messages.length > 0 ? 1 : 0;
    if (raw.key_clashes.length < needClash || raw.key_clashes.length > MAX_CLASHES) {
      throw new Invalid(`key_clashes 需 ${needClash}-${MAX_CLASHES} 項`);
    }
    let droppedSeqs = 0;
    const key_clashes: KeyClash[] = raw.key_clashes.map((k, i) => {
      const p = `key_clashes[${i}]`;
      if (!isRecord(k)) throw new Invalid(`${p} 格式錯誤`);
      if (k.verdict !== "pro" && k.verdict !== "con" && k.verdict !== "even") {
        throw new Invalid(`${p}.verdict 不合法`);
      }
      if (!Array.isArray(k.evidence_seqs)) throw new Invalid(`${p}.evidence_seqs 必須是陣列`);
      const seqs = k.evidence_seqs.map((s, j) => int(s, `${p}.evidence_seqs[${j}]`, 1, 1_000_000));
      const kept = [...new Set(seqs.filter((s) => bySeq.has(s)))];
      droppedSeqs += seqs.length - kept.length;
      return {
        issue: text(k.issue, `${p}.issue`, LIMITS.clash_text),
        pro_view: text(k.pro_view, `${p}.pro_view`, LIMITS.clash_text),
        con_view: text(k.con_view, `${p}.con_view`, LIMITS.clash_text),
        verdict: k.verdict,
        analysis: text(k.analysis, `${p}.analysis`, LIMITS.clash_text),
        evidence_seqs: kept,
      };
    });

    return {
      ok: true,
      audit: { dropped_citations: dropped, dropped_evidence_seqs: droppedSeqs },
      result: {
        rubric_version: rubric.version,
        winner_side: winner,
        pro_score: proScore,
        con_score: conScore,
        dimension_scores,
        summary: text(raw.summary, "summary", LIMITS.summary),
        key_reasoning: text(raw.key_reasoning, "key_reasoning", LIMITS.key_reasoning),
        key_clashes,
        citations: validCitations,
        pro_feedback: text(raw.pro_feedback, "pro_feedback", LIMITS.feedback),
        con_feedback: text(raw.con_feedback, "con_feedback", LIMITS.feedback),
        improvements: sidePair(raw.improvements, "improvements", (v, p) => list(v, p, 1)),
        best_arguments: sidePair(raw.best_arguments, "best_arguments", (v, p) => list(v, p)),
        weaknesses: sidePair(raw.weaknesses, "weaknesses", (v, p) => list(v, p)),
        action_analysis: sidePair(raw.action_analysis, "action_analysis", actionSide),
      },
    };
  } catch (err) {
    if (err instanceof Invalid) return { ok: false, error: err.message };
    throw err;
  }
}
