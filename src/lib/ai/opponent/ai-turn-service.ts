// AI opponent turn orchestration. Pure w.r.t. I/O (all effects injected) so
// the turn rules and race handling are unit-tested.
//
// Guarantees:
//   * The AI speaks only when the server state says it holds the floor.
//   * One LLM call per turn: turns are claimed in match_ai_turns
//     (PK match_id+turn_key); concurrent pokes get "in_progress".
//   * One message per turn even if a claim goes stale: match_messages has a
//     unique (match_id, ai_turn_key) index.
//   * Late replies are discarded: after generation the match is re-read and
//     the message is posted only if the phase / floor / deadline still match.

import { JudgeError, opponentPublicMessage, toJudgeError } from "@/lib/ai/judge-errors";
import { AttemptsExhaustedError } from "@/lib/ai/retry";
import {
  opposite,
  resolveMatchPhases,
  type DebateSide,
  type ResolvedPhase,
} from "@/lib/debate-formats";
import { roleFor, type OpponentRole } from "@/lib/ai/opponent/opponent-prompt";
import type { OpponentContext } from "@/lib/ai/opponent/opponent-prompt";
import type { OpponentOutcome } from "@/lib/ai/opponent/opponent-runner";
import { DIFFICULTY_PROFILES, resolveDifficulty, type AiDifficulty } from "@/lib/ai/opponent/difficulty";

/** AI questions per cross-examination phase (default difficulty) before it ends the phase itself. */
export const MAX_AI_QUESTIONS = DIFFICULTY_PROFILES.advanced.maxQuestions;
/**
 * Provider attempts allowed per AI turn across manual retries (each run makes
 * up to OPPONENT_MAX_ATTEMPTS calls). Bounds what a user can spend by
 * clicking 「重試」 repeatedly.
 */
export const MAX_TURN_PROVIDER_ATTEMPTS = 6;
/** A 'generating' claim older than this is abandoned and may be re-claimed. */
export const AI_TURN_STALE_MS = 75_000;

export interface AiTurnState {
  matchId: string;
  status: string;
  mode: string;
  phaseIndex: number;
  currentPhase: string | null;
  currentTurnSide: string | null;
  phaseDeadlineAt: string | null;
  phaseConfig: unknown;
  aiSide: DebateSide;
  /** AI difficulty from the AI seat's ai_profile (missing → default). */
  difficulty?: AiDifficulty;
  /** AI messages already posted in the current phase. */
  aiMessagesInPhase: number;
}

export type AiTurnDecision =
  | { action: "idle"; reason: string }
  | { action: "yield"; reason: string }
  | { action: "speak"; role: OpponentRole; turnKey: string; phase: ResolvedPhase };

/** Pure: what the AI should do given the current server state. */
export function decideAiTurn(
  state: AiTurnState,
  now: Date,
  maxQuestions = DIFFICULTY_PROFILES[resolveDifficulty(state.difficulty)].maxQuestions
): AiTurnDecision {
  if (state.status !== "active") return { action: "idle", reason: "not_active" };
  if (state.mode !== "debate" || state.currentPhase === null) return { action: "idle", reason: "no_phase" };
  const phases = resolveMatchPhases(state.phaseConfig);
  const phase = phases[state.phaseIndex];
  if (!phase) return { action: "idle", reason: "no_phase" };
  const role = roleFor(phase, state.aiSide);
  if (!role) return { action: "idle", reason: "prep" };
  if (state.currentTurnSide !== state.aiSide) return { action: "idle", reason: "not_ai_turn" };
  if (state.phaseDeadlineAt && new Date(state.phaseDeadlineAt) <= now) return { action: "idle", reason: "expired" };

  if (role === "question" && state.aiMessagesInPhase >= maxQuestions) {
    return { action: "yield", reason: "questions_done" };
  }
  if (!phase.alternating && state.aiMessagesInPhase >= 1) {
    return { action: "yield", reason: "speech_done" };
  }
  return { action: "speak", role, phase, turnKey: `p${state.phaseIndex}:t${state.aiMessagesInPhase}` };
}

// ─── Ports ────────────────────────────────────────────────────────────────────

export type AiTurnStatus = "generating" | "posted" | "failed" | "discarded";

export interface AiTurnRow {
  match_id: string;
  turn_key: string;
  status: AiTurnStatus;
  attempts: number;
  error_code: string | null;
  updated_at: string;
}

