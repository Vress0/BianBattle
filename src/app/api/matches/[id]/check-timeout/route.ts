import { NextRequest, NextResponse } from "next/server";
import { settleMatch } from "@/lib/match-settlement";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { isInGracePeriod, opposedSide } from "@/lib/match-rules";

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: matchId } = await params;

  // Same contract as advance-phase: any logged-in viewer may poke; the
  // outcome is decided purely from DB state + server time.
  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);
  if (!user) {
    return NextResponse.json({ error: "請先登入" }, { status: 401 });
  }

  const admin = createAdminClient();

  const { data: match } = await admin
    .from("matches")
    .select("*")
    .eq("id", matchId)
    .single();

  if (!match || match.status !== "active" || match.ended_at) {
    return NextResponse.json({ ok: true, changed: false });
  }

  if (isInGracePeriod(match.started_at)) {
    return NextResponse.json({ ok: true, changed: false, inGracePeriod: true });
  }

  const now = new Date();

  // Find any player whose forfeit_deadline_at has passed and hasn't been processed
  const { data: forfeitedPlayers } = await admin
    .from("match_players")
    .select("id, user_id, side, forfeit_deadline_at, forfeited_at")
    .eq("match_id", matchId)
    .not("forfeit_deadline_at", "is", null)
    .is("forfeited_at", null);

  const expired = (forfeitedPlayers ?? []).filter(
    (p) => p.forfeit_deadline_at && new Date(p.forfeit_deadline_at) <= now
  );

  if (expired.length === 0) {
    return NextResponse.json({ ok: true, changed: false });
  }

  // Take the first expired player (there should only be one in 1v1)
  const forfeiter = expired[0];
  const winnerSide = opposedSide(forfeiter.side as "pro" | "con");
  const nowIso = now.toISOString();

  // Idempotent match update
  const { data: updated } = await admin
    .from("matches")
    .update({
      status: "finished",
      ended_at: nowIso,
      ended_reason: "timeout",
      winner_side: winnerSide,
      // is_rated keeps its creation value; AI practice never counts.
      ...(match.has_ai ? { is_rated: false } : {}),
      updated_at: nowIso,
    })
    .eq("id", matchId)
    .is("ended_at", null)
    .select("id");

  if (!updated || updated.length === 0) {
    return NextResponse.json({ ok: true, changed: false });
  }

  // Mark player as forfeited
  await admin
    .from("match_players")
    .update({ forfeited_at: nowIso })
    .eq("id", forfeiter.id);

  const { data: winnerPlayer } = await admin
    .from("match_players")
    .select("user_id")
    .eq("match_id", matchId)
    .eq("side", winnerSide)
    .maybeSingle();

  const playerIds = [forfeiter.user_id, winnerPlayer?.user_id].filter((v): v is string => typeof v === "string");
  // Atomic, exactly-once settlement (see src/lib/match-settlement.ts).
  await settleMatch(
    admin,
    matchId,
    match.has_ai
      ? undefined
      : {
          winnerUserId: typeof winnerPlayer?.user_id === "string" ? winnerPlayer.user_id : null,
          loserUserId: typeof forfeiter.user_id === "string" ? forfeiter.user_id : null,
        }
  );

  await admin.from("match_typing_status").delete().eq("match_id", matchId);

  // Clear status for both players — match ended by timeout
  const allPlayerIds = playerIds;
  for (const uid of allPlayerIds) {
    await admin.from("user_statuses").upsert(
      { user_id: uid, status: "online", current_match_id: null, current_mode: null, last_seen_at: nowIso, updated_at: nowIso },
      { onConflict: "user_id" }
    );
  }

  return NextResponse.json({ ok: true, changed: true });
}
