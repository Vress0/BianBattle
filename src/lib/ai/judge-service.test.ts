import { describe, expect, it, vi } from "vitest";
import { executeJudgement, JUDGING_STALE_MS, type JudgeServiceDeps } from "@/lib/ai/judge-service";
import type { JudgementRecord, JudgementStatus, JudgementStore } from "@/lib/ai/judge-store";
import { JudgeError } from "@/lib/ai/judge-errors";
import { resolveJudgeProvider } from "@/lib/ai/judge-provider";
import { runJudge, type JudgeRunOutcome } from "@/lib/ai/judge";
import { AttemptsExhaustedError } from "@/lib/ai/retry";
import { makeJudgeInput, validJudgeResult } from "@/lib/ai/test-fixtures";

/**
 * In-memory match_judgements emulating the two DB guarantees the real store
 * relies on: UNIQUE(match_id, judge_type) and atomic conditional UPDATE.
 * Every call yields to the event loop first so concurrent callers interleave
 * between their read and their write — the race we must survive.
 */
class MemoryStore implements JudgementStore {
  rows = new Map<string, JudgementRecord>();
  private nextId = 1;
  private yieldTurn = () => new Promise<void>((r) => setTimeout(r, 0));

  async get(matchId: string) {
    await this.yieldTurn();
    const row = this.rows.get(matchId);
    return row ? { ...row } : null;
  }

  async insert(matchId: string, fields: Record<string, unknown>) {
    await this.yieldTurn();
    if (this.rows.has(matchId)) return { ok: false as const, conflict: true as const };
    const row = { id: `j${this.nextId++}`, match_id: matchId, judge_type: "ai", ...fields } as JudgementRecord;
    this.rows.set(matchId, row);
    return { ok: true as const, row: { ...row } };
  }

  async updateIf(id: string, expected: { status: JudgementStatus; updated_at: string }, fields: Record<string, unknown>) {
    await this.yieldTurn();
    const row = [...this.rows.values()].find((r) => r.id === id);
    if (!row || row.status !== expected.status || row.updated_at !== expected.updated_at) return null;
    Object.assign(row, fields);
    return { ...row };
  }

  seed(row: Partial<JudgementRecord> & { status: JudgementStatus; updated_at: string }) {
    this.rows.set("m1", { id: "seed", match_id: "m1", judge_type: "ai", ...row } as JudgementRecord);
  }
}

class Clock {
  t = Date.UTC(2026, 10, 10, 12, 0, 0);
  now = () => new Date(this.t);
  advance(ms: number) {
    this.t += ms;
  }
}

const geminiReady = () => resolveJudgeProvider({ AI_JUDGE_PROVIDER: "gemini", GEMINI_API_KEY: "test-key" });

function outcome(): JudgeRunOutcome {
  const result = validJudgeResult();
  return {
    provider: "gemini",
    model: "gemini-test",
    result,
    audit: { dropped_citations: 0, dropped_evidence_seqs: 0 },
    consistency: {
      passes_requested: 1,
      passes_succeeded: 1,
      winners: [result.winner_side],
      totals: [{ pro: result.pro_score, con: result.con_score }],
      winner_agreement: null,
      max_dimension_gap: null,
    },
    attempts: 1,
    usage: null,
    failedAttempts: [],
  };
}

function deps(store: MemoryStore, clock: Clock, over: Partial<JudgeServiceDeps> = {}): JudgeServiceDeps {
  return {
    store,
    now: clock.now,
    resolveProvider: geminiReady,
    loadInput: async () => makeJudgeInput(),
    runJudge: vi.fn(async () => {
      clock.advance(4_000); // model latency
      return outcome();
    }),
    ...over,
  };
}

