import { describe, expect, it, vi } from "vitest";
import {
  AI_TURN_STALE_MS,
  decideAiTurn,
  executeAiTurn,
  MAX_AI_QUESTIONS,
  MAX_TURN_PROVIDER_ATTEMPTS,
  type AiTurnDeps,
  type AiTurnRow,
  type AiTurnState,
  type AiTurnStatus,
  type AiTurnStore,
} from "@/lib/ai/opponent/ai-turn-service";
import { buildPhaseConfig } from "@/lib/debate-formats";
import type { OpponentOutcome } from "@/lib/ai/opponent/opponent-runner";
import { AttemptsExhaustedError } from "@/lib/ai/retry";
import { JudgeError } from "@/lib/ai/judge-errors";
import type { OpponentContext } from "@/lib/ai/opponent/opponent-prompt";

const config = (buildPhaseConfig("practice") as { ok: true; config: unknown }).config;
// practice: 0 pro_opening, 1 con_cross_pro, 2 con_opening, 3 pro_cross_con, …
const T0 = Date.UTC(2026, 10, 10, 12, 0, 0);

function state(over: Partial<AiTurnState> = {}): AiTurnState {
  return {
    matchId: "m1",
    status: "active",
    mode: "debate",
    phaseIndex: 2,
    currentPhase: "con_opening",
    currentTurnSide: "con",
    phaseDeadlineAt: new Date(T0 + 60_000).toISOString(),
    phaseConfig: config,
    aiSide: "con",
    aiMessagesInPhase: 0,
    ...over,
  };
}

describe("decideAiTurn", () => {
  const now = new Date(T0);
  it("speaks once in its own speech phase, then yields", () => {
    expect(decideAiTurn(state(), now)).toMatchObject({ action: "speak", role: "opening", turnKey: "p2:t0" });
    expect(decideAiTurn(state({ aiMessagesInPhase: 1 }), now)).toMatchObject({ action: "yield" });
  });

  it("stays idle when it does not hold the floor, in prep, when expired or not active", () => {
    expect(decideAiTurn(state({ currentTurnSide: "pro" }), now).action).toBe("idle");
    expect(decideAiTurn(state({ phaseDeadlineAt: new Date(T0 - 1).toISOString() }), now).action).toBe("idle");
    expect(decideAiTurn(state({ status: "finished" }), now).action).toBe("idle");
    const std = (buildPhaseConfig("standard") as { ok: true; config: unknown }).config;
    expect(decideAiTurn(state({ phaseConfig: std, phaseIndex: 0, currentPhase: "prep", currentTurnSide: null }), now)).toMatchObject({ action: "idle", reason: "prep" });
  });

  it("cross-examination: asks up to MAX questions then ends the phase; answers without limit", () => {
    const asking = state({ phaseIndex: 1, currentPhase: "con_cross_pro" });
    expect(decideAiTurn(asking, now)).toMatchObject({ action: "speak", role: "question" });
    expect(decideAiTurn({ ...asking, aiMessagesInPhase: MAX_AI_QUESTIONS }, now).action).toBe("yield");
    const answering = state({ phaseIndex: 3, currentPhase: "pro_cross_con", aiMessagesInPhase: 7 });
    expect(decideAiTurn(answering, now)).toMatchObject({ action: "speak", role: "answer", turnKey: "p3:t7" });
  });
});

class MemoryTurns implements AiTurnStore {
  rows = new Map<string, AiTurnRow>();
  private tick = () => new Promise<void>((r) => setTimeout(r, 0));
  async get(m: string, k: string) {
    await this.tick();
    const r = this.rows.get(k);
    return r ? { ...r } : null;
  }
  async insert(m: string, k: string, fields: Record<string, unknown>) {
    await this.tick();
    if (this.rows.has(k)) return { ok: false as const };
    const row = { match_id: m, turn_key: k, ...fields } as AiTurnRow;
    this.rows.set(k, row);
    return { ok: true as const, row: { ...row } };
  }
  async updateIf(m: string, k: string, exp: { status: AiTurnStatus; updated_at: string }, fields: Record<string, unknown>) {
    await this.tick();
    const r = this.rows.get(k);
    if (!r || r.status !== exp.status || r.updated_at !== exp.updated_at) return null;
    Object.assign(r, fields);
    return { ...r };
  }
}

const outcome = (content = "反方立論".repeat(50)): OpponentOutcome => ({
  content,
  message_type: "claim",
  provider: "gemini",
  model: "g",
  attempts: 1,
  latency_ms: 10,
  usage: null,
  failed_attempts: [],
});

function harness(over: Partial<AiTurnDeps> = {}, st: () => AiTurnState = () => state()) {
  let t = T0;
  const posted: string[] = [];
  const deps: AiTurnDeps = {
    store: new MemoryTurns(),
    loadState: async () => st(),
    buildContext: async () => ({}) as OpponentContext,
    generate: vi.fn(async () => {
      t += 3000;
      return outcome();
    }),
    provider: { provider: "gemini", model: "g" },
    postMessage: vi.fn(async (_s, key) => {
      if (posted.includes(key)) return "duplicate" as const;
      posted.push(key);
      return "posted" as const;
    }),
    passFloor: vi.fn(async () => {}),
    yieldPhase: vi.fn(async () => {}),
    now: () => new Date(t),
    ...over,
  };
  return { deps, posted, advance: (ms: number) => (t += ms) };
}

