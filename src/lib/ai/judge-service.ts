// 天機裁決 job orchestration: claim → load transcript → run provider →
// finalize. Pure with respect to I/O (store, loader, runner, clock are
// injected), so concurrency and failure handling are unit-tested.
//
// Guarantees:
//   * At most one in-flight LLM call per match: only the request that wins the
//     atomic claim runs the provider; everyone else gets the current row.
//   * A request whose claim went stale (and was re-claimed by someone else)
//     can never overwrite the newer attempt: finalize is conditional on the
//     claim token (status='judging' AND updated_at = token).
//   * No silent mock: an unconfigured/unsupported provider or any provider
//     failure produces status='failed' with a coded, user-facing message.
//   * judged_at is the time the verdict was actually produced.

import { JudgeError, toJudgeError } from "@/lib/ai/judge-errors";
import type { JudgeInput } from "@/lib/ai/judge-prompt";
import { JUDGE_PROMPT_VERSION } from "@/lib/ai/judge-prompt";
import type { ResolvedJudgeProvider } from "@/lib/ai/judge-provider";
import type { JudgeRunOutcome, ReadyJudgeProvider } from "@/lib/ai/judge";
import { AttemptsExhaustedError } from "@/lib/ai/retry";
import { JudgementStoreError, type JudgementRecord, type JudgementStatus, type JudgementStore } from "@/lib/ai/judge-store";

/**
 * Columns added by migration 20261110000100_judge_rubric_v2.sql. If that
 * migration has not been applied yet, the verdict is written without them;
 * the same data stays in raw_result.output and the API reads it from there.
 */
export const RUBRIC_V2_COLUMNS = ["rubric_version", "dimension_scores", "key_clashes", "citations", "improvements"] as const;

/**
 * A 'judging' row older than this is considered abandoned (crashed or killed
 * function) and may be re-claimed. Must exceed the route's maxDuration so a
 * live request is never treated as dead.
 */
export const JUDGING_STALE_MS = 150_000;

export interface JudgeServiceDeps {
  store: JudgementStore;
  resolveProvider: () => ResolvedJudgeProvider;
  loadInput: () => Promise<JudgeInput>;
  runJudge: (input: JudgeInput, provider: ReadyJudgeProvider) => Promise<JudgeRunOutcome>;
  now?: () => Date;
  staleMs?: number;
  log?: (message: string, detail?: unknown) => void;
  /** Recorded with the verdict (debate vs banter prompt); default: debate. */
  promptVersion?: string;
}

export type JudgeServiceOutcome =
  | "completed" // this request produced the verdict
  | "failed" // this request ran and recorded a failure
  | "already_completed" // verdict / skip already existed
  | "in_progress" // another request holds a live claim
  | "superseded"; // our claim went stale and someone else took over

export interface JudgeServiceResult {
  row: JudgementRecord | null;
  outcome: JudgeServiceOutcome;
  ranProvider: boolean;
}

type ClaimResult = { claimed: true; row: JudgementRecord } | { claimed: false; row: JudgementRecord | null };

const CLAIMABLE: ReadonlySet<JudgementStatus> = new Set<JudgementStatus>(["pending", "failed"]);

export async function claimJudgement(
  store: JudgementStore,
  matchId: string,
  claimFields: Record<string, unknown>,
  now: Date,
  staleMs: number = JUDGING_STALE_MS
): Promise<ClaimResult> {
  const nowIso = now.toISOString();
  const fields = { ...claimFields, status: "judging", error_message: null, updated_at: nowIso };

  const existing = await store.get(matchId);

  if (!existing) {
    const inserted = await store.insert(matchId, fields);
    if (inserted.ok) return { claimed: true, row: inserted.row };
    return { claimed: false, row: await store.get(matchId) };
  }

  const isStaleJudging =
    existing.status === "judging" && now.getTime() - new Date(existing.updated_at).getTime() >= staleMs;

  if (!CLAIMABLE.has(existing.status) && !isStaleJudging) {
    return { claimed: false, row: existing };
  }

  const updated = await store.updateIf(
    existing.id,
    { status: existing.status, updated_at: existing.updated_at },
    fields
  );
  if (updated) return { claimed: true, row: updated };
  return { claimed: false, row: await store.get(matchId) };
}

