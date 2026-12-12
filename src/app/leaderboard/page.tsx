import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import LeaderboardTabs, { type LeaderboardProfile } from "@/app/leaderboard/LeaderboardTabs";
import { getEffectiveUserStatus } from "@/lib/status-display";
import type { UserStatusRow } from "@/lib/status-display";
import { getPublicModerationStatus } from "@/lib/moderation-display";
import { getAdminBadgesByUserIds } from "@/lib/admin-public";

export default async function LeaderboardPage() {
  const supabase = await createClient();
  const admin = createAdminClient();

  // Each tab needs the real top N for its own column: fetch the top 100 per
  // ranking column (unordered LIMIT could drop the actual leaders) and merge.
  const cols = "id, nickname, avatar_url, wins, losses, debate_mmr, banter_mmr";
  const tops = await Promise.all(
    (["debate_mmr", "banter_mmr", "wins"] as const).map((col) =>
      supabase.from("profiles").select(cols).order(col, { ascending: false, nullsFirst: false }).limit(100)
    )
  );
  const error = tops.find((t) => t.error)?.error ?? null;
  const merged = new Map<string, Record<string, unknown>>();
  for (const t of tops) for (const p of t.data ?? []) merged.set(p.id as string, p);
  const rawProfiles = error ? null : [...merged.values()];

  const userIds = (rawProfiles ?? []).map((p) => p.id as string);
  const statusMap: Record<string, UserStatusRow> = {};
  const modMap: Record<string, { status: string; banned_until: string | null }> = {};
  const adminBadges = await getAdminBadgesByUserIds(userIds);

  if (userIds.length > 0) {
    const [{ data: statusRows }, { data: modRows }] = await Promise.all([
      supabase
        .from("user_statuses")
        .select("user_id, status, current_match_id, current_mode, last_seen_at")
        .in("user_id", userIds),
      admin
        .from("user_moderation_status")
        .select("user_id, status, banned_until")
        .in("user_id", userIds),
    ]);
    for (const row of statusRows ?? []) {
      statusMap[row.user_id as string] = row as UserStatusRow;
    }
    for (const m of modRows ?? []) {
      modMap[m.user_id as string] = {
        status: m.status as string,
        banned_until: (m.banned_until as string | null) ?? null,
      };
    }
  }

  const entries: LeaderboardProfile[] = (rawProfiles ?? []).map((p) => ({
    id: p.id as string,
    nickname: (p.nickname as string | null) ?? null,
    avatar_url: (p.avatar_url as string | null) ?? null,
    wins: (p.wins as number) ?? 0,
    losses: (p.losses as number) ?? 0,
    debate_mmr: (p.debate_mmr as number) ?? 1000,
    banter_mmr: (p.banter_mmr as number) ?? 1000,
    effectiveStatus: getEffectiveUserStatus(statusMap[p.id as string] ?? null),
    moderationStatus: getPublicModerationStatus(modMap[p.id as string] ?? null),
    adminBadge: adminBadges[p.id as string] ?? null,
  }));

  return (
    <main className="ink-mist-bg min-h-screen bg-slate-950">
      <div className="relative mx-auto max-w-4xl px-4 py-12">
        <div className="mb-2 text-xs font-semibold uppercase tracking-[0.3em] text-amber-200/85">
          宗門金榜・LEADERBOARD
        </div>
        <h1 className="serif-display text-3xl font-bold text-amber-50 md:text-4xl">排行榜</h1>
        <div className="gold-divider mt-3 w-24" />
        <p className="mt-3 text-slate-400">全平台修士論戰數據排名。</p>

        <div className="mt-10">
          {error ? (
            <div className="rounded-2xl border border-red-900/50 bg-red-950/20 py-14 text-center">
              <p className="text-red-400">載入排行榜時發生錯誤，請稍後再試。</p>
            </div>
          ) : (
            <LeaderboardTabs entries={entries} />
          )}
        </div>
      </div>
    </main>
  );
}
