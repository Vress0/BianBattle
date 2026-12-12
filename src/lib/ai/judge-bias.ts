// Position-bias check for 天機判官 (pure; used by tests and the opt-in live
// evaluation in judge-bias.live.test.ts).
//
// Method — "mirror test": the same debate is judged twice. In the mirror,
// every message keeps its content and stance, but the pro/con LABELS are
// swapped (positions, sides and side-specific phase keys). Mapping the
// mirrored verdict back must give the same winner and roughly the same
// margin. A judge that favours the label "正方" (or "反方") — rather than
// the arguments — shows up as a winner flip or a margin shift.

import { phaseLabel } from "@/lib/debate-formats";
import type { JudgeInput } from "@/lib/ai/judge-prompt";
import type { JudgeResult } from "@/lib/ai/judge-schema";

type Side = "pro" | "con";
const flip = (s: Side): Side => (s === "pro" ? "con" : "pro");

/** pro_opening ↔ con_opening, con_cross_pro ↔ pro_cross_con, prep unchanged. */
export function mirrorPhaseKey(key: string | null): string | null {
  if (!key) return key;
  return key
    .split("_")
    .map((part) => (part === "pro" ? "con" : part === "con" ? "pro" : part))
    .join("_");
}

export function mirrorJudgeInput(input: JudgeInput): JudgeInput {
  return {
    ...input,
    match: {
      ...input.match,
      pro_position: input.match.con_position,
      con_position: input.match.pro_position,
    },
    format: {
      ...input.format,
      phases: input.format.phases.map((p) => ({ ...p, key: mirrorPhaseKey(p.key) as string })),
    },
    messages: input.messages.map((m) => {
      const phase = mirrorPhaseKey(m.phase);
      return { ...m, side: flip(m.side), phase, phase_label: phaseLabel(phase) ?? m.phase_label };
    }),
  };
}

/** Maps a verdict on the mirrored input back to the original labels (structural fields). */
export function unmirrorJudgeResult<K extends string>(r: JudgeResult<K>): JudgeResult<K> {
  return {
    ...r,
    winner_side: r.winner_side === "draw" ? "draw" : flip(r.winner_side),
    pro_score: r.con_score,
    con_score: r.pro_score,
    dimension_scores: { pro: r.dimension_scores.con, con: r.dimension_scores.pro },
    key_clashes: r.key_clashes.map((c) => ({
      ...c,
      pro_view: c.con_view,
      con_view: c.pro_view,
      verdict: c.verdict === "even" ? "even" : flip(c.verdict),
    })),
    citations: r.citations.map((c) => ({ ...c, side: flip(c.side) })),
    pro_feedback: r.con_feedback,
    con_feedback: r.pro_feedback,
    improvements: { pro: r.improvements.con, con: r.improvements.pro },
    best_arguments: { pro: r.best_arguments.con, con: r.best_arguments.pro },
    weaknesses: { pro: r.weaknesses.con, con: r.weaknesses.pro },
    action_analysis: { pro: r.action_analysis.con, con: r.action_analysis.pro },
  };
}

export interface PositionBiasReport {
  winner_original: JudgeResult<string>["winner_side"];
  winner_mirrored_back: JudgeResult<string>["winner_side"];
  winner_consistent: boolean;
  /** pro − con in the original verdict. */
  margin_original: number;
  /** pro − con after mapping the mirrored verdict back. */
  margin_mirrored_back: number;
  /**
   * Half the margin difference = how many points the LABEL "pro" seems to be
   * worth. 0 = no measurable label bias.
   */
  pro_label_advantage: number;
  max_dimension_gap: number;
  suspected: boolean;
}

/** Thresholds: a winner flip, or ≥ 3 points of label advantage, is flagged. */
export const BIAS_ADVANTAGE_THRESHOLD = 3;

/** Works for any rubric (debate or banter): compares the dimensions both verdicts carry. */
export function comparePositionBias<K extends string>(original: JudgeResult<K>, mirroredVerdict: JudgeResult<K>): PositionBiasReport {
  const back = unmirrorJudgeResult(mirroredVerdict);
  const mo = original.pro_score - original.con_score;
  const mb = back.pro_score - back.con_score;
  // In the mirror, original-pro content carried the "con" label. If the judge
  // adds +x to whoever is labelled pro: mo = true + x, mb = true − x.
  const advantage = (mo - mb) / 2;
  let maxGap = 0;
  for (const side of ["pro", "con"] as const) {
    for (const key of Object.keys(original.dimension_scores[side]) as K[]) {
      maxGap = Math.max(
        maxGap,
        Math.abs(original.dimension_scores[side][key].score - back.dimension_scores[side][key].score)
      );
    }
  }
  const consistent = original.winner_side === back.winner_side;
  const decisiveFlip =
    !consistent && original.winner_side !== "draw" && back.winner_side !== "draw";
  return {
    winner_original: original.winner_side,
    winner_mirrored_back: back.winner_side,
    winner_consistent: consistent,
    margin_original: mo,
    margin_mirrored_back: mb,
    pro_label_advantage: advantage,
    max_dimension_gap: maxGap,
    suspected: decisiveFlip || Math.abs(advantage) >= BIAS_ADVANTAGE_THRESHOLD,
  };
}
