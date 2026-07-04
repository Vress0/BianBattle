import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { getEffectiveUserStatus } from "@/lib/status-display";
import type { UserEffectiveStatus } from "@/lib/status-display";
import { getUserMatchResult } from "@/lib/match-display";
import type { UserMatchResultKey } from "@/lib/match-display";
import MatchRoom from "./MatchRoom";
import { getPublicModerationStatus } from "@/lib/moderation-display";
import type { PublicModerationStatus } from "@/lib/moderation-display";
import { getAdminBadgesByUserIds } from "@/lib/admin-public";

interface PageProps {
  params: Promise<{ id: string }>;
}

type StatusMap = Record<string, UserEffectiveStatus>;

interface ProfileData {
  nickname: string | null;
  avatar_url: string | null;
  bio: string | null;
  wins: number;
  losses: number;
  debate_mmr: number;
  banter_mmr: number;
}

type RecentRow = {
  side: string;
  match: {
    status: string;
    winner_side: string | null;
    is_rated: boolean | null;
    ended_at: string | null;
  } | null;
};

function processRecentResults(data: unknown[] | null): UserMatchResultKey[] {
  if (!data) return [];
  return (data as RecentRow[])
    .filter((r) => r.match && (r.match.status === "finished" || r.match.status === "cancelled"))
    .sort((a, b) => {
      const at = a.match?.ended_at ? new Date(a.match.ended_at).getTime() : 0;
      const bt = b.match?.ended_at ? new Date(b.match.ended_at).getTime() : 0;
      return bt - at;
    })
    .slice(0, 5)
    .map((r) =>
      getUserMatchResult(
        r.match!.status,
        r.match!.winner_side,
        r.match!.is_rated ?? false,
        r.side
      )
    );
}

