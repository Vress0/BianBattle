import { describe, expect, it } from "vitest";
import {
  AI_DIFFICULTIES,
  DIFFICULTY_PROFILES,
  difficultyFromAiProfile,
  resolveDifficulty,
} from "@/lib/ai/opponent/difficulty";
import { buildOpponentContext, buildOpponentSystemPrompt, lengthFor } from "@/lib/ai/opponent/opponent-prompt";
import { looksLikeFabricatedStatistic, validateOpponentOutput } from "@/lib/ai/opponent/opponent-schema";
import { buildBudgetedTranscript } from "@/lib/ai/judge-transcript";
import { PHASE_DEFS, resolveMatchPhases } from "@/lib/debate-formats";
import { makeRows } from "@/lib/ai/test-fixtures";
import { parseCreateMatchRequest } from "@/lib/match-create";

function prompt(difficulty: "beginner" | "advanced" | "expert", role: "opening" | "question" = "opening") {
  const phase = { ...PHASE_DEFS[role === "opening" ? "con_opening" : "con_cross_pro"], durationSeconds: 120 };
  return buildOpponentSystemPrompt(
    buildOpponentContext({
      topic: "大學是否應該廢除必修課？",
      pro_position: "應該",
      con_position: "不應該",
      aiSide: "con",
      role,
      difficulty,
      phase,
      phases: resolveMatchPhases(null),
      transcript: buildBudgetedTranscript(makeRows(1, 6)),
      ownPrevious: [],
      latestOpponentMessage: null,
    })
  );
}

describe("AI difficulty profiles", () => {
  it("levels differ in behaviour, not only tone: question budget, length and strategy", () => {
    const [b, a, e] = AI_DIFFICULTIES.map((k) => DIFFICULTY_PROFILES[k]);
    expect(b.maxQuestions).toBeLessThan(a.maxQuestions);
    expect(a.maxQuestions).toBeLessThan(e.maxQuestions);
    expect(b.length.opening.max).toBeLessThan(a.length.opening.max);
    expect(e.length.opening.min).toBeGreaterThan(a.length.opening.min);
    expect(b.strategy).toMatch(/弱點/); // beginner deliberately leaves an exploitable weakness
    expect(e.strategy).toMatch(/判準/);
    expect(e.roleRules.question).toMatch(/連環/);
  });

  it("system prompt carries the level's strategy and the no-fabrication rules", () => {
    const beginner = prompt("beginner");
    const expert = prompt("expert");
    expect(beginner).toContain("初學者");
    expect(beginner).toContain(DIFFICULTY_PROFILES.beginner.roleRules.opening);
    expect(expert).toContain(DIFFICULTY_PROFILES.expert.roleRules.opening);
    expect(beginner).not.toContain(DIFFICULTY_PROFILES.expert.strategy);
    for (const p of [beginner, expert]) {
      expect(p).toContain("不得編造研究");
      expect(p).not.toMatch(/具體例證或資料/);
    }
    expect(prompt("expert", "question")).toContain(DIFFICULTY_PROFILES.expert.roleRules.question);
  });

  it("length validation follows the level", () => {
    const text = "我方認為必修課提供共同基礎，讓學生能跨領域對話。".repeat(26); // ≈ 600 chars
    expect(Array.from(text).length).toBeGreaterThan(lengthFor("opening", "beginner").max);
    expect(validateOpponentOutput({ content: text, message_type: "claim" }, "opening", [], "beginner").ok).toBe(false);
    expect(validateOpponentOutput({ content: text, message_type: "claim" }, "opening", [], "advanced").ok).toBe(true);
  });

  it("resolves unknown / missing difficulty to the default", () => {
    expect(resolveDifficulty("god")).toBe("advanced");
    expect(difficultyFromAiProfile(null)).toBe("advanced");
    expect(difficultyFromAiProfile({ difficulty: "expert" })).toBe("expert");
  });
});

describe("fabricated statistics guard", () => {
  it("flags research/survey attributions paired with numbers", () => {
    expect(looksLikeFabricatedStatistic("根據哈佛大學的研究，有 73% 的學生表示壓力過大。")).toBe(true);
    expect(looksLikeFabricatedStatistic("調查顯示百分之六十的人支持。")).toBe(true);
    expect(looksLikeFabricatedStatistic("有 40% 的研究指出相反結果")).toBe(true);
  });

  it("allows reasoning, hypotheticals and numbers without invented sources", () => {
    expect(looksLikeFabricatedStatistic("假設一個班級有 30 人，其中一半不想上這門課。")).toBe(false);
    expect(looksLikeFabricatedStatistic("對方說有研究支持，請問是哪一份研究？")).toBe(false);
    expect(looksLikeFabricatedStatistic("第一、必修課讓學生有共同的知識基礎。")).toBe(false);
  });

  it("rejects an AI speech that invents a statistic", () => {
    const fake = "根據教育部的統計，有 85% 的大學生認為必修課沒有幫助，所以我方立場成立。".repeat(3);
    expect(validateOpponentOutput({ content: fake, message_type: "claim" }, "opening", []).ok).toBe(false);
  });
});

describe("parseCreateMatchRequest × difficulty", () => {
  const base = { mode: "debate", opponent: "ai", topic: "大學是否應該廢除必修課？", side: "pro" };
  it("accepts the three levels and defaults to advanced", () => {
    for (const d of AI_DIFFICULTIES) {
      const r = parseCreateMatchRequest({ ...base, difficulty: d });
      expect(r.ok && r.value.difficulty).toBe(d);
    }
    const r = parseCreateMatchRequest(base);
    expect(r.ok && r.value.difficulty).toBe("advanced");
  });

  it("rejects an unknown level for AI matches", () => {
    expect(parseCreateMatchRequest({ ...base, difficulty: "impossible" }).ok).toBe(false);
  });
});