describe("executeJudgement — atomic claim", () => {
  it("10 concurrent requests on a fresh match → exactly one LLM call", async () => {
    const store = new MemoryStore();
    const clock = new Clock();
    const d = deps(store, clock);

    const results = await Promise.all(Array.from({ length: 10 }, () => executeJudgement("m1", d)));

    expect(d.runJudge).toHaveBeenCalledTimes(1);
    expect(results.filter((r) => r.ranProvider)).toHaveLength(1);
    expect(results.filter((r) => r.outcome === "completed")).toHaveLength(1);
    expect(store.rows.get("m1")!.status).toBe("completed");
  });

  it("10 concurrent retries of a FAILED judgement → exactly one LLM call", async () => {
    const store = new MemoryStore();
    const clock = new Clock();
    store.seed({ status: "failed", updated_at: new Date(clock.t - 60_000).toISOString() });
    const d = deps(store, clock);

    await Promise.all(Array.from({ length: 10 }, () => executeJudgement("m1", d)));
    expect(d.runJudge).toHaveBeenCalledTimes(1);
    expect(store.rows.get("m1")!.status).toBe("completed");
  });

  it("does not re-run while a fresh 'judging' claim is live", async () => {
    const store = new MemoryStore();
    const clock = new Clock();
    store.seed({ status: "judging", updated_at: new Date(clock.t - 10_000).toISOString() });
    const d = deps(store, clock);

    const r = await executeJudgement("m1", d);
    expect(r.outcome).toBe("in_progress");
    expect(d.runJudge).not.toHaveBeenCalled();
  });

  it("re-claims a stale 'judging' row (crashed worker)", async () => {
    const store = new MemoryStore();
    const clock = new Clock();
    store.seed({ status: "judging", updated_at: new Date(clock.t - JUDGING_STALE_MS - 1).toISOString() });
    const d = deps(store, clock);

    const r = await executeJudgement("m1", d);
    expect(r.outcome).toBe("completed");
    expect(d.runJudge).toHaveBeenCalledTimes(1);
  });

  it("never re-runs a completed verdict", async () => {
    const store = new MemoryStore();
    const clock = new Clock();
    store.seed({ status: "completed", updated_at: clock.now().toISOString() });
    const d = deps(store, clock);
    const r = await executeJudgement("m1", d);
    expect(r.outcome).toBe("already_completed");
    expect(d.runJudge).not.toHaveBeenCalled();
  });

  it("a superseded (stale) worker cannot overwrite the newer attempt", async () => {
    const store = new MemoryStore();
    const clock = new Clock();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));

    // Worker A claims, then hangs past the stale window.
    const slow = deps(store, clock, {
      runJudge: vi.fn(async () => {
        await gate;
        return { ...outcome(), result: validJudgeResult({ summary: "A 的舊裁決" }) };
      }),
    });
    const a = executeJudgement("m1", slow);
    await new Promise((r) => setTimeout(r, 20));
    clock.advance(JUDGING_STALE_MS + 1);

    // Worker B re-claims and finishes.
    const fast = deps(store, clock);
    const b = await executeJudgement("m1", fast);
    expect(b.outcome).toBe("completed");

    release();
    const aResult = await a;
    expect(aResult.outcome).toBe("superseded");
    expect(store.rows.get("m1")!.summary).not.toBe("A 的舊裁決");
  });
});

