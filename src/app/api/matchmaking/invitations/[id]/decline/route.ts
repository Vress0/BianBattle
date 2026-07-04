import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";

export const dynamic = "force-dynamic";

// POST /api/matchmaking/invitations/[id]/decline
// Only the invitee can decline, and only while pending. The inviter's ticket
// is untouched — their status poll keeps inviting other players.
export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: inviteId } = await params;

  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);
  if (!user) {
    return NextResponse.json({ error: "請先登入" }, { status: 401 });
  }

  const admin = createAdminClient();
  const nowIso = new Date().toISOString();

  await admin
    .from("matchmaking_invites")
    .update({ status: "declined", responded_at: nowIso })
    .eq("id", inviteId)
    .eq("invitee_user_id", user.id)
    .eq("status", "pending");

  return NextResponse.json({ ok: true });
}
