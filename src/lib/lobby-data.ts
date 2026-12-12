import { createClient } from "@/lib/supabase/server";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { getAdminBadgesByUserIds, type PublicAdminBadge } from "@/lib/admin-public";
import type { LobbyRoomEntry, LobbySlot } from "@/components/room/LobbyClient";

interface LobbyData {
  userId: string | null;
  myMmr: number | null;
  rooms: LobbyRoomEntry[];
  hadError: boolean;
}

const EMPTY_SLOT: LobbySlot = {
  userId: null,
  nickname: null,
  avatarUrl: null,
  mmr: null,
  wins: null,
  losses: null,
};

export async function fetchLobbyData(mode: "debate" | "banter"): Promise<LobbyData> {
  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);

  const { data: matches, error: matchesError } = await supabase
    .from("matches")
    .select(
      "id, title, topic, mode, format, status, winner_side, is_rated, ended_reason, current_phase, created_at, updated_at, started_at, ended_at"
    )
    .eq("mode", mode)
    .order("created_at", { ascending: false })
    .limit(50);

  if (matchesError) {
    return { userId: user?.id ?? null, myMmr: null, rooms: [], hadError: true };
  }

  const matchIds = (matches ?? []).map((m) => m.id as string);

  interface ProfileRow {
    nickname: string | null;
    avatar_url: string | null;
    wins: number | null;
    losses: number | null;
    debate_mmr: number | null;
    banter_mmr: number | null;
  }
  const profileMap: Record<string, ProfileRow> = {};
  const aiMatchIds = new Set<string>();
  const playersByMatch: Record<string, { pro: LobbySlot; con: LobbySlot }> = {};

  if (matchIds.length > 0) {
    const { data: players } = await supabase
      .from("match_players")
      .select("match_id, side, user_id")
      .in("match_id", matchIds);

    const userIds = [...new Set((players ?? []).map((p) => p.user_id as string | null).filter((v): v is string => !!v))];
    if (user && !userIds.includes(user.id)) userIds.push(user.id);
    let adminBadges: Record<string, PublicAdminBadge> = {};

    if (userIds.length > 0) {
      const [profilesResult, badges] = await Promise.all([
        supabase
          .from("profiles")
          .select("id, nickname, avatar_url, wins, losses, debate_mmr, banter_mmr")
          .in("id", userIds),
        getAdminBadgesByUserIds(userIds),
      ]);
      adminBadges = badges;
      const profiles = profilesResult.data;
      for (const p of profiles ?? []) {
        profileMap[p.id as string] = {
          nickname: (p.nickname as string | null) ?? null,
          avatar_url: (p.avatar_url as string | null) ?? null,
          wins: (p.wins as number | null) ?? null,
          losses: (p.losses as number | null) ?? null,
          debate_mmr: (p.debate_mmr as number | null) ?? null,
          banter_mmr: (p.banter_mmr as number | null) ?? null,
        };
      }
    }

    // AI practice matches have a seat with user_id NULL — they are personal
    // practice, not joinable rooms, so the public lobby skips them.
    for (const p of players ?? []) {
      if (p.user_id === null) aiMatchIds.add(p.match_id as string);
    }

    for (const p of players ?? []) {
      const matchId = p.match_id as string;
      if (aiMatchIds.has(matchId)) continue;
      if (!playersByMatch[matchId]) {
        playersByMatch[matchId] = { pro: { ...EMPTY_SLOT }, con: { ...EMPTY_SLOT } };
      }
      const prof = profileMap[p.user_id as string];
      const slot: LobbySlot = {
        userId: p.user_id as string,
        nickname: prof?.nickname ?? (p.user_id as string).slice(0, 8),
        avatarUrl: prof?.avatar_url ?? null,
        mmr: (mode === "debate" ? prof?.debate_mmr : prof?.banter_mmr) ?? null,
        wins: prof?.wins ?? null,
        losses: prof?.losses ?? null,
        adminBadge: adminBadges[p.user_id as string] ?? null,
      };
      if ((p.side as string) === "pro") playersByMatch[matchId].pro = slot;
      if ((p.side as string) === "con") playersByMatch[matchId].con = slot;
    }
  } else if (user) {
    const { data: me } = await supabase
      .from("profiles")
      .select("debate_mmr, banter_mmr")
      .eq("id", user.id)
      .maybeSingle();
    if (me) {
      profileMap[user.id] = {
        nickname: null,
        avatar_url: null,
        wins: null,
        losses: null,
        debate_mmr: (me.debate_mmr as number | null) ?? null,
        banter_mmr: (me.banter_mmr as number | null) ?? null,
      };
    }
  }

  const rooms: LobbyRoomEntry[] = (matches ?? []).filter((m) => !aiMatchIds.has(m.id as string)).map((m) => {
    const slots = playersByMatch[m.id as string] ?? { pro: { ...EMPTY_SLOT }, con: { ...EMPTY_SLOT } };
    return {
      id: m.id as string,
      title: m.title as string,
      topic: (m.topic as string | null) ?? null,
      status: m.status as string,
      format: (m.format as string | null) ?? "1v1",
      is_rated: (m.is_rated as boolean | null) ?? true,
      winner_side: (m.winner_side as string | null) ?? null,
      ended_reason: (m.ended_reason as string | null) ?? null,
      current_phase: (m.current_phase as string | null) ?? null,
      created_at: m.created_at as string,
      updated_at: (m.updated_at as string | null) ?? null,
      pro: slots.pro,
      con: slots.con,
      filled: (slots.pro.userId ? 1 : 0) + (slots.con.userId ? 1 : 0),
    };
  });

  const myProfile = user ? profileMap[user.id] : undefined;
  const myMmr = user
    ? ((mode === "debate" ? myProfile?.debate_mmr : myProfile?.banter_mmr) ?? 1000)
    : null;

  return { userId: user?.id ?? null, myMmr, rooms, hadError: false };
}
