import { describe, expect, it, vi } from "vitest";
import { aggregatePasses } from "@/lib/ai/judge-aggregate";
import { runJudge, mockJudge } from "@/lib/ai/judge";
import { resolveJudgeProvider } from "@/lib/ai/judge-provider";
import type { GeminiGenerate } from "@/lib/ai/gemini-client";
import { validateJudgeResult } from "@/lib/ai/judge-schema";
import { validationContextOf } from "@/lib/ai/gemini-judge";
import { makeJudgeInput, makeRows, rawJudgeOutput, validJudgeResult } from "@/lib/ai/test-fixtures";

function scored(pro: number[], con: number[], winner: "pro" | "con" | "draw") {
  const d = (s: number[]) => ({
    argument_evidence: { score: s[0], reason: "r" },
    rebuttal_clash: { score: s[1], reason: "r" },
    cross_examination: { score: s[2], reason: "r" },
    logic: { score: s[3], reason: "r" },
    structure_delivery: { score: s[4], reason: "r" },
    rules_conduct: { score: s[5], reason: "r" },
  });
  return validJudgeResult({ winner_side: winner, dimension_scores: { pro: d(pro), con: d(con) } });
}

describe("aggregatePasses", () => {
  it("single pass passes through", () => {
    const r = validJudgeResult();
    const { result, consistency } = aggregatePasses([r], 1);
    expect(result).toBe(r);
    expect(consistency).toMatchObject({ passes_succeeded: 1, winner_agreement: null });
  });

  it("averages dimensions and recomputes totals when both passes agree", () => {
    const a = scored([20, 18, 10, 15, 8, 5], [15, 14, 8, 12, 7, 4], "pro"); // 76 : 60
    const b = scored([18, 16, 10, 13, 8, 5], [16, 14, 8, 12, 7, 4], "pro"); // 70 : 61
    const { result, consistency } = aggregatePasses([a, b], 2);
    expect(result.dimension_scores.pro.argument_evidence.score).toBe(19);
    expect(result.pro_score).toBe(19 + 17 + 10 + 14 + 8 + 5);
    expect(result.winner_side).toBe("pro");
    expect(consistency).toMatchObject({ passes_succeeded: 2, winner_agreement: true, max_dimension_gap: 2 });
  });

  it("disagreeing passes with a small averaged gap become a draw and are flagged", () => {
    const a = scored([20, 18, 10, 15, 8, 5], [19, 17, 10, 14, 8, 5], "pro"); // 76 : 73
    const b = scored([18, 17, 10, 14, 8, 5], [20, 18, 10, 15, 8, 5], "con"); // 72 : 76
    const { result, consistency } = aggregatePasses([a, b], 2);
    expect(Math.abs(result.pro_score - result.con_score)).toBeLessThan(3);
    expect(result.winner_side).toBe("draw");
    expect(consistency.winner_agreement).toBe(false);
  });
});

describe("runJudge with AI_JUDGE_PASSES=2 (fake transport)", () => {
  const provider = resolveJudgeProvider({ AI_JUDGE_PROVIDER: "gemini", GEMINI_API_KEY: "k", AI_JUDGE_PASSES: "2" });
  const ok = (body: unknown) => ({ text: JSON.stringify(body), finishReason: "STOP", blockReason: null, usage: { promptTokens: 10, outputTokens: 5, totalTokens: 15 } });

  it("calls the model twice and sums token usage", async () => {
    if (!provider.ok) throw new Error("provider");
    const generate = vi.fn<GeminiGenerate>().mockResolvedValue(ok(rawJudgeOutput()));
    const out = await runJudge(makeJudgeInput(), provider, { geminiGenerate: generate });
    expect(generate).toHaveBeenCalledTimes(2);
    expect(out.usage?.totalTokens).toBe(30);
    expect(out.consistency.passes_succeeded).toBe(2);
  });

  it("still produces a verdict if one pass fails, and records it", async () => {
    if (!provider.ok) throw new Error("provider");
    let call = 0;
    const generate: GeminiGenerate = async () => {
      call += 1;
      return call === 1 ? ok(rawJudgeOutput()) : ok({ broken: true });
    };
    const out = await runJudge(makeJudgeInput(), provider, { geminiGenerate: generate });
    expect(out.consistency).toMatchObject({ passes_requested: 2, passes_succeeded: 1 });
  });
});

describe("mock judge (explicit mode)", () => {
  it("produces output that passes the strict v2 validator and is labelled MOCK", () => {
    const input = makeJudgeInput(makeRows(3, 60));
    const v = validateJudgeResult(mockJudge(input), validationContextOf(input));
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.result.summary).toContain("MOCK");
    expect(v.audit.dropped_citations).toBe(0);
  });

  it("handles a match with no speeches", () => {
    const input = makeJudgeInput([]);
    const v = validateJudgeResult(mockJudge(input), validationContextOf(input));
    expect(v.ok).toBe(true);
    if (v.ok) expect(v.result.winner_side).toBe("draw");
  });
});