export interface AiTurnStore {
  get(matchId: string, turnKey: string): Promise<AiTurnRow | null>;
  insert(matchId: string, turnKey: string, fields: Record<string, unknown>): Promise<{ ok: true; row: AiTurnRow } | { ok: false }>;
  updateIf(
    matchId: string,
    turnKey: string,
    expected: { status: AiTurnStatus; updated_at: string },
    fields: Record<string, unknown>
  ): Promise<AiTurnRow | null>;
}

export interface AiTurnDeps {
  store: AiTurnStore;
  loadState: () => Promise<AiTurnState | null>;
  buildContext: (state: AiTurnState, role: OpponentRole, phase: ResolvedPhase) => Promise<OpponentContext>;
  generate: (ctx: OpponentContext) => Promise<OpponentOutcome>;
  provider: { provider: string; model: string | null };
  /** Insert the AI message; "duplicate" if this turn key was already posted. */
  postMessage: (state: AiTurnState, turnKey: string, phase: ResolvedPhase, out: OpponentOutcome) => Promise<"posted" | "duplicate">;
  /** Cross-examination: hand the floor to the human (conditional update). */
  passFloor: (state: AiTurnState, to: DebateSide) => Promise<void>;
  /** End the current phase early (conditional on phase index). */
  yieldPhase: (state: AiTurnState) => Promise<void>;
  now?: () => Date;
  staleMs?: number;
  log?: (msg: string, detail?: unknown) => void;
}

export type AiTurnResult =
  | { state: "idle"; reason: string }
  | { state: "yielded"; reason: string }
  | { state: "in_progress"; turnKey: string }
  | { state: "posted"; turnKey: string; ranProvider: boolean }
  | { state: "discarded"; turnKey: string; reason: string }
  | { state: "failed"; turnKey: string; errorCode: string; message: string };

export async function executeAiTurn(deps: AiTurnDeps, opts: { retryFailed?: boolean } = {}): Promise<AiTurnResult> {
  const now = deps.now ?? (() => new Date());
  const staleMs = deps.staleMs ?? AI_TURN_STALE_MS;
  const log = deps.log ?? (() => {});

  const state = await deps.loadState();
  if (!state) return { state: "idle", reason: "no_ai_seat" };

  const decision = decideAiTurn(state, now());
  if (decision.action === "idle") return { state: "idle", reason: decision.reason };
  if (decision.action === "yield") {
    await deps.yieldPhase(state);
    return { state: "yielded", reason: decision.reason };
  }

  const { turnKey, role, phase } = decision;
  const nowIso = now().toISOString();
  const claimFields = {
    status: "generating",
    error_code: null,
    provider: deps.provider.provider,
    model: deps.provider.model,
    updated_at: nowIso,
  };

  // ── Claim ──
  const claim = await claimAiTurn(deps.store, state.matchId, turnKey, claimFields, {
    now: now(),
    staleMs,
    retryFailed: opts.retryFailed === true,
    retryLimitMessage: "AI 對手本回合已多次失敗，已停止重試。你可以結束本階段或投降後重新開始。",
  });
  if (claim.kind === "done") return claim.result;
  if (claim.kind === "already_posted") {
    // Message landed but the floor transition may not have — redo it (idempotent).
    await afterPost(deps, state, phase);
    return { state: "posted", turnKey, ranProvider: false };
  }
  const { row: claimed, priorAttempts } = claim;

  const token = { status: "generating" as const, updated_at: claimed.updated_at };
  const finish = (fields: Record<string, unknown>) =>
    deps.store.updateIf(state.matchId, turnKey, token, { ...fields, updated_at: now().toISOString() });

  // ── Generate ──
  let out: OpponentOutcome;
  try {
    const ctx = await deps.buildContext(state, role, phase);
    out = await deps.generate(ctx);
  } catch (err) {
    const e = err instanceof AttemptsExhaustedError ? err.judgeError : toJudgeError(err);
    const attempts = err instanceof AttemptsExhaustedError ? err.attempts : 1;
    log("[ai-turn] generation failed", { matchId: state.matchId, turnKey, code: e.code, detail: e.detail });
    await finish({ status: "failed", error_code: e.code, attempts: priorAttempts + attempts });
    return { state: "failed", turnKey, errorCode: e.code, message: opponentPublicMessage(e.code) };
  }

  // ── Re-check: is this reply still in time and on turn? ──
  const fresh = await deps.loadState();
  const still =
    fresh &&
    fresh.status === "active" &&
    fresh.phaseIndex === state.phaseIndex &&
    fresh.currentTurnSide === state.aiSide &&
    fresh.aiMessagesInPhase === state.aiMessagesInPhase &&
    !(fresh.phaseDeadlineAt && new Date(fresh.phaseDeadlineAt) <= now());
  if (!still) {
    await finish({ status: "discarded", attempts: priorAttempts + out.attempts });
    return { state: "discarded", turnKey, reason: "state_changed" };
  }

  // ── Post + floor transition ──
  const posted = await deps.postMessage(fresh, turnKey, phase, out);
  if (posted === "duplicate") log("[ai-turn] message for this turn already existed", { turnKey });
  await finish({ status: "posted", attempts: priorAttempts + out.attempts });
  // Floor transitions are conditional updates, so running them again is safe.
  await afterPost(deps, fresh, phase);
  return { state: "posted", turnKey, ranProvider: true };
}

