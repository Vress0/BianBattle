import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { sendInvitesForTicket } from "@/lib/matchmaking-invites";

export const dynamic = "force-dynamic";

// POST /api/matchmaking/join  { mode: "debate" | "banter" }
// Invite-based matchmaking: queues the caller, marks them "searching", then
// auto-invites nearby-MMR available lobby players. The match itself is only
// created when an invitee accepts (accept RPC) — never here.
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);
  if (!user) {
    return NextResponse.json({ error: "請先登入" }, { status: 401 });
  }

  let mode: string;
  try {
    const body = (await request.json()) as { mode?: unknown };
    mode = typeof body.mode === "string" ? body.mode : "";
  } catch {
    mode = "";
  }
  if (mode !== "debate" && mode !== "banter") {
    return NextResponse.json({ error: "模式不正確" }, { status: 400 });
  }

  const admin = createAdminClient();
  const nowIso = new Date().toISOString();

  // Snapshot the caller's MMR for range matching
  const { data: profile } = await admin
    .from("profiles")
    .select("debate_mmr, banter_mmr")
    .eq("id", user.id)
    .maybeSingle();
  const mmr =
    (mode === "debate"
      ? (profile?.debate_mmr as number | null)
      : (profile?.banter_mmr as number | null)) ?? 1000;

  // Replace any previous live queue entry (one queue per user), and retire
  // any pending invites those old tickets had sent.
  const { data: oldTickets } = await admin
    .from("matchmaking_tickets")
    .update({ status: "cancelled", cancelled_at: nowIso, updated_at: nowIso })
    .eq("user_id", user.id)
    .eq("status", "queued")
    .select("id");
  if (oldTickets && oldTickets.length > 0) {
    await admin
      .from("matchmaking_invites")
      .update({ status: "cancelled", responded_at: nowIso })
      .in("ticket_id", oldTickets.map((t) => t.id))
      .eq("status", "pending");
  }

  const { data: ticket, error: insertError } = await admin
    .from("matchmaking_tickets")
    .insert({ user_id: user.id, mode, format: "1v1", mmr })
    .select("id, user_id, mode, format, mmr, queued_at")
    .single();

  if (insertError || !ticket) {
    return NextResponse.json({ error: "加入匹配失敗，請稍後再試" }, { status: 500 });
  }

  // We're actively searching now — not invitable by others
  await admin.from("lobby_presence").upsert(
    {
      user_id: user.id,
      mode,
      status: "searching",
      current_match_id: null,
      last_seen_at: nowIso,
      updated_at: nowIso,
    },
    { onConflict: "user_id" }
  );

  const invitedCount = await sendInvitesForTicket(admin, ticket);

  return NextResponse.json({
    ok: true,
    status: invitedCount > 0 ? "inviting" : "queued",
    ticketId: ticket.id,
    queuedAt: ticket.queued_at,
    invitedCount,
  });
}
