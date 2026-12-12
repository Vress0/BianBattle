import { describe, expect, it } from "vitest";
import {
  buildPhaseConfig,
  canSpeakInPhase,
  canYieldPhase,
  DEBATE_FORMATS,
  describeYieldAction,
  PHASE_DEFS,
  resolveMatchPhases,
  turnSideAfterMessage,
} from "@/lib/debate-formats";
import { computeTransition } from "@/lib/debate-engine";
import { DEBATE_PHASES, getPhaseLabel } from "@/lib/debate-phases";
import { parseCreateMatchRequest } from "@/lib/match-create";

describe("buildPhaseConfig", () => {
  it("builds the standard format with defaults, including cross-examination and opening turn sides", () => {
    const r = buildPhaseConfig("standard");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.config.phases.map((p) => p.key)).toEqual(DEBATE_FORMATS.standard.phases.map((p) => p.key));
    expect(r.config.phases[0]).toEqual({ key: "prep", durationSeconds: 60, turnSide: null });
    expect(r.config.phases.find((p) => p.key === "con_cross_pro")?.turnSide).toBe("con");
  });

  it("applies valid overrides and drops prep set to 0", () => {
    const r = buildPhaseConfig("standard", { prep: 0, pro_opening: 240 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.config.phases[0].key).toBe("pro_opening");
    expect(r.config.phases[0].durationSeconds).toBe(240);
  });

  it.each([
    [{ pro_opening: 10 }, "時間需介於"],
    [{ pro_opening: 9999 }, "時間需介於"],
    [{ pro_opening: 90.5 }, "整數"],
    [{ pro_opening: "90" }, "整數"],
    [{ not_a_phase: 60 }, "沒有階段"],
  ])("rejects invalid override %j", (overrides, msg) => {
    const r = buildPhaseConfig("standard", overrides as Record<string, unknown>);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain(msg);
  });

  it("rejects unknown formats", () => {
    expect(buildPhaseConfig("nope").ok).toBe(false);
  });
});

describe("resolveMatchPhases", () => {
  it("null / malformed config falls back to the classic six phases (legacy behaviour)", () => {
    for (const bad of [null, undefined, {}, { phases: [] }, { phases: [{ key: "x", durationSeconds: 5 }] }, { phases: [{ key: "pro_opening", durationSeconds: 0 }] }]) {
      expect(resolveMatchPhases(bad).map((p) => p.key)).toEqual(DEBATE_PHASES.map((p) => p.key));
    }
  });

  it("uses the stored config when valid", () => {
    const r = buildPhaseConfig("practice", { pro_opening: 120 });
    if (!r.ok) throw new Error(r.error);
    const phases = resolveMatchPhases(r.config);
    expect(phases[0]).toMatchObject({ key: "pro_opening", durationSeconds: 120, leadSide: "pro" });
  });

  it("knows labels for every phase key (old and new rows render)", () => {
    for (const key of Object.keys(PHASE_DEFS)) expect(getPhaseLabel(key)).toBeTruthy();
  });
});

describe("floor rules", () => {
  const cross = PHASE_DEFS.con_cross_pro; // con asks, pro answers
  const opening = PHASE_DEFS.pro_opening;
  const prep = PHASE_DEFS.prep;

  it("only the floor holder may speak; nobody speaks in prep", () => {
    expect(canSpeakInPhase(opening, "pro", "pro")).toBe(true);
    expect(canSpeakInPhase(opening, "pro", "con")).toBe(false);
    expect(canSpeakInPhase(prep, null, "pro")).toBe(false);
  });

  it("cross-examination alternates; other phases keep the floor", () => {
    expect(turnSideAfterMessage(cross, "con")).toBe("pro");
    expect(turnSideAfterMessage(cross, "pro")).toBe("con");
    expect(turnSideAfterMessage(opening, "pro")).toBe("pro");
  });

  it("yield rules: speaker / questioner only; prep only vs AI", () => {
    expect(canYieldPhase(opening, "pro", "pro", { opponentIsAi: false })).toBe(true);
    expect(canYieldPhase(opening, "pro", "con", { opponentIsAi: false })).toBe(false);
    expect(canYieldPhase(cross, "con", "con", { opponentIsAi: false })).toBe(true);
    expect(canYieldPhase(cross, "pro", "pro", { opponentIsAi: false })).toBe(false); // answerer cannot end it
    expect(canYieldPhase(cross, "pro", "con", { opponentIsAi: false })).toBe(false); // questioner must hold the floor
    expect(canYieldPhase(prep, null, "pro", { opponentIsAi: true })).toBe(true);
    expect(canYieldPhase(prep, null, "pro", { opponentIsAi: false })).toBe(false);
  });
});

