import type { SupabaseClient } from "@supabase/supabase-js";
import { DEBATE_PHASES, PHASE_FINISHED } from "@/lib/debate-phases";

export interface AdvanceResult {
  changed: boolean;
  finished: boolean;
}

/**
 * Advances the debate phase iff the current phase's deadline has passed,
 * judged strictly by DB state + server time — the client can only ask "check
 * now", never dictate the next phase.
 *
 * Race safety: the UPDATE is guarded on the observed phase_index and
 * status='active', so of N concurrent callers exactly one advances; the rest
 * match zero rows and report changed:false. A skipped-ahead phase is
 * impossible because each caller only ever moves index → index+1 from the
 * value it just read.
 */
export async function advanceDebatePhaseIfExpired(
  admin: SupabaseClient,
  matchId: string
): Promise<AdvanceResult> {
  const { data: match } = await admin
    .from("matches")
    .select("id, status, mode, phase_index, current_phase, phase_deadline_at, ended_at")
    .eq("id", matchId)
    .single();

  if (!match || match.status !== "active" || match.ended_at) {
    return { changed: false, finished: false };
  }
  if (match.mode !== "debate") {
    return { changed: false, finished: false };
  }
  if (!match.phase_deadline_at) {
    return { changed: false, finished: false };
  }

  const now = new Date();
  if (new Date(match.phase_deadline_at) > now) {
    return { changed: false, finished: false };
  }

  const nowIso = now.toISOString();
  const currentIndex = (match.phase_index as number) ?? 0;
  const nextIndex = currentIndex + 1;
  const nextPhase = DEBATE_PHASES[nextIndex];

  if (nextPhase) {
    const deadline = new Date(now.getTime() + nextPhase.durationSeconds * 1000).toISOString();
    const { data: updated } = await admin
      .from("matches")
      .update({
        phase_index: nextIndex,
        current_phase: nextPhase.key,
        current_turn_side: nextPhase.side,
        phase_started_at: nowIso,
        phase_deadline_at: deadline,
        updated_at: nowIso,
      })
      .eq("id", matchId)
      .eq("status", "active")
      .eq("phase_index", currentIndex)
      .select("id");

    return { changed: (updated?.length ?? 0) > 0, finished: false };
  }

  // Last phase expired → debate is over. No winner yet: the AI judge settles
  // it later, so wins/losses are deliberately NOT updated here.
  const { data: updated } = await admin
    .from("matches")
    .update({
      status: "finished",
      current_phase: PHASE_FINISHED,
      current_turn_side: null,
      phase_started_at: null,
      phase_deadline_at: null,
      ended_at: nowIso,
      ended_reason: "debate_finished",
      updated_at: nowIso,
    })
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