describe("executeAiTurn", () => {
  it("10 concurrent pokes → one LLM call, one message, then the phase is yielded", async () => {
    const { deps, posted } = harness();
    const results = await Promise.all(Array.from({ length: 10 }, () => executeAiTurn(deps)));
    expect(deps.generate).toHaveBeenCalledTimes(1);
    expect(posted).toEqual(["p2:t0"]);
    expect(results.filter((r) => r.state === "posted")).toHaveLength(1);
    expect(results.filter((r) => r.state === "in_progress")).toHaveLength(9);
    expect(deps.yieldPhase).toHaveBeenCalledTimes(1);
  });

  it("cross-examination: posts then hands the floor to the human", async () => {
    const st = state({ phaseIndex: 1, currentPhase: "con_cross_pro" });
    const { deps } = harness({}, () => st);
    const r = await executeAiTurn(deps);
    expect(r.state).toBe("posted");
    expect(deps.passFloor).toHaveBeenCalledWith(expect.anything(), "pro");
    expect(deps.yieldPhase).not.toHaveBeenCalled();
  });

  it("discards a reply that arrives after the phase moved on", async () => {
    let calls = 0;
    const { deps, posted } = harness({}, () => (++calls === 1 ? state() : state({ phaseIndex: 3, currentPhase: "pro_cross_con" })));
    const r = await executeAiTurn(deps);
    expect(r).toMatchObject({ state: "discarded" });
    expect(posted).toHaveLength(0);
  });

  it("discards a reply that arrives after the deadline", async () => {
    const box: { advance?: (ms: number) => number } = {};
    const { deps, posted, advance } = harness({
      generate: vi.fn(async () => {
        box.advance!(120_000); // model took longer than the 60 s left in the phase
        return outcome();
      }),
    });
    box.advance = advance;
    const r = await executeAiTurn(deps);
    expect(r).toMatchObject({ state: "discarded" });
    expect(posted).toHaveLength(0);
  });

  it("records failures visibly and only retries when asked", async () => {
    const failing = vi.fn(async () => {
      throw new AttemptsExhaustedError(new JudgeError("timeout"), 2);
    });
    const { deps } = harness({ generate: failing });
    const r1 = await executeAiTurn(deps);
    expect(r1).toMatchObject({ state: "failed", errorCode: "timeout" });
    const r2 = await executeAiTurn(deps);
    expect(r2).toMatchObject({ state: "failed" });
    expect(failing).toHaveBeenCalledTimes(1); // no silent auto-retry

    deps.generate = vi.fn(async () => outcome());
    const r3 = await executeAiTurn(deps, { retryFailed: true });
    expect(r3.state).toBe("posted");
  });

  it("re-claims an abandoned 'generating' turn after the stale window", async () => {
    const longPhase = state({ phaseDeadlineAt: new Date(T0 + 10 * 60_000).toISOString() });
    const { deps, advance } = harness({}, () => longPhase);
    await deps.store.insert("m1", "p2:t0", { status: "generating", attempts: 0, error_code: null, updated_at: new Date(T0).toISOString() });
    expect((await executeAiTurn(deps)).state).toBe("in_progress");
    advance(AI_TURN_STALE_MS + 1);
    expect((await executeAiTurn(deps)).state).toBe("posted");
  });

  it("does nothing when the match has no AI seat", async () => {
    const { deps } = harness({ loadState: async () => null });
    expect(await executeAiTurn(deps)).toEqual({ state: "idle", reason: "no_ai_seat" });
  });

  it("stops manual retries once the per-turn attempt budget is spent", async () => {
    const failing = vi.fn(async () => {
      throw new AttemptsExhaustedError(new JudgeError("timeout"), 2);
    });
    const { deps } = harness({ generate: failing });
    let last = await executeAiTurn(deps);
    for (let i = 0; i < 10; i += 1) last = await executeAiTurn(deps, { retryFailed: true });
    expect(last).toMatchObject({ state: "failed", errorCode: "retry_limit" });
    // 2 provider attempts per run → at most MAX/2 runs reach the provider.
    expect(failing).toHaveBeenCalledTimes(MAX_TURN_PROVIDER_ATTEMPTS / 2);
  });
});

describe("decideAiTurn × difficulty", () => {
  const now = new Date(T0);
  const asking = (difficulty: "beginner" | "advanced" | "expert", n: number) =>
    decideAiTurn(state({ phaseIndex: 1, currentPhase: "con_cross_pro", difficulty, aiMessagesInPhase: n }), now).action;

  it("beginner asks fewer questions and expert asks more than the default", () => {
    expect(asking("beginner", 2)).toBe("yield");
    expect(asking("advanced", 2)).toBe("speak");
    expect(asking("advanced", 3)).toBe("yield");
    expect(asking("expert", 3)).toBe("speak");
    expect(asking("expert", 4)).toBe("yield");
  });

  it("missing difficulty (matches created before levels existed) behaves like advanced", () => {
    const st = state({ phaseIndex: 1, currentPhase: "con_cross_pro", aiMessagesInPhase: MAX_AI_QUESTIONS });
    expect(decideAiTurn(st, now).action).toBe("yield");
  });
});
