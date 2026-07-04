import type { SupabaseClient } from "@supabase/supabase-js";

export const INVITE_TARGET_LIMIT = 5;
export const PRESENCE_ONLINE_WINDOW_MS = 30_000;

/**
 * MMR search radius widens with queue time (spec: ±300 → ±500 → ±800,
 * hard cap ±1000). Kept as a pure helper so the curve is easy to tune.
 */
export function inviteMmrRange(elapsedSeconds: number): number {
  if (elapsedSeconds < 15) return 300;
  if (elapsedSeconds < 30) return 500;
  return Math.min(800, 1000);
}

export interface QueuedTicket {
  id: string;
  user_id: string;
  mode: string;
  format: string;
  mmr: number;
  queued_at: string;
}

/**
 * Invites up to INVITE_TARGET_LIMIT nearby-MMR, currently-online, available
 * site players for a queued ticket. Skips: self, anyone already holding a
 * pending invite (DB partial unique enforces it anyway), anyone already
 * invited on this ticket, and anyone searching/in a match. Returns how many
 * new invites were created.
 */
export async function sendInvitesForTicket(
  admin: SupabaseClient,
  ticket: QueuedTicket
): Promise<number> {
  const now = Date.now();
  const elapsedSeconds = Math.max(0, (now - new Date(ticket.queued_at).getTime()) / 1000);
  const range = inviteMmrRange(elapsedSeconds);
  const onlineCutoff = new Date(now - PRESENCE_ONLINE_WINDOW_MS).toISOString();
  const nowIso = new Date(now).toISOString();

  // Current pending invites for this ticket count against the cap
  const { data: existingInvites } = await admin
    .from("matchmaking_invites")
    .select("invitee_user_id, status")
    .eq("ticket_id", ticket.id);
  const pendingCount = (existingInvites ?? []).filter((i) => i.status === "pending").length;
  const budget = INVITE_TARGET_LIMIT - pendingCount;
  if (budget <= 0) return 0;
  const alreadyInvited = new Set((existingInvites ?? []).map((i) => i.invitee_user_id as string));

  // Online + available players. `lobby_presence.mode` is a single preference,
  // so do not filter by it here; otherwise a user browsing the site with a
  // debate preference could never receive a banter invite.
  const { data: presences } = await admin
    .from("lobby_presence")
    .select("user_id, last_seen_at")
    .eq("status", "available")
    .gt("last_seen_at", onlineCutoff)
    .neq("user_id", ticket.user_id)
    .limit(50);

  const candidateIds = (presences ?? [])
    .map((p) => p.user_id as string)
    .filter((id) => !alreadyInvited.has(id));
  if (candidateIds.length === 0) return 0;

  // Exclude anyone who already has a pending invite (from any ticket)
  const { data: busyInvitees } = await admin
    .from("matchmaking_invites")
    .select("invitee_user_id")
    .in("invitee_user_id", candidateIds)
    .eq("status", "pending");
  const busy = new Set((busyInvitees ?? []).map((i) => i.invitee_user_id as string));

  const freeIds = candidateIds.filter((id) => !busy.has(id));
  if (freeIds.length === 0) return 0;

  // MMR filter + closest-first ordering
  const mmrColumn = ticket.mode === "debate" ? "debate_mmr" : "banter_mmr";
  const { data: profiles } = await admin
    .from("profiles")
    .select(`id, ${mmrColumn}`)
    .in("id", freeIds);

  const lastSeen: Record<string, number> = {};
  for (const p of presences ?? []) {
    lastSeen[p.user_id as string] = new Date(p.last_seen_at as string).getTime();
  }

  const targets = (profiles ?? [])
    .map((p) => {
      const row = p as unknown as Record<string, unknown>;
      return {
        userId: row.id as string,
        mmr: (row[mmrColumn] as number | null) ?? 1000,
      };
    })
    .filter((t) => Math.abs(t.mmr - ticket.mmr) <= range)
    .sort((a, b) => {
      const diff = Math.abs(a.mmr - ticket.mmr) - Math.abs(b.mmr - ticket.mmr);
      if (diff !== 0) return diff;
      return (lastSeen[b.userId] ?? 0) - (lastSeen[a.userId] ?? 0);
    })
    .slice(0, budget);

  let created = 0;
  for (const target of targets) {
    // Row-by-row insert: a unique-index conflict (someone else invited them
    // this instant) skips that target without failing the batch.
    const { error } = await admin.from("matchmaking_invites").insert({
      ticket_id: ticket.id,
      inviter_user_id: ticket.user_id,
      invitee_user_id: target.userId,
      mode: ticket.mode,
      format: ticket.format,
      inviter_mmr: ticket.mmr,
      invitee_mmr: target.mmr,
      expires_at: new Date(now + 30_000).toISOString(),
      created_at: nowIso,
    });
    if (!error) created++;
  }
  return created;
}
