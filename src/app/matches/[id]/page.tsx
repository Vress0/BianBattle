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
import { AI_OPPONENT_LABEL, aiMessageProvider, aiOpponentLabelFor, isAiMessageRow, isAiPlayerRow } from "@/lib/ai-seat";
import { answeredFromAiMeta, banterAwaitsAi, banterRoundsFromAiProfile, tallyBanter } from "@/lib/ai/banter/banter-rules";
import { replyToIdOf } from "@/lib/message-replies";
import { closeIdleAiBanter } from "@/lib/ai/banter/banter-idle";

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

  const loadMatch = () =>
    supabase
      .from("matches")
      .select("*") // includes phase_config / has_ai once migrated
      .eq("id", id)
      .single();
  let { data: match } = await loadMatch();

  if (!match) notFound();

  // 人機嘴砲 left idle (no line for 30 min) is closed on the next visit.
  if (match.mode === "banter" && match.status === "active" && (await closeIdleAiBanter(admin, id))) {
    match = (await loadMatch()).data ?? match;
  }

  const { data: rawPlayers } = await supabase
    .from("match_players")
    .select("*") // includes participant_type / ai_profile once migrated
    .eq("match_id", id);

  const { data: rawMessages } = await supabase
    .from("match_messages")
    .select("*") // includes author_type / ai_meta once migrated
    .eq("match_id", id)
    .order("created_at", { ascending: true });

  // AI seats / AI messages have user_id NULL — never query profiles for them.
  const playerUserIds = (rawPlayers ?? []).map((p) => p.user_id as string | null).filter((v): v is string => !!v);
  const messageUserIds = (rawMessages ?? []).map((m) => m.user_id as string | null).filter((v): v is string => !!v);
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
    proRaw?.user_id
      ? supabase
          .from("match_players")
          .select("side, match:matches!match_id(status, winner_side, is_rated, ended_at)")
          .eq("user_id", proRaw.user_id)
          .neq("match_id", id)
          .limit(20)
      : Promise.resolve({ data: null }),
    conRaw?.user_id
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
    proRaw?.user_id ? (modMap[proRaw.user_id] ?? null) : null
  );
  const conModerationStatus: PublicModerationStatus = getPublicModerationStatus(
    conRaw?.user_id ? (modMap[conRaw.user_id] ?? null) : null
  );

  const messages = (rawMessages ?? []).map((m) => {
    const isAi = isAiMessageRow(m);
    const uid = (m.user_id as string | null) ?? null;
    return {
      id: m.id as string,
      match_id: m.match_id as string,
      user_id: uid,
      side: m.side as string,
      content: m.content as string,
      round: m.round as number,
      phase: (m.phase as string | null) ?? null,
      message_type: (m.message_type as string | null) ?? null,
      reply_to_id: replyToIdOf(m),
      created_at: m.created_at as string,
      nickname: isAi ? AI_OPPONENT_LABEL : uid ? (profileMap[uid]?.nickname ?? null) : null,
      avatarUrl: uid ? (profileMap[uid]?.avatar_url ?? null) : null,
      is_ai: isAi,
      ai_provider: isAi ? aiMessageProvider(m) : null,
    };
  });

  // 人機嘴砲: rounds and whether 天機劍靈 owes a line — the same tally the AI
  // turn service uses, so the room only pokes the AI when it has work to do.
  const aiRaw = (rawPlayers ?? []).find((p) => isAiPlayerRow(p)) ?? null;
  let banterAi: { rounds: number; aiLines: number; awaitingAi: boolean } | null = null;
  if (match.mode === "banter" && aiRaw && (aiRaw.side === "pro" || aiRaw.side === "con")) {
    const rounds = banterRoundsFromAiProfile(aiRaw.ai_profile);
    const tally = tallyBanter(
      (rawMessages ?? []).map((m) => {
        const fromAi = isAiMessageRow(m);
        return {
          fromAi,
          createdAt: m.created_at as string,
          answeredHuman: fromAi ? answeredFromAiMeta(m.ai_meta) : null,
          turnKey: fromAi ? ((m.ai_turn_key as string | null) ?? null) : null,
        };
      })
    );
    banterAi = {
      rounds,
      aiLines: tally.aiLines,
      awaitingAi: banterAwaitsAi({ ...tally, rounds, aiSide: aiRaw.side as "pro" | "con" }),
    };
  }

  function buildPlayer(raw: typeof proRaw) {
    if (!raw) return null;
    const isAi = isAiPlayerRow(raw);
    const uid = (raw.user_id as string | null) ?? null;
    const prof = uid ? profileMap[uid] : undefined;
    const aiProfile = (raw.ai_profile ?? null) as { provider?: string } | null;
    return {
      user_id: uid,
      is_ai: isAi,
      ai_provider: isAi ? (aiProfile?.provider ?? null) : null,
      nickname: isAi ? aiOpponentLabelFor(raw.ai_profile) : (prof?.nickname ?? null),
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
            phase_config: match.phase_config ?? null,
            has_ai: match.has_ai === true,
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
          banterAi={banterAi}
          currentUserId={user?.id ?? null}
        />
      </div>
    </main>
  );
}
