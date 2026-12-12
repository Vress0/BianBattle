import { NextRequest, NextResponse } from "next/server";
import { settleMatch } from "@/lib/match-settlement";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { createAdminClient } from "@/lib/supabase/admin";
import { isInGracePeriod, opposedSide } from "@/lib/match-rules";
import { assertUserCanInteract } from "@/lib/moderation";

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: matchId } = await params;

  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);

  if (!user) {
    return NextResponse.json({ error: "未登入" }, { status: 401 });
  }

  const modCheck = await assertUserCanInteract(user.id);
  if (!modCheck.ok) return NextResponse.json({ error: modCheck.error }, { status: 403 });

  const admin = createAdminClient();

  const { data: match } = await admin
    .from("matches")
    .select("*")
    .eq("id", matchId)
    .single();

  if (!match) return NextResponse.json({ error: "找不到比賽" }, { status: 404 });
  const isAiMatch = match.has_ai === true;
  if (match.status !== "active") return NextResponse.json({ error: "比賽不在進行中" }, { status: 400 });
  if (match.ended_at) return NextResponse.json({ error: "比賽已結束" }, { status: 400 });

  const { data: player } = await admin
    .from("match_players")
    .select("id, side, user_id")
    .eq("match_id", matchId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!player) return NextResponse.json({ error: "你不是這場比賽的玩家" }, { status: 403 });

  const mySide = player.side as "pro" | "con";
  const winnerSide = opposedSide(mySide);
  const now = new Date().toISOString();
  const inGrace = isInGracePeriod(match.started_at);

  if (inGrace) {
    const { data: updated } = await admin
      .from("matches")
      .update({
        status: "cancelled",
        ended_at: now,
        ended_reason: "grace_surrender",
        surrendered_by: user.id,
        winner_side: null,
        is_rated: false,
        updated_at: now,
      })
      .eq("id", matchId)
      .is("ended_at", null)
      .select("id");

    if (!updated || updated.length === 0) {
      return NextResponse.json({ error: "比賽已結束" }, { status: 400 });
    }

    await admin
      .from("match_players")
      .update({ disconnected_at: null, forfeit_deadline_at: null })
      .eq("match_id", matchId);
    await admin.from("match_typing_status").delete().eq("match_id", matchId);

    // Clear status for surrendering player (both players had grace — cancel, not finish)
    await admin.from("user_statuses").upsert(
      { user_id: user.id, status: "online", current_match_id: null, current_mode: null, last_seen_at: now, updated_at: now },
      { onConflict: "user_id" }
    );
    return NextResponse.json({ ok: true, rated: false, reason: "grace_surrender" });
  }

  // Normal surrender
  const { data: updated } = await admin
    .from("matches")
    .update({
      status: "finished",
      ended_at: now,
      ended_reason: "surrender",
      surrendered_by: user.id,
      winner_side: winnerSide,
      // is_rated keeps the value set at creation (queue matches only);
      // practice matches against AI never count toward the ladder.
      ...(isAiMatch ? { is_rated: false } : {}),
      updated_at: now,
    })
    .eq("id", matchId)
    .is("ended_at", null)
    .select("id");

  if (!updated || updated.length === 0) {
    return NextResponse.json({ error: "比賽已結束" }, { status: 400 });
  }

  // Settlement — atomic and exactly once (DB function; see
  // src/lib/match-settlement.ts). Only the request that finished the match
  // reaches this point, and the function itself refuses a second run.
  const { data: opponentPlayer } = await admin
    .from("match_players")
    .select("user_id")
    .eq("match_id", matchId)
    .eq("side", winnerSide)
    .maybeSingle();

  const opponentUserId = typeof opponentPlayer?.user_id === "string" ? opponentPlayer.user_id : null;
  const playerIds = [user.id, ...(opponentUserId ? [opponentUserId] : [])];
  const settlement = await settleMatch(
    admin,
    matchId,
    isAiMatch ? undefined : { winnerUserId: opponentUserId, loserUserId: user.id }
  );

  await admin
    .from("match_players")
    .update({ disconnected_at: null, forfeit_deadline_at: null })
    .eq("match_id", matchId);
  await admin.from("match_typing_status").delete().eq("match_id", matchId);

  // Clear status for both players — match is over
  const allPlayerIds = playerIds;
  for (const uid of allPlayerIds) {
    await admin.from("user_statuses").upsert(
      { user_id: uid, status: "online", current_match_id: null, current_mode: null, last_seen_at: now, updated_at: now },
      { onConflict: "user_id" }
    );
  }

  return NextResponse.json({
    ok: true,
    rated: !isAiMatch && match.is_rated === true,
    reason: "surrender",
    settlement: settlement.status,
  });
}
