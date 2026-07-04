import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";

export const dynamic = "force-dynamic";

// POST /api/matchmaking/cancel  { mode: "debate" | "banter" }
// Cancels the caller's own queued ticket (matched tickets are untouchable),
// retires its outgoing pending invites, and flips presence back to available.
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

  const { data: cancelled } = await admin
    .from("matchmaking_tickets")
    .update({ status: "cancelled", cancelled_at: nowIso, updated_at: nowIso })
    .eq("user_id", user.id)
    .eq("mode", mode)
    .eq("status", "queued")
    .select("id");

  if (cancelled && cancelled.length > 0) {
    await admin
      .from("matchmaking_invites")
      .update({ status: "cancelled", responded_at: nowIso })
      .in("ticket_id", cancelled.map((t) => t.id))
      .eq("status", "pending");
  }

  // Back to invitable
  await admin.from("lobby_presence").upsert(
    {
      user_id: user.id,
      mode,
      status: "available",
      current_match_id: null,
      last_seen_at: nowIso,
      updated_at: nowIso,
    },
    { onConflict: "user_id" }
  );

  return NextResponse.json({ ok: true });
}
