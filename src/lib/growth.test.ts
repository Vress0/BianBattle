import { describe, expect, it } from "vitest";
import { computeGrowth, type GrowthEntry } from "@/lib/growth";

let n = 0;
function entry(over: Partial<GrowthEntry> = {}): GrowthEntry {
  n += 1;
  return {
    matchId: `m${n}`,
    endedAt: new Date(Date.UTC(2026, 10, 1) + n * 3_600_000).toISOString(),
    topic: "學校是否應禁止學生在課堂使用手機？",
    isAi: true,
    isRated: false,
    side: "pro",
    result: "win",
    judged: {
      total: 70,
      dims: { argument_evidence: 20, rebuttal_clash: 15, cross_examination: 9, logic: 14, structure_delivery: 8, rules_conduct: 4 },
      weaknesses: [],
    },
    ...over,
  };
}

describe("computeGrowth", () => {
  it("an empty history yields zeros and nulls, never invented numbers", () => {
    const r = computeGrowth([]);
    expect(r.totals.matches).toBe(0);
    expect(r.ai.avgScore).toBeNull();
    expect(r.dimensions.every((d) => d.avgPct === null)).toBe(true);
    expect(r.weakestDimension).toBeNull();
    expect(r.recommendations).toEqual([]);
  });

  it("separates AI practice from human / ranked matches", () => {
    const r = computeGrowth([
      entry(),
      entry({ isAi: false, isRated: true, result: "loss", judged: null }),
      entry({ isAi: false, isRated: false, result: "draw", judged: null }),
    ]);
    expect(r.totals).toMatchObject({ matches: 3, aiPractice: 1, human: 2, ranked: 1, judged: 1 });
    expect(r.ai).toMatchObject({ matches: 1, wins: 1, avgScore: 70, winRate: 100 });
    expect(r.human).toMatchObject({ matches: 2, losses: 1, draws: 1, avgScore: null, winRate: 0 });
  });

  it("finds the weakest dimension as a % of its maximum and recommends for it", () => {
    const r = computeGrowth([entry(), entry()]);
    // rebuttal 15/25 = 60% is the lowest
    expect(r.weakestDimension?.key).toBe("rebuttal_clash");
    expect(r.recommendations[0]).toContain("反駁與攻防");
  });

  it("computes the recent-vs-previous trend from real totals only", () => {
    const old = Array.from({ length: 5 }, () => entry({ judged: { total: 50, dims: {}, weaknesses: [] } }));
    const recent = Array.from({ length: 5 }, () => entry({ judged: { total: 70, dims: {}, weaknesses: [] } }));
    const r = computeGrowth([...old, ...recent]);
    expect(r.scoreTrend).toEqual({ recentAvg: 70, previousAvg: 50, delta: 20 });
  });

  it("counts recurring weakness categories once per match", () => {
    const w = (ws: string[]) => entry({ judged: { total: 60, dims: {}, weaknesses: ws } });
    const r = computeGrowth([w(["#3 以偏概全：…", "#5 以偏概全"]), w(["未回應對方質疑"]), w(["#2 以偏概全"])]);
    expect(r.commonWeaknesses[0]).toEqual({ label: "以偏概全", count: 2 });
    expect(r.commonWeaknesses).toContainEqual({ label: "未回應對方", count: 1 });
  });

  it("groups performance by topic tags, custom topics separately", () => {
    const r = computeGrowth([entry(), entry({ topic: "我自己的辯題", result: "loss" })]);
    const tags = Object.fromEntries(r.byTopicTag.map((t) => [t.tag, t]));
    expect(tags["教育"].matches).toBe(1);
    expect(tags["自訂辯題"]).toMatchObject({ matches: 1, winRate: 0 });
  });
});
