// 人機嘴砲 turn orchestration. Pure w.r.t. I/O (all effects injected) so the
// rules and race handling are unit-tested — same guarantees as the debate
// AI turn (ai-turn-service.ts), whose claim logic it shares:
//   * The AI speaks only when the server state says it owes a line.
//   * One LLM call per AI line: line N is claimed as turn key "bN".
//   * One message per line even if a claim goes stale (unique ai_turn_key).
//   * After the last round the match is closed (idempotent conditional update).
// Unlike debate, a reply is NOT discarded when the player keeps typing during
// generation: it still answers what they said; their newer lines are answered
// by the next line (answered_human tracks what each line has seen).

import { AttemptsExhaustedError } from "@/lib/ai/retry";
import { opponentPublicMessage, toJudgeError } from "@/lib/ai/judge-errors";
import {
  AI_TURN_STALE_MS,
  claimAiTurn,
  type AiTurnResult,
  type AiTurnStore,
} from "@/lib/ai/opponent/ai-turn-service";
import type { BanterContext } from "@/lib/ai/banter/banter-prompt";
import type { BanterOutcome } from "@/lib/ai/banter/banter-runner";
import { BANTER_SETTLE_MS, decideBanterTurn, type BanterTurnState } from "@/lib/ai/banter/banter-rules";

export interface BanterLine {
  turnKey: string;
  round: number;
  opening: boolean;
  final: boolean;
  /** Player lines that existed when the turn was decided. */
  answeredHuman: number;
}

export interface BanterTurnDeps {
  store: AiTurnStore;
  loadState: () => Promise<BanterTurnState | null>;
  buildContext: (state: BanterTurnState, line: BanterLine) => Promise<BanterContext>;
  generate: (ctx: BanterContext) => Promise<BanterOutcome>;
  provider: { provider: string; model: string | null };
  /** Insert the AI turn's messages; "duplicate" if this turn key was already posted. */
  postMessage: (state: BanterTurnState, line: BanterLine, out: BanterOutcome) => Promise<"posted" | "duplicate">;
  /** Close the match after the last round (conditional on it still being active). */
  finishMatch: (state: BanterTurnState) => Promise<void>;
  now?: () => Date;
  staleMs?: number;
  settleMs?: number;
  /** Waits out the short settle inside the request (default: real timer). */
  sleep?: (ms: number) => Promise<void>;
  log?: (msg: string, detail?: unknown) => void;
}

export type BanterTurnResult = AiTurnResult | { state: "finished" };

export async function executeBanterTurn(
  deps: BanterTurnDeps,
  opts: { retryFailed?: boolean } = {}
): Promise<BanterTurnResult> {
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? (() => {});
  const decideOpts = { settleMs: deps.settleMs };

  let state = await deps.loadState();
  if (!state) return { state: "idle", reason: "no_ai_seat" };

  let decision = decideBanterTurn(state, now(), decideOpts);
  // 秒回: the room pokes right after the player sends, i.e. inside the short
  // settle window. Wait it out here (once) instead of answering "settling"
  // and making the client poll again.
  if (decision.action === "idle" && decision.reason === "settling" && state.lastHumanAt) {
    const settleMs = deps.settleMs ?? BANTER_SETTLE_MS;
    const left = settleMs - (now().getTime() - new Date(state.lastHumanAt).getTime());
    if (left > 0 && left <= settleMs) {
      await (deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms))))(left);
      const again = await deps.loadState();
      if (!again) return { state: "idle", reason: "no_ai_seat" };
      state = again;
      decision = decideBanterTurn(state, now(), decideOpts);
    }
  }
  if (decision.action === "idle") return { state: "idle", reason: decision.reason };
  if (decision.action === "finish") {
    await deps.finishMatch(state);
    return { state: "finished" };
  }

  const line: BanterLine = {
    turnKey: decision.turnKey,
    round: decision.round,
    opening: decision.opening,
    final: decision.final,
    answeredHuman: state.humanLines,
  };
  const claim = await claimAiTurn(
    deps.store,
    state.matchId,
    line.turnKey,
    {
      status: "generating",
      error_code: null,
      provider: deps.provider.provider,
      model: deps.provider.model,
      updated_at: now().toISOString(),
    },
    {
      now: now(),
      staleMs: deps.staleMs ?? AI_TURN_STALE_MS,
      retryFailed: opts.retryFailed === true,
      // Banter is free-form: if the player spoke again after this line failed,
      // try again with the new context instead of waiting for the button.
      autoRetryFailed: (row) =>
        state.lastHumanAt !== null && new Date(state.lastHumanAt).getTime() > new Date(row.updated_at).getTime(),
      retryLimitMessage: "天機劍靈這一句已多次失敗，已停止重試。你可以認輸後重新開一場。",
    }
  );
  if (claim.kind === "done") return claim.result;
  if (claim.kind === "already_posted") {
    // The line landed earlier; only the finish step may be missing.
    if (line.final) await deps.finishMatch(state);
    return { state: "posted", turnKey: line.turnKey, ranProvider: false };
  }
  const { row: claimed, priorAttempts } = claim;

  const token = { status: "generating" as const, updated_at: claimed.updated_at };
  const finish = (fields: Record<string, unknown>) =>
    deps.store.updateIf(state.matchId, line.turnKey, token, { ...fields, updated_at: now().toISOString() });

  // ── Generate ──
  let out: BanterOutcome;
  try {
    const ctx = await deps.buildContext(state, line);
    out = await deps.generate(ctx);
  } catch (err) {
    const e = err instanceof AttemptsExhaustedError ? err.judgeError : toJudgeError(err);
    const attempts = err instanceof AttemptsExhaustedError ? err.attempts : 1;
    log("[banter-turn] generation failed", { matchId: state.matchId, turnKey: line.turnKey, code: e.code, detail: e.detail });
    await finish({ status: "failed", error_code: e.code, attempts: priorAttempts + attempts });
    return { state: "failed", turnKey: line.turnKey, errorCode: e.code, message: opponentPublicMessage(e.code) };
  }

  // ── Re-check: still open, and no other AI line landed meanwhile ──
  const fresh = await deps.loadState();
  if (!fresh) {
    // Could not re-read the match: keep the line retryable rather than
    // discarding it (a discarded key is never claimed again).
    await finish({ status: "failed", error_code: "internal", attempts: priorAttempts + out.attempts });
    return { state: "failed", turnKey: line.turnKey, errorCode: "internal", message: "天機劍靈暫時無法回嘴，請稍後重試" };
  }
  if (fresh.status !== "active" || fresh.aiLines !== state.aiLines) {
    await finish({ status: "discarded", attempts: priorAttempts + out.attempts });
    return { state: "discarded", turnKey: line.turnKey, reason: "state_changed" };
  }

  // ── Post (+ close the match after the last round) ──
  const posted = await deps.postMessage(fresh, line, out);
  if (posted === "duplicate") log("[banter-turn] line for this turn already existed", { turnKey: line.turnKey });
  await finish({ status: "posted", attempts: priorAttempts + out.attempts });
  if (line.final) await deps.finishMatch(fresh);
  return { state: "posted", turnKey: line.turnKey, ranProvider: true };
}
