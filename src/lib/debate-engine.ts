import type { SupabaseClient } from "@supabase/supabase-js";
import { PHASE_FINISHED, resolveMatchPhases, type ResolvedPhase } from "@/lib/debate-formats";

export interface AdvanceResult {
  changed: boolean;
  finished: boolean;
}

export type PhaseTransition =
  | {
      kind: "next";
      nextIndex: number;
      fields: {
        phase_index: number;
        current_phase: string;
        current_turn_side: "pro" | "con" | null;
        phase_started_at: string;
        phase_deadline_at: string;
        updated_at: string;
      };
    }
  | {
      kind: "finish";
      fields: {
        status: "finished";
        current_phase: string;
        current_turn_side: null;
        phase_started_at: null;
        phase_deadline_at: null;
        ended_at: string;
        ended_reason: "debate_finished";
        updated_at: string;
      };
    };

/** Pure: what the match row becomes after leaving phase `currentIndex`. */
export function computeTransition(phases: ResolvedPhase[], currentIndex: number, now: Date): PhaseTransition {
  const nowIso = now.toISOString();
  const nextIndex = currentIndex + 1;
  const next = phases[nextIndex];
  if (next) {
    return {
      kind: "next",
      nextIndex,
      fields: {
        phase_index: nextIndex,
        current_phase: next.key,
        current_turn_side: next.leadSide,
        phase_started_at: nowIso,
        phase_deadline_at: new Date(now.getTime() + next.durationSeconds * 1000).toISOString(),
        updated_at: nowIso,
      },
    };
  }
  // Last phase over → debate finished. No winner yet: the AI judge settles it
  // later, so wins/losses are deliberately NOT updated here.
  return {
    kind: "finish",
    fields: {
      status: "finished",
      current_phase: PHASE_FINISHED,
      current_turn_side: null,
      phase_started_at: null,
      phase_deadline_at: null,
      ended_at: nowIso,
      ended_reason: "debate_finished",
      updated_at: nowIso,
    },
  };
}

export interface AdvanceOptions {
  /**
   * "expired": only if the DB deadline has passed (anyone may poke).
   * "yield":   the caller already verified the speaker may end the phase.
   */
  reason: "expired" | "yield";
  /** Advance only if the match is still at this phase index. */
  expectedIndex?: number;
}

/**
 * Moves the debate to the next phase, judged strictly by DB state + server
 * time — the client can only ask, never dictate the next phase.
 *
 * Race safety: the UPDATE is guarded on the observed phase_index and
 * status='active', so of N concurrent callers exactly one advances; the rest
 * match zero rows and report changed:false. Skipping a phase is impossible
 * because each caller only ever moves index → index+1 from the value it read.
 *
 * Reads `select("*")` so this keeps working before the phase_config
 * migration is applied (missing column → legacy classic flow).
 */
export async function advancePhase(
  admin: SupabaseClient,
  matchId: string,
  opts: AdvanceOptions
): Promise<AdvanceResult> {
  const { data: match } = await admin.from("matches").select("*").eq("id", matchId).single();

  if (!match || match.status !== "active" || match.ended_at) return { changed: false, finished: false };
  if (match.mode !== "debate" || match.current_phase === null) return { changed: false, finished: false };

  const currentIndex = (match.phase_index as number) ?? 0;
  if (opts.expectedIndex !== undefined && opts.expectedIndex !== currentIndex) {
    return { changed: false, finished: false };
  }

  const now = new Date();
  if (opts.reason === "expired") {
    if (!match.phase_deadline_at || new Date(match.phase_deadline_at as string) > now) {
      return { changed: false, finished: false };
    }
  }

  const phases = resolveMatchPhases(match.phase_config);
  const transition = computeTransition(phases, currentIndex, now);

  if (transition.kind === "next") {
    const { data: updated } = await admin
      .from("matches")
      .update(transition.fields)
      .eq("id", matchId)
      .eq("status", "active")
      .eq("phase_index", currentIndex)
      .select("id");
    return { changed: (updated?.length ?? 0) > 0, finished: false };
  }

  const { data: updated } = await admin
    .from("matches")
    .update(transition.fields)
    .eq("id", matchId)
    .eq("status", "active")
    .eq("phase_index", currentIndex)
    .is("ended_at", null)
    .select("id");

  const finished = (updated?.length ?? 0) > 0;
  if (finished) {
    await admin.from("match_typing_status").delete().eq("match_id", matchId);
  }
  return { changed: finished, finished };
}

/** Back-compat wrapper used by the advance-phase poke and messages API. */
export function advanceDebatePhaseIfExpired(admin: SupabaseClient, matchId: string): Promise<AdvanceResult> {
  return advancePhase(admin, matchId, { reason: "expired" });
}
