import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { sendInvitesForTicket } from "@/lib/matchmaking-invites";
import { applyRandomTopicToAutoMatch } from "@/lib/debate-topics";

export const dynamic = "force-dynamic";

// A matched ticket is only actionable shortly after pairing, and only ONCE:
// the first status call that reports it also stamps consumed_at, so returning
// to the lobby later can never bounce the user back into an old match.
const MATCHED_FRESH_MS = 2 * 60 * 1000;

// GET /api/matchmaking/status?mode=debate|banter
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);
  if (!user) {
    return NextResponse.json({ error: "請先登入" }, { status: 401 });
  }

  const mode = request.nextUrl.searchParams.get("mode") ?? "";
  if (mode !== "debate" && mode !== "banter") {
    return NextResponse.json({ error: "模式不正確" }, { status: 400 });
  }

  const admin = createAdminClient();
  const now = new Date();
  const nowIso = now.toISOString();

  // Lazy cleanup: my expired queued tickets, and any expired pending invites
  await Promise.all([
    admin
      .from("matchmaking_tickets")
      .update({ status: "expired", updated_at: nowIso })
      .eq("user_id", user.id)
      .eq("status", "queued")
      .lte("expires_at", nowIso),
    admin
      .from("matchmaking_invites")
      .update({ status: "expired", responded_at: nowIso })
      .eq("status", "pending")
      .lte("expires_at", nowIso),
  ]);

  // 1) Fresh, unconsumed matched ticket → hand out the matchId exactly once
  const freshCutoff = new Date(now.getTime() - MATCHED_FRESH_MS).toISOString();
  const { data: matchedTicket } = await admin
    .from("matchmaking_tickets")
    .select("id, matched_match_id, matched_at")
    .eq("user_id", user.id)
    .eq("mode", mode)
    .eq("status", "matched")
    .is("consumed_at", null)
    .not("matched_match_id", "is", null)
    .gt("matched_at", freshCutoff)
    .order("matched_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (matchedTicket) {
    await admin
      .from("matchmaking_tickets")
      .update({ consumed_at: nowIso, updated_at: nowIso })
      .eq("id", matchedTicket.id)
      .is("consumed_at", null);
    await applyRandomTopicToAutoMatch(admin, matchedTicket.matched_match_id as string, mode);
    return NextResponse.json({ ok: true, status: "matched", matchId: matchedTicket.matched_match_id });
  }

  // 2) Live queued ticket → top up invites, report progress
  const { data: ticket } = await admin
    .from("matchmaking_tickets")
    .select("id, user_id, mode, format, mmr, queued_at, expires_at")
    .eq("user_id", user.id)
    .eq("mode", mode)
    .eq("status", "queued")
    .gt("expires_at", nowIso)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!ticket) {
    return NextResponse.json({ ok: true, status: "idle" });
  }

  const invitedNow = await sendInvitesForTicket(admin, ticket);

  const { count: pendingInvites } = await admin
    .from("matchmaking_invites")
    .select("id", { count: "exact", head: true })
    .eq("ticket_id", ticket.id)
    .eq("status", "pending");

  const { count: invitedTotal } = await admin
    .from("matchmaking_invites")
    .select("id", { count: "exact", head: true })
    .eq("ticket_id", ticket.id);

  return NextResponse.json({
    ok: true,
    status: (pendingInvites ?? 0) > 0 ? "inviting" : "queued",
    queuedAt: ticket.queued_at,
    pendingInvites: pendingInvites ?? 0,
    invitedCount: invitedTotal ?? invitedNow,
  });
}
