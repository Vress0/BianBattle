import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { getRankFromMmr } from "@/lib/rank";

export const dynamic = "force-dynamic";

const ONLINE_WINDOW_MS = 45_000;
const MAX_SPECTATORS = 12;

function rankIconUrl(mode: "debate" | "banter", rankTitle: string) {
  const folder = mode === "debate" ? "debate-ranks" : "banter-ranks";
  const fileName = rankTitle === "筑基" ? "築基" : rankTitle;
  return `/icons/${folder}/transparent/${fileName}.png`;
}

// GET /api/matches/[id]/spectators
// Returns logged-in viewers currently heartbeating in this match room, excluding
// the two match_players. No email or auth.users data is exposed.
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: matchId } = await params;

  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);
  if (!user) {
    return NextResponse.json({ error: "請先登入" }, { status: 401 });
  }

  const admin = createAdminClient();
  const sinceIso = new Date(Date.now() - ONLINE_WINDOW_MS).toISOString();

  const [{ data: match }, { data: players }, { data: presences }] = await Promise.all([
    admin.from("matches").select("id, mode").eq("id", matchId).single(),
    admin.from("match_players").select("user_id").eq("match_id", matchId),
    admin
      .from("lobby_presence")
      .select("user_id, last_seen_at")
      .eq("current_match_id", matchId)
      .eq("status", "in_match")
      .gt("last_seen_at", sinceIso)
      .order("last_seen_at", { ascending: false })
      .limit(50),
  ]);

  if (!match) {
    return NextResponse.json({ error: "找不到這場對戰" }, { status: 404 });
  }

  const mode = match.mode === "banter" ? "banter" : "debate";
  const playerIds = new Set((players ?? []).map((p) => p.user_id as string));
  const spectatorPresence = (presences ?? []).filter((p) => !playerIds.has(p.user_id as string));
  const spectatorIds = spectatorPresence.map((p) => p.user_id as string);

  if (spectatorIds.length === 0) {
    return NextResponse.json({ spectators: [], count: 0 });
  }

  const { data: profiles } = await admin
    .from("profiles")
    .select("id, nickname, avatar_url, debate_mmr, banter_mmr")
    .in("id", spectatorIds);

  const profileMap = new Map((profiles ?? []).map((p) => [p.id as string, p]));
  const spectators = spectatorPresence.slice(0, MAX_SPECTATORS).map((presence) => {
    const userId = presence.user_id as string;
    const profile = profileMap.get(userId);
    const mmr = mode === "banter"
      ? ((profile?.banter_mmr as number | null | undefined) ?? 1000)
      : ((profile?.debate_mmr as number | null | undefined) ?? 1000);
    const rank = getRankFromMmr(mmr, mode);

    return {
      userId,
      nickname: (profile?.nickname as string | null | undefined) ?? null,
      avatarUrl: (profile?.avatar_url as string | null | undefined) ?? null,
      mmr,
      rankName: rank.title,
      rankIconUrl: rankIconUrl(mode, rank.title),
      lastSeenAt: presence.last_seen_at as string,
    };
  });

  return NextResponse.json({
    spectators,
    count: spectatorPresence.length,
  });
}