export default async function MatchPage({ params }: PageProps) {
  const { id } = await params;
  const supabase = await createClient();
  const admin = createAdminClient();

  const user = await getCurrentUserSafe(supabase);

  const { data: match } = await supabase
    .from("matches")
    .select("id, title, mode, format, status, topic, pro_position, con_position, created_by, winner_side, started_at, ended_at, ended_reason, surrendered_by, is_rated, current_phase, current_turn_side, phase_index, phase_started_at, phase_deadline_at, created_at, updated_at")
    .eq("id", id)
    .single();

  if (!match) notFound();

  const { data: rawPlayers } = await supabase
    .from("match_players")
    .select("id, match_id, user_id, side, joined_at, disconnected_at, forfeit_deadline_at, forfeited_at, last_seen_at")
    .eq("match_id", id);

  const { data: rawMessages } = await supabase
    .from("match_messages")
    .select("id, match_id, user_id, side, content, round, phase, message_type, created_at")
    .eq("match_id", id)
    .order("created_at", { ascending: true });

  const playerUserIds = rawPlayers?.map((p) => p.user_id) ?? [];
  const messageUserIds = rawMessages?.map((m) => m.user_id) ?? [];
  const allUserIds = [...new Set([...playerUserIds, ...messageUserIds])];

  const proRaw = rawPlayers?.find((p) => p.side === "pro") ?? null;
  const conRaw = rawPlayers?.find((p) => p.side === "con") ?? null;

  // Expanded profile query + initial statuses + recent results + moderation (all parallel)
  const playerModIds = [proRaw?.user_id, conRaw?.user_id].filter(Boolean) as string[];
  const [profilesResult, statusesResult, proRecentResult, conRecentResult, modResult, adminBadges] = await Promise.all([
    allUserIds.length > 0
      ? supabase
          .from("profiles")
          .select("id, nickname, avatar_url, bio, wins, losses, debate_mmr, banter_mmr")
          .in("id", allUserIds)
      : Promise.resolve({ data: null }),
    playerUserIds.length > 0
      ? supabase
          .from("user_statuses")
          .select("user_id, status, current_match_id, current_mode, last_seen_at")
          .in("user_id", playerUserIds)
      : Promise.resolve({ data: null }),
    proRaw
      ? supabase
          .from("match_players")
          .select("side, match:matches!match_id(status, winner_side, is_rated, ended_at)")
          .eq("user_id", proRaw.user_id)
          .neq("match_id", id)
          .limit(20)
      : Promise.resolve({ data: null }),
    conRaw
      ? supabase
          .from("match_players")
          .select("side, match:matches!match_id(status, winner_side, is_rated, ended_at)")
          .eq("user_id", conRaw.user_id)
          .neq("match_id", id)
          .limit(20)
      : Promise.resolve({ data: null }),
    playerModIds.length > 0
      ? admin
          .from("user_moderation_status")
          .select("user_id, status, banned_until")
          .in("user_id", playerModIds)
      : Promise.resolve({ data: null }),
    getAdminBadgesByUserIds(allUserIds),
  ]);

  const profileMap: Record<string, ProfileData> = {};
  for (const p of profilesResult.data ?? []) {
    profileMap[p.id] = {
      nickname: p.nickname ?? null,
      avatar_url: p.avatar_url ?? null,
      bio: p.bio ?? null,
      wins: (p.wins as number | null) ?? 0,
      losses: (p.losses as number | null) ?? 0,
      debate_mmr: (p.debate_mmr as number | null) ?? 1000,
      banter_mmr: (p.banter_mmr as number | null) ?? 1000,
    };
  }

  const initialStatuses: StatusMap = {};
  for (const row of statusesResult.data ?? []) {
    const r = row as {
      user_id: string;
      status: string;
      current_match_id: string | null;
      current_mode: string | null;
      last_seen_at: string;
    };
    initialStatuses[r.user_id] = getEffectiveUserStatus(r);
  }

  const proRecentResults = processRecentResults(proRecentResult.data);
  const conRecentResults = processRecentResults(conRecentResult.data);

  const modMap: Record<string, { status: string; banned_until: string | null }> = {};
  for (const m of modResult.data ?? []) {
    modMap[(m as { user_id: string }).user_id] = {
      status: (m as { status: string }).status,
      banned_until: (m as { banned_until: string | null }).banned_until ?? null,
    };
  }
  const proModerationStatus: PublicModerationStatus = getPublicModerationStatus(
    proRaw ? (modMap[proRaw.user_id] ?? null) : null
  );
  const conModerationStatus: PublicModerationStatus = getPublicModerationStatus(
    conRaw ? (modMap[conRaw.user_id] ?? null) : null
  );

  const messages = (rawMessages ?? []).map((m) => ({
    id: m.id,
    match_id: m.match_id,
    user_id: m.user_id,
    side: m.side,
    content: m.content,
    round: m.round,
    phase: m.phase ?? null,
    message_type: m.message_type ?? null,
    created_at: m.created_at,
    nickname: profileMap[m.user_id]?.nickname ?? null,
    avatarUrl: profileMap[m.user_id]?.avatar_url ?? null,
  }));

  function buildPlayer(raw: typeof proRaw) {
    if (!raw) return null;
    const prof = profileMap[raw.user_id];
    return {
      user_id: raw.user_id,
      nickname: prof?.nickname ?? null,
      disconnected_at: raw.disconnected_at ?? null,
      forfeit_deadline_at: raw.forfeit_deadline_at ?? null,
      avatar_url: prof?.avatar_url ?? null,
      bio: prof?.bio ?? null,
      wins: prof?.wins ?? 0,
      losses: prof?.losses ?? 0,
      debate_mmr: prof?.debate_mmr ?? 1000,
      banter_mmr: prof?.banter_mmr ?? 1000,
    };
  }

  return (
    <main className="ink-mist-bg min-h-screen overflow-x-hidden bg-slate-950 lg:h-[calc(100dvh-64px)] lg:min-h-0 lg:overflow-hidden">
      <div className="relative mx-auto flex w-full max-w-[1800px] flex-col px-4 py-5 sm:px-6 lg:h-full lg:min-h-0 lg:px-6 lg:py-3 xl:px-8 2xl:px-10">
        <MatchRoom
          match={{
            id: match.id,
            title: match.title,
            mode: match.mode,
            status: match.status,
            topic: match.topic,
            pro_position: match.pro_position ?? null,
            con_position: match.con_position ?? null,
            started_at: match.started_at ?? null,
            ended_at: match.ended_at ?? null,
            ended_reason: match.ended_reason ?? null,
            winner_side: match.winner_side ?? null,
            is_rated: match.is_rated ?? true,
            current_phase: match.current_phase ?? null,
            current_turn_side: match.current_turn_side ?? null,
            phase_index: match.phase_index ?? 0,
            phase_started_at: match.phase_started_at ?? null,
            phase_deadline_at: match.phase_deadline_at ?? null,
          }}
          proPlayer={buildPlayer(proRaw)}
          conPlayer={buildPlayer(conRaw)}
          proRecentResults={proRecentResults}
          conRecentResults={conRecentResults}
          proModerationStatus={proModerationStatus}
          conModerationStatus={conModerationStatus}
          initialStatuses={initialStatuses}
          adminBadges={adminBadges}
          messages={messages}
          currentUserId={user?.id ?? null}
        />
      </div>
    </main>
  );
}
