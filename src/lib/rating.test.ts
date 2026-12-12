import { describe, expect, it } from "vitest";
import { DEFAULT_MMR, eloDelta, expectedScore, settleRatings } from "@/lib/rating";
import { getDebateRankFromMmr } from "@/lib/rank";

describe("Elo rating", () => {
  it("equal ratings: winner +16, loser −16, draw 0", () => {
    expect(eloDelta(1000, 1000, "win")).toBe(16);
    expect(eloDelta(1000, 1000, "loss")).toBe(-16);
    expect(eloDelta(1000, 1000, "draw")).toBe(0);
  });

  it("upsets move more rating than expected wins", () => {
    expect(eloDelta(1000, 1400, "win")).toBeGreaterThan(eloDelta(1400, 1000, "win"));
    expect(expectedScore(1400, 1000)).toBeCloseTo(0.909, 2);
  });

  it("is zero-sum for decisive results at equal-ish ratings and never goes below 0", () => {
    const r = settleRatings(1210, 1190, "con", true);
    expect(r.pro.delta + r.con.delta).toBe(0);
    expect(r.con.result).toBe("win");
    const floor = settleRatings(10, 10, "con", true); // 10 − 16 would be negative
    expect(floor.pro.after).toBe(0);
  });

  it("unrated matches record the result but keep MMR", () => {
    const r = settleRatings(1000, 1000, "pro", false);
    expect(r.pro).toEqual({ before: 1000, after: 1000, delta: 0, result: "win" });
    expect(r.con.result).toBe("loss");
  });

  it("missing MMR uses the existing default and can promote across a realm boundary", () => {
    const r = settleRatings(null, undefined, "pro", true);
    expect(r.pro.before).toBe(DEFAULT_MMR);
    // 1190 → win vs 1190 → 1206 crosses the 1200 realm threshold
    const promo = settleRatings(1190, 1190, "pro", true);
    expect(getDebateRankFromMmr(promo.pro.before).tier).not.toBe(getDebateRankFromMmr(promo.pro.after).tier);
  });
});
