import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const limit = Math.min(Number(searchParams.get("limit") ?? "50"), 100);

  const admin = createAdminClient();

  const { data: matches, error } = await admin
    .from("matches")
    .select("id, mode, topic, status, winner_side, is_rated, created_at, started_at, ended_at")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error || !matches) {
    return NextResponse.json({ error: "查詢失敗" }, { status: 500 });
  }

  const matchIds = matches.map((m) => m.id as string);

  const { data: players } = matchIds.length > 0
    ? await admin
        .from("match_players")
        .select("match_id, user_id, side")
        .in("match_id", matchIds)
    : { data: null };

  // AI seats have user_id NULL — never pass NULL into a uuid IN filter.
  const playerUserIds = [...new Set((players ?? []).map((p) => p.user_id as string | null).filter((v): v is string => !!v))];

  const { data: profiles } = playerUserIds.length > 0
    ? await admin.from("profiles").select("id, nickname").in("id", playerUserIds)
    : { data: null };

  const nicknameMap: Record<string, string | null> = {};
  for (const p of profiles ?? []) {
    nicknameMap[p.id as string] = (p.nickname as string | null) ?? null;
  }

  type PlayerRow = { match_id: string; user_id: string | null; side: string };
  const playersByMatch: Record<string, { user_id: string; nickname: string | null; side: string }[]> = {};
  for (const p of (players ?? []) as PlayerRow[]) {
    if (!playersByMatch[p.match_id]) playersByMatch[p.match_id] = [];
    playersByMatch[p.match_id].push({
      user_id:  p.user_id ?? "ai",
      nickname: p.user_id ? (nicknameMap[p.user_id] ?? null) : "天機劍靈（AI）",
      side:     p.side,
    });
  }

  const result = matches.map((m) => ({
    id:         m.id as string,
    mode:       m.mode as string,
    topic:      (m.topic as string | null) ?? null,
    status:     m.status as string,
    winner_side: (m.winner_side as string | null) ?? null,
    is_rated:   m.is_rated as boolean,
    created_at: m.created_at as string,
    started_at: (m.started_at as string | null) ?? null,
    ended_at:   (m.ended_at as string | null) ?? null,
    players:    playersByMatch[m.id as string] ?? [],
  }));

  return NextResponse.json({ matches: result });
}
