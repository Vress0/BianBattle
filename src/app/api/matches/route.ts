import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { assertUserCanInteract } from "@/lib/moderation";
import { parseCreateMatchRequest } from "@/lib/match-create";
import { resolveOpponentProvider } from "@/lib/ai/judge-provider";
import { opponentPublicMessage } from "@/lib/ai/judge-errors";
import { AI_OPPONENT_NAME } from "@/lib/ai-seat";
import { countAiMatchesSince } from "@/lib/ai/usage-limits";

export const dynamic = "force-dynamic";

/** Cost / abuse limits for AI practice matches (per user). */
const AI_DAILY_MATCH_LIMIT = positiveIntEnv(process.env.AI_DAILY_MATCH_LIMIT, 20);

function positiveIntEnv(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

function isMissingColumn(code: string | undefined) {
  return code === "PGRST204" || code === "42703";
}

// POST /api/matches — create a room (human) or start a practice match vs AI
// (debate: phased format; banter: 人機嘴砲 with a round limit).
// Server-side so phase_config / has_ai / is_rated cannot be forged.
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);
  if (!user) return NextResponse.json({ error: "請先登入" }, { status: 401 });

  const modCheck = await assertUserCanInteract(user.id);
  if (!modCheck.ok) return NextResponse.json({ error: modCheck.error }, { status: 403 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "請求格式不正確" }, { status: 400 });
  }
  const parsed = parseCreateMatchRequest(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const req = parsed.value;

  const admin = createAdminClient();

  // ── Human room: same behaviour as before, plus the chosen format ──
  if (req.opponent === "human") {
    // Double-click / repeated submit guard: an open room this user created
    // (still waiting for players) is returned instead of creating another.
    const { data: openRoom } = await admin
      .from("matches")
      .select("id")
      .eq("created_by", user.id)
      .eq("mode", req.mode)
      .eq("status", "waiting")
      .gte("created_at", new Date(Date.now() - 10 * 60 * 1000).toISOString())
      .order("created_at", { ascending: false })
      .limit(1);
    if (openRoom && openRoom.length > 0) {
      return NextResponse.json({ ok: true, id: openRoom[0].id, resumed: true });
    }

    const base = {
      title: req.title,
      topic: req.topic,
      pro_position: req.pro_position,
      con_position: req.con_position,
      mode: req.mode,
      format: "1v1",
      created_by: user.id,
      // Custom rooms are casual: the ladder (MMR) is only for matchmaking
      // queue matches, so friends cannot farm rating in private rooms.
      // Wins/losses are still recorded for decisive human results.
      is_rated: false,
    };
    let { data, error } = await admin
      .from("matches")
      .insert({ ...base, phase_config: req.phase_config })
      .select("id")
      .single();
    if (error && isMissingColumn(error.code)) {
      // phase_config migration not applied yet → classic flow, as before.
      ({ data, error } = await admin.from("matches").insert(base).select("id").single());
    }
    if (error || !data) return NextResponse.json({ error: "建立失敗，請稍後再試" }, { status: 500 });
    return NextResponse.json({ ok: true, id: data.id });
  }

  // ── Practice vs AI ──
  const provider = resolveOpponentProvider();
  if (!provider.ok) {
    return NextResponse.json({ error: `AI 對手目前無法使用：${opponentPublicMessage(provider.error.code)}` }, { status: 503 });
  }

  // One live AI match at a time — send the user back to it. AI matches are
  // always created by their human player, so created_by is the exact filter
  // (no client-supplied ids, no truncated seat lists).
  const { data: live, error: liveErr } = await admin
    .from("matches")
    .select("id")
    .eq("created_by", user.id)
    .eq("has_ai", true)
    .in("status", ["waiting", "active"])
    .order("created_at", { ascending: false })
    .limit(1);
  if (liveErr) {
    const hint = isMissingColumn(liveErr.code) ? "（資料庫尚未套用 AI 對戰 migration）" : "";
    return NextResponse.json({ error: `無法確認 AI 練習狀態${hint}` }, { status: 503 });
  }
  if (live && live.length > 0) {
    return NextResponse.json({ ok: true, id: live[0].id, resumed: true });
  }

  const usage = await countAiMatchesSince(admin, user.id, new Date(Date.now() - 24 * 60 * 60 * 1000));
  if (usage === null) {
    return NextResponse.json({ error: "無法確認今日 AI 練習次數，請稍後再試" }, { status: 503 });
  }
  if (usage >= AI_DAILY_MATCH_LIMIT) {
    return NextResponse.json({ error: `今日 AI 練習已達 ${AI_DAILY_MATCH_LIMIT} 場上限，請明天再來` }, { status: 429 });
  }

  const humanSide = req.side === "random" ? (Math.random() < 0.5 ? "pro" : "con") : req.side;
  const aiSide = humanSide === "pro" ? "con" : "pro";

  const { data: match, error: matchErr } = await admin
    .from("matches")
    .insert({
      title: req.title,
      topic: req.topic,
      pro_position: req.pro_position,
      con_position: req.con_position,
      mode: req.mode,
      format: "1v1",
      created_by: user.id,
      is_rated: false,
      has_ai: true,
      // Banter has no phases (null); debate gets the chosen format.
      phase_config: req.phase_config,
    })
    .select("id")
    .single();
  if (matchErr || !match) {
    const hint = isMissingColumn(matchErr?.code) ? "（資料庫尚未套用 AI 對戰 migration）" : "";
    return NextResponse.json({ error: `建立 AI 對戰失敗${hint}` }, { status: 500 });
  }

  // Both seats in one statement → the activation trigger starts phase 1.
  const { error: seatErr } = await admin.from("match_players").insert([
    { match_id: match.id, user_id: user.id, side: humanSide, participant_type: "human" },
    {
      match_id: match.id,
      user_id: null,
      side: aiSide,
      participant_type: "ai",
      ai_profile: {
        name: AI_OPPONENT_NAME,
        provider: provider.provider,
        model: provider.model,
        difficulty: req.difficulty,
        ...(req.mode === "banter" ? { banter_rounds: req.banter_rounds } : {}),
      },
    },
  ]);
  if (seatErr) {
    await admin.from("matches").delete().eq("id", match.id);
    return NextResponse.json({ error: "建立 AI 對戰席位失敗，請稍後再試" }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    id: match.id,
    side: humanSide,
    difficulty: req.difficulty,
    ...(req.mode === "banter" ? { rounds: req.banter_rounds } : {}),
  });
}