describe("computeTransition", () => {
  const phases = resolveMatchPhases((buildPhaseConfig("standard") as { ok: true; config: unknown }).config);
  const now = new Date("2026-11-10T00:00:00Z");

  it("moves to the next phase with its own duration and opening floor", () => {
    const t = computeTransition(phases, 0, now); // prep → pro_opening (180s)
    expect(t.kind).toBe("next");
    if (t.kind !== "next") return;
    expect(t.fields).toMatchObject({ phase_index: 1, current_phase: "pro_opening", current_turn_side: "pro" });
    expect(new Date(t.fields.phase_deadline_at).getTime() - now.getTime()).toBe(180_000);
    const cross = computeTransition(phases, 1, now);
    if (cross.kind === "next") expect(cross.fields.current_turn_side).toBe("con");
  });

  it("finishes after the last phase without picking a winner", () => {
    const t = computeTransition(phases, phases.length - 1, now);
    expect(t.kind).toBe("finish");
    if (t.kind === "finish") {
      expect(t.fields).toMatchObject({ status: "finished", ended_reason: "debate_finished" });
      expect(t.fields).not.toHaveProperty("winner_side");
    }
  });
});

describe("parseCreateMatchRequest", () => {
  it("AI match requires a topic, defaults the title and builds phase_config", () => {
    const r = parseCreateMatchRequest({ mode: "debate", opponent: "ai", topic: "AI 是否應擁有著作權？", side: "con", format: "practice" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.title).toContain("AI 練習");
    expect(r.value.phase_config?.format).toBe("practice");
    expect(parseCreateMatchRequest({ mode: "debate", opponent: "ai" }).ok).toBe(false);
  });

  it("AI banter (人機嘴砲): needs a topic, takes 5/8/12 rounds, no phase_config", () => {
    const r = parseCreateMatchRequest({ mode: "banter", opponent: "ai", topic: "披薩邊算不算披薩？", side: "pro", rounds: 12 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.title).toContain("AI 嘴砲");
    expect(r.value.banter_rounds).toBe(12);
    expect(r.value.phase_config).toBe(null);
    const dflt = parseCreateMatchRequest({ mode: "banter", opponent: "ai", topic: "x" });
    expect(dflt.ok && dflt.value.banter_rounds).toBe(8);
    expect(parseCreateMatchRequest({ mode: "banter", opponent: "ai", topic: "x", rounds: 7 }).ok).toBe(false);
    expect(parseCreateMatchRequest({ mode: "banter", opponent: "ai", topic: "x", rounds: "8" }).ok).toBe(false);
    expect(parseCreateMatchRequest({ mode: "banter", opponent: "ai" }).ok).toBe(false);
  });

  it("rejects bad sides, bad durations and over-long text", () => {
    expect(parseCreateMatchRequest({ mode: "debate", opponent: "ai", topic: "x", side: "both" }).ok).toBe(false);
    expect(parseCreateMatchRequest({ mode: "debate", opponent: "ai", topic: "x", durations: { pro_opening: 1 } }).ok).toBe(false);
    expect(parseCreateMatchRequest({ mode: "debate", title: "長".repeat(61) }).ok).toBe(false);
  });

  it("human banter rooms carry no phase_config", () => {
    const r = parseCreateMatchRequest({ mode: "banter", title: "貓狗大戰" });
    expect(r.ok && r.value.phase_config).toBe(null);
  });
});

describe("describeYieldAction — the composer's 'I'm done' button", () => {
  const phases = resolveMatchPhases(null);
  const idx = (key: string) => phases.findIndex((p) => p.key === key);

  it("pro opening → hands the floor to con", () => {
    const a = describeYieldAction(phases, idx("pro_opening"), "pro");
    expect(a).toMatchObject({ label: "講完了，換對手發言", handsToOpponent: true });
    expect(a?.description).toContain("反方立論");
  });

  it("cross-examination → '結束質詢', naming the next phase", () => {
    const fmt = Object.values(DEBATE_FORMATS).find((f) => f.phases.some((p) => p.key === "con_cross_pro"));
    expect(fmt).toBeDefined();
    const built = buildPhaseConfig(fmt!.key);
    if (!built.ok) throw new Error(built.error);
    const xPhases = resolveMatchPhases(built.config);
    const i = xPhases.findIndex((p) => p.key === "con_cross_pro");
    const a = describeYieldAction(xPhases, i, "con");
    expect(a?.label).toBe("結束質詢");
    expect(a?.description).toContain(xPhases[i + 1].label);
  });

  it("last phase → ends the debate and goes to the judge", () => {
    const a = describeYieldAction(phases, phases.length - 1, phases[phases.length - 1].leadSide ?? "con");
    expect(a).toMatchObject({ label: "發言完畢・結束辯論", handsToOpponent: false });
    expect(a?.description).toContain("天機判官");
  });

  it("every yield needs a second click; prep and unknown phases have no button", () => {
    for (let i = 0; i < phases.length; i++) {
      const a = describeYieldAction(phases, i, phases[i].leadSide ?? "pro");
      if (phases[i].kind === "prep") expect(a).toBeNull();
      else expect(a?.confirmLabel).toMatch(/再按一次/);
    }
    expect(describeYieldAction(phases, 99, "pro")).toBeNull();
  });
});