describe("executeJudgement — failures are explicit, never mocked", () => {
  it("unconfigured provider → status=failed with code, no LLM call, no mock verdict", async () => {
    const store = new MemoryStore();
    const clock = new Clock();
    const d = deps(store, clock, { resolveProvider: () => resolveJudgeProvider({}) });

    const r = await executeJudgement("m1", d);
    const row = store.rows.get("m1")!;
    expect(r.outcome).toBe("failed");
    expect(d.runJudge).not.toHaveBeenCalled();
    expect(row.status).toBe("failed");
    expect(row.error_message).toContain("not_configured");
    expect(row.pro_score).toBeNull();
    expect(row.summary).toBeNull();
    expect(row.provider).not.toBe("mock");
  });

  it("gemini without key → failed (old code silently returned a mock verdict)", async () => {
    const store = new MemoryStore();
    const d = deps(store, new Clock(), {
      resolveProvider: () => resolveJudgeProvider({ AI_JUDGE_PROVIDER: "gemini" }),
    });
    await executeJudgement("m1", d);
    expect(store.rows.get("m1")).toMatchObject({ status: "failed", provider: "gemini", winner_side: null });
  });

  it("provider failure after retries → failed with code + attempts recorded", async () => {
    const store = new MemoryStore();
    const d = deps(store, new Clock(), {
      runJudge: vi.fn(async () => {
        throw new AttemptsExhaustedError(new JudgeError("timeout", "45s"), 2);
      }),
    });
    const r = await executeJudgement("m1", d);
    const row = store.rows.get("m1")!;
    expect(r.outcome).toBe("failed");
    expect(row.error_message).toContain("timeout");
    expect((row.raw_result as { error: unknown }).error).toEqual({ code: "timeout", attempts: 2 });
    expect(row.winner_side).toBeNull();
  });

  it("transcript load failure → failed with transcript_unavailable", async () => {
    const store = new MemoryStore();
    const d = deps(store, new Clock(), {
      loadInput: async () => {
        throw new Error("db down");
      },
    });
    await executeJudgement("m1", d);
    expect(store.rows.get("m1")!.error_message).toContain("transcript_unavailable");
    expect(d.runJudge).not.toHaveBeenCalled();
  });

  it("a later retry after failure can complete", async () => {
    const store = new MemoryStore();
    const clock = new Clock();
    await executeJudgement("m1", deps(store, clock, { resolveProvider: () => resolveJudgeProvider({}) }));
    clock.advance(1000);
    const r = await executeJudgement("m1", deps(store, clock));
    expect(r.outcome).toBe("completed");
    expect(store.rows.get("m1")!.error_message).toBeNull();
  });
});

describe("executeJudgement — timestamps & mock labelling", () => {
  it("judged_at is the completion time, not the request start time", async () => {
    const store = new MemoryStore();
    const clock = new Clock();
    const start = clock.t;
    await executeJudgement("m1", deps(store, clock)); // runJudge advances 4s
    const row = store.rows.get("m1")!;
    expect(new Date(row.judged_at as string).getTime()).toBe(start + 4_000);
    expect((row.raw_result as { meta: { duration_ms: number } }).meta.duration_ms).toBe(4_000);
  });

  it("explicit mock mode produces a verdict stored as provider=mock / is_mock=true", async () => {
    const store = new MemoryStore();
    const d = deps(store, new Clock(), {
      resolveProvider: () => resolveJudgeProvider({ AI_JUDGE_PROVIDER: "mock" }),
      runJudge: (input, provider) => runJudge(input, provider),
    });
    const r = await executeJudgement("m1", d);
    const row = store.rows.get("m1")!;
    expect(r.outcome).toBe("completed");
    expect(row.provider).toBe("mock");
    expect(row.model_name).toBe("mock-judge");
    expect((row.raw_result as { meta: { is_mock: boolean } }).meta.is_mock).toBe(true);
    expect(row.summary as string).toContain("MOCK");
  });
});

describe("executeJudgement — before the rubric v2 migration", () => {
  it("falls back to legacy columns when v2 columns are missing; v2 data stays in raw_result", async () => {
    const { JudgementStoreError } = await import("@/lib/ai/judge-store");
    const store = new MemoryStore();
    const original = store.updateIf.bind(store);
    store.updateIf = async (id, expected, fields) => {
      if ("dimension_scores" in fields) throw new JudgementStoreError("missing", "schema_missing");
      return original(id, expected, fields);
    };
    const r = await executeJudgement("m1", deps(store, new Clock()));
    const row = store.rows.get("m1")!;
    expect(r.outcome).toBe("completed");
    expect(row.dimension_scores).toBeUndefined();
    expect((row.raw_result as { output: { dimension_scores: unknown } }).output.dimension_scores).toBeDefined();

    const { toPublicJudgement } = await import("@/lib/ai/judge-loader");
    const pub = toPublicJudgement(row as Record<string, unknown>)!;
    expect(pub.dimension_scores).toBeDefined();
    expect(pub).not.toHaveProperty("raw_result");
    expect(pub.audit).toMatchObject({ is_mock: false, transcript_complete: true });
  });
});
