// Per-user AI usage limits (cost control). SERVER-ONLY.
//
// AI practice matches are counted from `matches` (created_by + has_ai).
// Coach questions and prep-tool generations are metered in
// `ai_usage_events` (migration 20261210000300_ai_coach_usage.sql). When that
// table is missing the metered features fail closed — an unmetered LLM
// endpoint is a cost risk, so we never "allow on error".

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export type AiUsageKind = "coach" | "prep";

export interface UsageLimit {
  perDay: number;
  perMinute: number;
}

function intEnv(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

export function getUsageLimits(): Record<AiUsageKind, UsageLimit> {
  return {
    coach: { perDay: intEnv(process.env.AI_COACH_DAILY_LIMIT, 30), perMinute: 3 },
    prep: { perDay: intEnv(process.env.AI_PREP_DAILY_LIMIT, 15), perMinute: 2 },
  };
}

export type UsageDecision = { ok: true } | { ok: false; reason: "per_minute" | "per_day"; message: string };

/** Pure: counts INCLUDE the request being evaluated. */
export function evaluateUsage(countLastMinute: number, countLastDay: number, limit: UsageLimit): UsageDecision {
  if (countLastMinute > limit.perMinute) {
    return { ok: false, reason: "per_minute", message: "請求太頻繁，請稍候一分鐘再試" };
  }
  if (countLastDay > limit.perDay) {
    return { ok: false, reason: "per_day", message: `今日此功能已達 ${limit.perDay} 次上限，請明天再來` };
  }
  return { ok: true };
}

export type ReserveResult =
  | { ok: true; eventId: string }
  | { ok: false; status: 429 | 503; message: string };

/**
 * Reserve one unit of usage: insert first, then count (so concurrent
 * requests cannot all slip under the limit), and roll back on rejection.
 */
export async function reserveAiUsage(
  admin: SupabaseClient,
  userId: string,
  kind: AiUsageKind,
  meta: Record<string, unknown> = {}
): Promise<ReserveResult> {
  const limit = getUsageLimits()[kind];
  const { data: inserted, error: insErr } = await admin
    .from("ai_usage_events")
    .insert({ user_id: userId, kind, meta })
    .select("id")
    .single();
  if (insErr || !inserted) {
    const missing = insErr?.code === "42P01" || insErr?.code === "PGRST205";
    return {
      ok: false,
      status: 503,
      message: missing ? "此功能需要先套用 AI 教練資料庫 migration" : "暫時無法確認使用量，請稍後再試",
    };
  }

  const now = Date.now();
  const [minute, day] = await Promise.all([
    admin
      .from("ai_usage_events")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("kind", kind)
      .gte("created_at", new Date(now - 60_000).toISOString()),
    admin
      .from("ai_usage_events")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("kind", kind)
      .gte("created_at", new Date(now - 86_400_000).toISOString()),
  ]);
  if (minute.error || day.error) {
    await admin.from("ai_usage_events").delete().eq("id", inserted.id);
    return { ok: false, status: 503, message: "暫時無法確認使用量，請稍後再試" };
  }

  const decision = evaluateUsage(minute.count ?? 0, day.count ?? 0, limit);
  if (!decision.ok) {
    await admin.from("ai_usage_events").delete().eq("id", inserted.id);
    return { ok: false, status: 429, message: decision.message };
  }
  return { ok: true, eventId: inserted.id as string };
}

/** Release a reservation when the AI call never happened (e.g. provider not configured). */
export async function releaseAiUsage(admin: SupabaseClient, eventId: string): Promise<void> {
  await admin.from("ai_usage_events").delete().eq("id", eventId);
}

/** AI practice matches created by this user since `since`; null on DB error. */
export async function countAiMatchesSince(admin: SupabaseClient, userId: string, since: Date): Promise<number | null> {
  const { count, error } = await admin
    .from("matches")
    .select("id", { count: "exact", head: true })
    .eq("created_by", userId)
    .eq("has_ai", true)
    .gte("created_at", since.toISOString());
  if (error) return null;
  return count ?? 0;
}
