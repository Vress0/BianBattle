import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { advanceDebatePhaseIfExpired } from "@/lib/debate-engine";
import { isApiMessageType } from "@/lib/message-types";
import { assertUserCanInteract } from "@/lib/moderation";
import { canSpeakInPhase, resolveMatchPhases, turnSideAfterMessage } from "@/lib/debate-formats";
import { insertMatchMessage, isMessageId } from "@/lib/message-replies";
import { closeIdleAiBanter } from "@/lib/ai/banter/banter-idle";

export const dynamic = "force-dynamic";

const MAX_CONTENT_LENGTH = 2000;

// POST /api/matches/[id]/messages  { content, messageType?, replyToId? }
// Server-side turn enforcement: in debate mode only the current_turn_side may
// post, only in a speaking phase, and only before phase_deadline_at. In
// cross-examination the floor passes to the other side after each message.
// Client `disabled` states are UX sugar — this route is the actual gate.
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

  // Service-role inserts bypass the RLS "mm_block_suspended" policy, so the
  // moderation check must happen here.
  const modCheck = await assertUserCanInteract(user.id);
  if (!modCheck.ok) return NextResponse.json({ error: modCheck.error }, { status: 403 });

  let content: string;
  let messageType: string | null = null;
  let replyToId: string | null = null;
  try {
    const body = (await request.json()) as { content?: unknown; messageType?: unknown; replyToId?: unknown };
    content = typeof body.content === "string" ? body.content.trim() : "";
    if (body.replyToId !== undefined && body.replyToId !== null) {
      if (!isMessageId(body.replyToId)) {
        return NextResponse.json({ error: "要回覆的訊息不正確" }, { status: 400 });
      }
      replyToId = body.replyToId;
    }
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
      .select("*") // phase_config when migrated; absent → classic flow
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
  // 人機嘴砲 idle for 30 min is over: close it rather than reopen it.
  if (match.mode === "banter" && match.has_ai === true && (await closeIdleAiBanter(admin, matchId))) {
    return NextResponse.json({ error: "這場人機嘴砲閒置超過 30 分鐘，已自動結束。請重新開一場。" }, { status: 409 });
  }

  let messagePhase: string | null = null;
  let messageRound = 1;
  let alternatingPhase: ReturnType<typeof resolveMatchPhases>[number] | null = null;

  // Debate turn enforcement — matches activated before the phase migration
  // have current_phase=null and stay free-form (legacy carve-out).
  if (match.mode === "debate" && match.current_phase !== null) {
    // Expired phase: advance server-side, then reject — the message must not
    // land in a phase that is already over.
    if (match.phase_deadline_at && new Date(match.phase_deadline_at) <= new Date()) {
      await advanceDebatePhaseIfExpired(admin, matchId);
      return NextResponse.json({ error: "本回合時間已到" }, { status: 409 });
    }
    const phase = resolveMatchPhases(match.phase_config)[(match.phase_index as number) ?? 0];
    if (phase?.kind === "prep") {
      return NextResponse.json({ error: "準備階段不開放發言" }, { status: 403 });
    }
    if (!phase || !canSpeakInPhase(phase, match.current_turn_side as string | null, player.side as "pro" | "con")) {
      return NextResponse.json({ error: "目前不是你的發言回合" }, { status: 403 });
    }
    messagePhase = (match.current_phase as string | null) ?? null;
    messageRound = ((match.phase_index as number) ?? 0) + 1;
    alternatingPhase = phase.alternating ? phase : null;
  }
  // banter: free-for-all — any active participant may post at any time.

  // 回覆 is a banter feature (both sides fire at once); the quoted line must
  // belong to this match.
  if (replyToId) {
    if (match.mode !== "banter") {
      return NextResponse.json({ error: "只有嘴砲模式可以回覆指定訊息" }, { status: 400 });
    }
    const { data: target } = await admin
      .from("match_messages")
      .select("id")
      .eq("id", replyToId)
      .eq("match_id", matchId)
      .maybeSingle();
    if (!target) {
      return NextResponse.json({ error: "要回覆的訊息不存在" }, { status: 400 });
    }
  }

  const nowIso = new Date().toISOString();

  // Cross-examination: claim the floor BEFORE inserting. The conditional
  // update (still this phase, still my floor, deadline not passed) succeeds
  // for exactly one request, so two concurrent sends — or a send racing the
  // phase clock — cannot both land. Losers get 409 and nothing is written.
  let floorClaimed = false;
  if (alternatingPhase) {
    let claim = admin
      .from("matches")
      .update({
        current_turn_side: turnSideAfterMessage(alternatingPhase, player.side as "pro" | "con"),
        updated_at: nowIso,
      })
      .eq("id", matchId)
      .eq("status", "active")
      .eq("phase_index", match.phase_index as number)
      .eq("current_turn_side", player.side);
    if (match.phase_deadline_at) claim = claim.gt("phase_deadline_at", nowIso);
    const { data: flipped, error: flipErr } = await claim.select("id");
    if (flipErr) {
      return NextResponse.json({ error: "發送失敗，請稍後再試" }, { status: 500 });
    }
    if (!flipped || flipped.length === 0) {
      return NextResponse.json({ error: "發言權已轉移或本回合已結束" }, { status: 409 });
    }
    floorClaimed = true;
  }

  const { error: insertError } = await insertMatchMessage(
    admin,
    {
      match_id: matchId,
      user_id: user.id,
      side: player.side,
      content,
      round: messageRound,
      phase: messagePhase,
      message_type: messageType,
    },
    replyToId
  );

  if (insertError) {
    if (floorClaimed) {
      // Give the floor back — only if nothing else changed meanwhile.
      await admin
        .from("matches")
        .update({ current_turn_side: player.side, updated_at: new Date().toISOString() })
        .eq("id", matchId)
        .eq("status", "active")
        .eq("phase_index", match.phase_index as number)
        .eq("current_turn_side", turnSideAfterMessage(alternatingPhase!, player.side as "pro" | "con"));
    }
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
