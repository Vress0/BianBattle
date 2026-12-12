// Ladder rating (MMR) rules — pure, shared by server code and tests.
//
// The authoritative settlement runs inside the database function
// public.settle_match_result (migration 20261210000100_match_settlement.sql),
// which mirrors these formulas exactly. Keep both in sync.
//
// Rules (decided 2026-12-10; no MMR was ever written before this, every
// profile starts at the existing default of 1000):
//   * Elo, K = 32, expected = 1 / (1 + 10^((opp - me) / 400)).
//   * delta = round-half-up(K × (score − expected)); score 1 / 0.5 / 0.
//   * MMR never drops below 0.
//   * Only `is_rated` human-vs-human matches move MMR — i.e. matchmaking
//     queue matches. Custom rooms, friend challenges and AI practice do not.
//   * Wins/losses are counted for every decisive human-vs-human result
//     (unchanged from before); never for AI practice.

export const DEFAULT_MMR = 1000;
export const ELO_K = 32;
export const MMR_FLOOR = 0;

export type MatchOutcome = "pro" | "con" | "draw";
export type PlayerResult = "win" | "loss" | "draw";

export function expectedScore(my: number, opp: number): number {
  return 1 / (1 + Math.pow(10, (opp - my) / 400));
}

/** Round half up (towards +∞), same as SQL floor(x + 0.5). */
function roundHalfUp(x: number): number {
  return Math.floor(x + 0.5);
}

export function eloDelta(my: number, opp: number, result: PlayerResult, k = ELO_K): number {
  const score = result === "win" ? 1 : result === "draw" ? 0.5 : 0;
  return roundHalfUp(k * (score - expectedScore(my, opp)));
}

export interface SideRating {
  before: number;
  after: number;
  delta: number;
  result: PlayerResult;
}

export function settleRatings(
  proMmr: number | null | undefined,
  conMmr: number | null | undefined,
  outcome: MatchOutcome,
  rated: boolean
): { pro: SideRating; con: SideRating } {
  const pro = proMmr ?? DEFAULT_MMR;
  const con = conMmr ?? DEFAULT_MMR;
  const proResult: PlayerResult = outcome === "draw" ? "draw" : outcome === "pro" ? "win" : "loss";
  const conResult: PlayerResult = outcome === "draw" ? "draw" : outcome === "con" ? "win" : "loss";
  const side = (before: number, opp: number, result: PlayerResult): SideRating => {
    if (!rated) return { before, after: before, delta: 0, result };
    const after = Math.max(MMR_FLOOR, before + eloDelta(before, opp, result));
    return { before, after, delta: after - before, result };
  };
  return { pro: side(pro, con, proResult), con: side(con, pro, conResult) };
}
