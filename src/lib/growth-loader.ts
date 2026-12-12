// Loads a player's real match history for 修行紀錄. SERVER-ONLY.

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { RUBRIC, type DimensionKey } from "@/lib/ai/judge-schema";
import { isAiPlayerRow } from "@/lib/ai-seat";
import type { GrowthEntry } from "@/lib/growth";

export const GROWTH_MATCH_LIMIT = 200;

export interface RatingChangeRow {
  match_id: string;
  mode: string;
  result: string;
  rated: boolean;
  mmr_before: number;
  mmr_after: number;
  delta: number;
  created_at: string;
}

export interface GrowthLoad {
  entries: GrowthEntry[];
  truncated: boolean;
  ratingHistory: RatingChangeRow[] | null; // null = settlement migration not applied
  error: string | null;
}

type Dim = { score?: unknown };

export async function loadGrowthEntries(admin: SupabaseClient, userId: string): Promise<GrowthLoad> {
  const { data: seats, error: seatErr } = await admin
    .from("match_players")
    .select("match_id, side")
    .eq("user_id", userId)
    .order("joined_at", { ascending: false })
    .limit(GROWTH_MATCH_LIMIT + 1);
  // joined_at may not exist on very old schemas → retry without ordering.
  let seatRows = seats;
  if (seatErr) {
    const retry = await admin.from("match_players").select("match_id, side").eq("user_id", userId).limit(GROWTH_MATCH_LIMIT + 1);
    if (retry.error) return { entries: [], truncated: false, ratingHistory: null, error: "讀取對戰紀錄失敗" };
    seatRows = retry.data;
  }
  const truncated = (seatRows ?? []).length > GROWTH_MATCH_LIMIT;
  const sideByMatch = new Map((seatRows ?? []).slice(0, GROWTH_MATCH_LIMIT).map((s) => [s.match_id as string, s.side as string]));
  const ids = [...sideByMatch.keys()];

  const ratingHistory = await loadRatingHistory(admin, userId);
  if (ids.length === 0) return { entries: [], truncated, ratingHistory, error: null };

  const [{ data: matches, error: mErr }, { data: players }, { data: judgements }] = await Promise.all([
    admin.from("matches").select("*").in("id", ids).eq("status", "finished").eq("mode", "debate"),
    admin.from("match_players").select("*").in("match_id", ids),
    admin.from("match_judgements").select("*").in("match_id", ids).eq("judge_type", "ai").eq("status", "completed"),
  ]);
  if (mErr) return { entries: [], truncated, ratingHistory, error: "讀取對戰紀錄失敗" };

  const aiMatchIds = new Set((players ?? []).filter((p) => isAiPlayerRow(p)).map((p) => p.match_id as string));
  const judgementByMatch = new Map((judgements ?? []).map((j) => [j.match_id as string, j]));

  const entries: GrowthEntry[] = [];
  for (const m of matches ?? []) {
    const side = sideByMatch.get(m.id as string);
    if (side !== "pro" && side !== "con") continue;
    const j = judgementByMatch.get(m.id as string);
    const winner = (m.winner_side as string | null) ?? (j?.winner_side as string | null) ?? null;
    const result: GrowthEntry["result"] =
      winner === "draw" ? "draw" : winner === side ? "win" : winner === "pro" || winner === "con" ? "loss" : null;

    let judged: GrowthEntry["judged"] = null;
    if (j) {
      const output = ((j.raw_result as { output?: Record<string, unknown> } | null)?.output ?? {}) as {
        dimension_scores?: Record<string, Record<string, Dim>>;
        weaknesses?: Record<string, string[]>;
      };
      const dimsRaw = ((j.dimension_scores as Record<string, Record<string, Dim>> | null) ?? output.dimension_scores)?.[side];
      const dims: Partial<Record<DimensionKey, number>> = {};
      for (const d of RUBRIC) {
        const v = dimsRaw?.[d.key]?.score;
        if (typeof v === "number") dims[d.key] = v;
      }
      const total = (j[`${side}_score`] as number | null) ?? null;
      if (typeof total === "number") {
        judged = { total, dims, weaknesses: output.weaknesses?.[side] ?? [] };
      }
    }

    entries.push({
      matchId: m.id as string,
      endedAt: (m.ended_at as string | null) ?? (m.updated_at as string | null) ?? (m.created_at as string),
      topic: (m.topic as string | null) ?? null,
      isAi: m.has_ai === true || aiMatchIds.has(m.id as string),
      isRated: m.is_rated === true && m.has_ai !== true,
      side,
      result,
      judged,
    });
  }
  return { entries, truncated, ratingHistory, error: null };
}

async function loadRatingHistory(admin: SupabaseClient, userId: string): Promise<RatingChangeRow[] | null> {
  const { data, error } = await admin
    .from("match_rating_changes")
    .select("match_id, mode, result, rated, mmr_before, mmr_after, delta, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) return null;
  return (data ?? []) as RatingChangeRow[];
}
