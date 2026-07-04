import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { advanceDebatePhaseIfExpired } from "@/lib/debate-engine";
import { isApiMessageType } from "@/lib/message-types";

export const dynamic = "force-dynamic";

const MAX_CONTENT_LENGTH = 2000;

// POST /api/matches/[id]/messages  { content }
// Server-side turn enforcement: in debate mode only the current_turn_side may
// post, and only before phase_deadline_at. Client `disabled` states are UX
// sugar — this route is the actual gate.
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: matchId } = await params;

  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);
  if (!user) {
    return NextResponse.json({ error: "請先登入" }, { status: 401 });
  }

  let content: string;
  let messageType: string | null = null;
  try {
    const body = (await request.json()) as { content?: unknown; messageType?: unknown };
    content = typeof body.content === "string" ? body.content.trim() : "";
    if (body.messageType !== undefined && body.messageType !== null) {
      if (!isApiMessageType(body.messageType)) {
        return NextResponse.json({ error: "出招類型不正確" }, { status: 400 });
      }
      messageType = body.messageType;
    }
  } catch {
    return NextResponse.json({ error: "請輸入訊息內容" }, { status: 400 });
  }
  if (!content) {
    return NextResponse.json({ error: "請輸入訊息內容" }, { status: 400 });
  }
  if (content.length > MAX_CONTENT_LENGTH) {
    return NextResponse.json({ error: `訊息長度不可超過 ${MAX_CONTENT_LENGTH} 字` }, { status: 400 });
  }

  const admin = createAdminClient();

  const [{ data: match }, { data: player }] = await Promise.all([
    admin
      .from("matches")
      .select("id, status, mode, current_phase, current_turn_side, phase_index, phase_deadline_at, ended_at")
      .eq("id", matchId)
      .single(),
    admin
      .from("match_players")
      .select("id, side")
      .eq("match_id", matchId)
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);

  if (!match) {
    return NextResponse.json({ error: "找不到這場對戰" }, { status: 404 });
  }
  if (!player) {
    return NextResponse.json({ error: "你不是這場對戰的玩家，無法發言" }, { status: 403 });
  }
  if (match.status !== "active" || match.ended_at) {
    return NextResponse.json({ error: "比賽尚未開始或已結束" }, { status: 409 });
  }

  let messagePhase: string | null = null;
  let messageRound = 1;

  // Debate turn enforcement — matches activated before the phase migration
  // have current_phase=null and stay free-form (legacy carve-out).
  if (match.mode === "debate" && match.current_phase !== null) {
    // Expired phase: advance server-side, then reject — the message must not
    // land in a phase that is already over.
    if (match.phase_deadline_at && new Date(match.phase_deadline_at) <= new Date()) {
      await advanceDebatePhaseIfExpired(admin, matchId);
      return NextResponse.json({ error: "本回合時間已到" }, { status: 409 });
    }
    if (match.current_turn_side !== player.side) {
      return NextResponse.json({ error: "目前不是你的發言回合" }, { status: 403 });
    }
    messagePhase = (match.current_phase as string | null) ?? null;
    messageRound = ((match.phase_index as number) ?? 0) + 1;
  }
  // banter: free-for-all — any active participant may post at any time.

  const nowIso = new Date().toISOString();

  const { error: insertError } = await admin.from("match_messages").insert({
    match_id: matchId,
    user_id: user.id,
    side: player.side,
    content,
    round: messageRound,
    phase: messagePhase,
    message_type: messageType,
  });

  if (insertError) {
    return NextResponse.json({ error: "發送失敗，請稍後再試" }, { status: 500 });
  }

  // Best-effort: sending a message means you're no longer "typing".
  await admin.from("match_typing_status").upsert(
    {
      match_id: matchId,
      user_id: user.id,
      side: player.side,
      is_typing: false,
      last_typed_at: nowIso,
    },
    { onConflict: "match_id,user_id" }
  );

  return NextResponse.json({ ok: true });
}
