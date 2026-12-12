// Consistency control for 天機裁決: combines independent judging passes.
//
// With AI_JUDGE_PASSES=2 the same transcript is judged twice in parallel.
// Each dimension score is averaged, totals are recomputed, and the winner is
// re-derived from the averaged totals. Disagreement between passes is
// recorded (and surfaced in the UI) instead of being hidden.

import {
  DRAW_MAX_GAP,
  sumScores,
  type DimensionKey,
  type JudgeResult,
  type SideScores,
} from "@/lib/ai/judge-schema";

export interface ConsistencyReport {
  passes_requested: number;
  passes_succeeded: number;
  winners: JudgeResult<string>["winner_side"][];
  totals: { pro: number; con: number }[];
  winner_agreement: boolean | null;
  /** Largest per-dimension score difference between passes (either side). */
  max_dimension_gap: number | null;
}

// Rubric-agnostic: both passes were validated against the same rubric, so
// they carry the same dimension keys.
function averageSide<K extends string>(a: SideScores<K>, b: SideScores<K>): SideScores<K> {
  const out = {} as SideScores<K>;
  for (const key of Object.keys(a) as K[]) {
    out[key] = {
      score: Math.round((a[key].score + b[key].score) / 2),
      reason: a[key].reason,
    };
  }
  return out;
}

export function aggregatePasses<K extends string = DimensionKey>(results: JudgeResult<K>[], passesRequested: number): {
  result: JudgeResult<K>;
  consistency: ConsistencyReport;
} {
  if (results.length === 0) throw new Error("aggregatePasses needs at least one result");

  const winners = results.map((r) => r.winner_side);
  const totals = results.map((r) => ({ pro: r.pro_score, con: r.con_score }));

  if (results.length === 1) {
    return {
      result: results[0],
      consistency: {
        passes_requested: passesRequested,
        passes_succeeded: 1,
        winners,
        totals,
        winner_agreement: null,
        max_dimension_gap: null,
      },
    };
  }

  const [a, b] = results;
  const pro = averageSide(a.dimension_scores.pro, b.dimension_scores.pro);
  const con = averageSide(a.dimension_scores.con, b.dimension_scores.con);
  const proTotal = sumScores(pro);
  const conTotal = sumScores(con);
  const diff = proTotal - conTotal;

  let winner: JudgeResult<K>["winner_side"];
  if (Math.abs(diff) >= DRAW_MAX_GAP) {
    winner = diff > 0 ? "pro" : "con";
  } else if (a.winner_side === b.winner_side && a.winner_side !== "draw" && (a.winner_side === "pro") === diff > 0 && diff !== 0) {
    winner = a.winner_side; // both passes agree and the averaged gap points the same way
  } else {
    winner = "draw";
  }

  // Narrative fields come from the pass whose verdict matches the final one.
  const base = results.find((r) => r.winner_side === winner) ?? a;

  let maxGap = 0;
  for (const side of ["pro", "con"] as const) {
    for (const key of Object.keys(a.dimension_scores[side]) as K[]) {
      maxGap = Math.max(maxGap, Math.abs(a.dimension_scores[side][key].score - b.dimension_scores[side][key].score));
    }
  }

  return {
    result: {
      ...base,
      winner_side: winner,
      pro_score: proTotal,
      con_score: conTotal,
      dimension_scores: {
        pro: base === a ? pro : averageSide(b.dimension_scores.pro, a.dimension_scores.pro),
        con: base === a ? con : averageSide(b.dimension_scores.con, a.dimension_scores.con),
      },
    },
    consistency: {
      passes_requested: passesRequested,
      passes_succeeded: 2,
      winners,
      totals,
      winner_agreement: a.winner_side === b.winner_side,
      max_dimension_gap: maxGap,
    },
  };
}