// ─── Turn claim (shared by the debate and banter AI turns) ──────────────────

export type AiTurnClaim =
  | { kind: "claimed"; row: AiTurnRow; priorAttempts: number }
  /** The message for this turn already landed; redo the after-post step. */
  | { kind: "already_posted" }
  | { kind: "done"; result: AiTurnResult };

/**
 * Claims `turnKey` for generation. Exactly one of N concurrent callers gets
 * "claimed": a fresh insert races on the primary key, a re-claim (stale
 * 'generating' or an explicit retry of 'failed') is a compare-and-swap on
 * status + updated_at.
 */
export async function claimAiTurn(
  store: AiTurnStore,
  matchId: string,
  turnKey: string,
  claimFields: Record<string, unknown>,
  opts: {
    now: Date;
    staleMs: number;
    retryFailed: boolean;
    /** Retry a failed turn without the button when this returns true (still capped). */
    autoRetryFailed?: (row: AiTurnRow) => boolean;
    retryLimitMessage: string;
  }
): Promise<AiTurnClaim> {
  const existing = await store.get(matchId, turnKey);
  const priorAttempts = existing?.attempts ?? 0;
  if (!existing) {
    const ins = await store.insert(matchId, turnKey, { ...claimFields, attempts: 0 });
    return ins.ok
      ? { kind: "claimed", row: ins.row, priorAttempts }
      : { kind: "done", result: { state: "in_progress", turnKey } };
  }
  if (existing.status === "posted") return { kind: "already_posted" };
  if (existing.status === "discarded") return { kind: "done", result: { state: "idle", reason: "discarded" } };

  const stale =
    existing.status === "generating" && opts.now.getTime() - new Date(existing.updated_at).getTime() >= opts.staleMs;
  const retry = existing.status === "failed" && (opts.retryFailed || opts.autoRetryFailed?.(existing) === true);
  if (existing.status === "failed" && !retry) {
    return {
      kind: "done",
      result: {
        state: "failed",
        turnKey,
        errorCode: existing.error_code ?? "internal",
        message: opponentPublicMessage(asCode(existing.error_code)),
      },
    };
  }
  if (!stale && !retry) return { kind: "done", result: { state: "in_progress", turnKey } };
  if (retry && priorAttempts >= MAX_TURN_PROVIDER_ATTEMPTS) {
    return { kind: "done", result: { state: "failed", turnKey, errorCode: "retry_limit", message: opts.retryLimitMessage } };
  }
  const row = await store.updateIf(matchId, turnKey, { status: existing.status, updated_at: existing.updated_at }, claimFields);
  return row ? { kind: "claimed", row, priorAttempts } : { kind: "done", result: { state: "in_progress", turnKey } };
}

async function afterPost(deps: AiTurnDeps, state: AiTurnState, phase: ResolvedPhase) {
  if (phase.alternating) await deps.passFloor(state, opposite(state.aiSide));
  else await deps.yieldPhase(state);
}

function asCode(code: string | null): ConstructorParameters<typeof JudgeError>[0] {
  const known = [
    "not_configured", "provider_unsupported", "mock_disabled", "timeout", "rate_limited", "provider_error",
    "provider_rejected", "safety_blocked", "empty_response", "invalid_json", "invalid_output",
    "transcript_unavailable", "internal",
  ];
  return (known.includes(code ?? "") ? code : "internal") as ConstructorParameters<typeof JudgeError>[0];
}
