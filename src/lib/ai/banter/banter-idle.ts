// 人機嘴砲 idle close. SERVER-ONLY (service role).
//
// There is no scheduler, so the check runs lazily wherever an AI banter match
// is touched: opening the match page, the AI turn poke, and sending a line.
// After BANTER_IDLE_LIMIT_MS without a new line the match is finished with
// ended_reason 'timeout' and no winner (AI practice never counts), so an
// abandoned practice does not stay "in progress" forever.

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isAiPlayerRow } from "@/lib/ai-seat";
import { settleMatch } from "@/lib/match-settlement";
import { BANTER_IDLE_REASON, banterIdleExpired } from "@/lib/ai/banter/banter-rules";

/**
 * Close the match if it is an active 人機嘴砲 that has gone idle.
 * Returns true only when this call closed it.
 */
export async function closeIdleAiBanter(admin: SupabaseClient, matchId: string, now = new Date()): Promise<boolean> {
  const { data: match } = await admin
    .from("matches")
    .select("id, mode, status, started_at, ended_at")
    .eq("id", matchId)
    .maybeSingle();
  if (!match || match.mode !== "banter" || match.status !== "active" || match.ended_at) return false;

  const [{ data: players }, { data: lastRows }] = await Promise.all([
    admin.from("match_players").select("*").eq("match_id", matchId),
    admin
      .from("match_messages")
      .select("created_at")
      .eq("match_id", matchId)
      .order("created_at", { ascending: false })
      .limit(1),
  ]);
  if (!(players ?? []).some((p) => isAiPlayerRow(p))) return false; // human banter: not ours

  const lastMessageAt = (lastRows?.[0]?.created_at as string | undefined) ?? null;
  if (!banterIdleExpired({ startedAt: (match.started_at as string | null) ?? null, lastMessageAt }, now)) return false;

  const nowIso = now.toISOString();
  const { data: updated } = await admin
    .from("matches")
    .update({
      status: "finished",
      ended_at: nowIso,
      ended_reason: BANTER_IDLE_REASON,
      winner_side: null,
      current_turn_side: null,
      updated_at: nowIso,
    })
    .eq("id", matchId)
    .eq("status", "active")
    .is("ended_at", null)
    .select("id");
  if ((updated?.length ?? 0) === 0) return false; // someone else closed it first

  await admin.from("match_typing_status").delete().eq("match_id", matchId);
  // AI practice: marked settled without touching wins/losses/MMR. Idempotent.
  await settleMatch(admin, matchId);
  return true;
}
