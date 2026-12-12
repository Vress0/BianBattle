// Match settlement (wins/losses + MMR). SERVER-ONLY.
//
// Preferred path: the database function public.settle_match_result
// (migration 20261210000100_match_settlement.sql) — atomic, exactly once,
// outcome derived from DB state. If the function does not exist yet, the
// legacy behaviour is kept for decisive surrender / timeout results only
// (wins/losses via guarded increments, no MMR), so nothing regresses before
// the migration is applied.

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export type SettlementStatus =
  | "settled"
  | "settled_no_stats"
  | "already_settled"
  | "awaiting_verdict"
  | "not_finished"
  | "not_found"
  | "legacy"
  | "error";

export interface SettlementResult {
  status: SettlementStatus;
  detail?: unknown;
}

function isMissingFunction(code: string | undefined): boolean {
  return code === "PGRST202" || code === "42883";
}

export async function settleMatch(
  admin: SupabaseClient,
  matchId: string,
  legacy?: { winnerUserId: string | null; loserUserId: string | null }
): Promise<SettlementResult> {
  const { data, error } = await admin.rpc("settle_match_result", { p_match_id: matchId });
  if (!error) {
    const status = ((data as { status?: string } | null)?.status ?? "error") as SettlementStatus;
    return { status, detail: data };
  }
  if (!isMissingFunction(error.code)) {
    console.error("[settlement] rpc failed", error.code);
    return { status: "error" };
  }
  if (!legacy) return { status: "legacy" };
  await legacyIncrement(admin, legacy.winnerUserId, "wins");
  await legacyIncrement(admin, legacy.loserUserId, "losses");
  return { status: "legacy" };
}

/**
 * Pre-migration fallback: compare-and-swap increment (retry on conflict),
 * so two concurrent requests cannot lose an update.
 */
async function legacyIncrement(admin: SupabaseClient, userId: string | null, column: "wins" | "losses") {
  if (!userId) return;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { data: row } = await admin.from("profiles").select(`id, ${column}`).eq("id", userId).maybeSingle();
    if (!row) return;
    const current = ((row as Record<string, unknown>)[column] as number | null) ?? 0;
    let q = admin.from("profiles").update({ [column]: current + 1 }).eq("id", userId);
    q = (row as Record<string, unknown>)[column] === null ? q.is(column, null) : q.eq(column, current);
    const { data: updated } = await q.select("id");
    if (updated && updated.length > 0) return;
  }
}