export async function executeJudgement(matchId: string, deps: JudgeServiceDeps): Promise<JudgeServiceResult> {
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? (() => {});
  const promptVersion = deps.promptVersion ?? JUDGE_PROMPT_VERSION;
  const resolved = deps.resolveProvider();

  const claim = await claimJudgement(
    deps.store,
    matchId,
    { provider: resolved.provider, model_name: resolved.model },
    now(),
    deps.staleMs
  );

  if (!claim.claimed) {
    const status = claim.row?.status;
    return {
      row: claim.row,
      outcome: status === "judging" ? "in_progress" : "already_completed",
      ranProvider: false,
    };
  }

  const startedAt = now();
  const token = { status: "judging" as const, updated_at: claim.row.updated_at };

  const finalize = async (fields: Record<string, unknown>, outcome: "completed" | "failed", ran: boolean) => {
    const finishedIso = now().toISOString();
    let row: JudgementRecord | null;
    try {
      row = await deps.store.updateIf(claim.row.id, token, { ...fields, updated_at: finishedIso });
    } catch (err) {
      if (!(err instanceof JudgementStoreError) || err.code !== "schema_missing") throw err;
      log("[judge] rubric v2 columns missing — writing legacy columns only", { matchId });
      const legacy = { ...fields, updated_at: finishedIso };
      for (const col of RUBRIC_V2_COLUMNS) delete (legacy as Record<string, unknown>)[col];
      row = await deps.store.updateIf(claim.row.id, token, legacy);
    }
    if (!row) {
      log("[judge] claim superseded before finalize", { matchId });
      return { row: await deps.store.get(matchId), outcome: "superseded" as const, ranProvider: ran };
    }
    return { row, outcome, ranProvider: ran };
  };

  const fail = (err: JudgeError, attempts: number, extra: Record<string, unknown> = {}) => {
    log("[judge] failed", { matchId, code: err.code, detail: err.detail, attempts });
    return finalize(
      {
        status: "failed",
        provider: resolved.provider,
        model_name: resolved.model,
        winner_side: null,
        pro_score: null,
        con_score: null,
        summary: null,
        pro_feedback: null,
        con_feedback: null,
        key_reasoning: null,
        best_arguments: null,
        weaknesses: null,
        action_analysis: null,
        rubric_version: null,
        dimension_scores: null,
        key_clashes: null,
        citations: null,
        improvements: null,
        judged_at: null,
        error_message: err.publicMessage,
        raw_result: {
          error: { code: err.code, attempts },
          meta: { prompt_version: promptVersion, duration_ms: now().getTime() - startedAt.getTime(), ...extra },
        },
      },
      "failed",
      attempts > 0
    );
  };

  if (!resolved.ok) {
    return fail(resolved.error, 0);
  }

  let input: JudgeInput;
  try {
    input = await deps.loadInput();
  } catch (err) {
    const e = err instanceof JudgeError ? err : new JudgeError("transcript_unavailable", errName(err));
    return fail(e, 0);
  }

  let outcome: JudgeRunOutcome;
  try {
    outcome = await deps.runJudge(input, resolved);
  } catch (err) {
    if (err instanceof AttemptsExhaustedError) {
      return fail(err.judgeError, err.attempts, { transcript: input.transcript_meta });
    }
    return fail(toJudgeError(err), 1, { transcript: input.transcript_meta });
  }

  const r = outcome.result;
  const judgedAt = now();
  return finalize(
    {
      status: "completed",
      provider: outcome.provider,
      model_name: outcome.model,
      winner_side: r.winner_side,
      pro_score: r.pro_score,
      con_score: r.con_score,
      summary: r.summary,
      pro_feedback: r.pro_feedback,
      con_feedback: r.con_feedback,
      key_reasoning: r.key_reasoning,
      best_arguments: r.best_arguments,
      weaknesses: r.weaknesses,
      action_analysis: r.action_analysis,
      rubric_version: r.rubric_version,
      dimension_scores: r.dimension_scores,
      key_clashes: r.key_clashes,
      citations: r.citations,
      improvements: r.improvements,
      error_message: null,
      judged_at: judgedAt.toISOString(),
      raw_result: {
        output: r,
        meta: {
          prompt_version: promptVersion,
          provider: outcome.provider,
          model: outcome.model,
          is_mock: outcome.provider === "mock",
          attempts: outcome.attempts,
          failed_attempts: outcome.failedAttempts.map((f) => ({ attempt: f.attempt, code: f.code })),
          usage: outcome.usage,
          duration_ms: judgedAt.getTime() - startedAt.getTime(),
          transcript: input.transcript_meta,
          validation: outcome.audit,
          consistency: outcome.consistency,
          length_stats: lengthStats(input),
        },
      },
    },
    "completed",
    true
  );
}

/** Audit-only: lets reviewers check that verdicts don't simply track length. */
function lengthStats(input: JudgeInput) {
  const stat = (side: "pro" | "con") => {
    const msgs = input.messages.filter((m) => m.side === side);
    return { messages: msgs.length, chars: msgs.reduce((s, m) => s + m.content.length, 0) };
  };
  return { pro: stat("pro"), con: stat("con") };
}

function errName(err: unknown): string {
  return err instanceof Error ? err.name : "unknown";
}
