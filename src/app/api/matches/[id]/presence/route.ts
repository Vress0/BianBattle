import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";

export const dynamic = "force-dynamic";

// POST /api/matches/[id]/presence
// Match-room heartbeat. Uses existing lobby_presence.current_match_id so no
// extra table is needed; spectators are derived by excluding match_players.
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: matchId } = await params;

  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);
  if (!user) {
    return NextResponse.json({ error: "請先登入" }, { status: 401 });
  }

  const admin = createAdminClient();
  const { data: match } = await admin
    .from("matches")
    .select("id, mode")
    .eq("id", matchId)
    .single();

  if (!match) {
    return NextResponse.json({ error: "找不到這場對戰" }, { status: 404 });
  }

  const nowIso = new Date().toISOString();
  const { error } = await admin.from("lobby_presence").upsert(
    {
      user_id: user.id,
      mode: match.mode,
      status: "in_match",
      current_match_id: matchId,
      last_seen_at: nowIso,
      updated_at: nowIso,
    },
    { onConflict: "user_id" }
  );

  if (error) {
    return NextResponse.json({ error: "更新觀戰狀態失敗" }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
