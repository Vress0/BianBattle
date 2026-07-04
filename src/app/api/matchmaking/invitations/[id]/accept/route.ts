import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { applyRandomTopicToAutoMatch, type DebateTopicMode } from "@/lib/debate-topics";

export const dynamic = "force-dynamic";

// POST /api/matchmaking/invitations/[id]/accept
// All the heavy lifting is inside the accept_matchmaking_invite RPC: ticket
// lock → invite re-check → match + players → ticket matched → sibling invites
// cancelled → invitee's own queue retired → presence in_match. Returns the
// match id, or NULL when the invite is no longer acceptable.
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
  const { data: invite } = await admin
    .from("matchmaking_invites")
    .select("mode")
    .eq("id", inviteId)
    .eq("invitee_user_id", user.id)
    .maybeSingle();

  const { data: matchId, error } = await admin.rpc("accept_matchmaking_invite", {
    p_invite_id: inviteId,
    p_user_id: user.id,
  });

  if (error) {
    return NextResponse.json({ error: "接受邀請失敗，請稍後再試" }, { status: 500 });
  }
  if (!matchId) {
    return NextResponse.json({ error: "邀請已失效或已被處理" }, { status: 409 });
  }

  const mode: DebateTopicMode = invite?.mode === "banter" ? "banter" : "debate";
  await applyRandomTopicToAutoMatch(admin, matchId as string, mode);

  return NextResponse.json({ ok: true, matchId });
}
