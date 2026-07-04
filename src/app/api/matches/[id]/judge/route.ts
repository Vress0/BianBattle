import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { getAdminMember } from "@/lib/admin";
import { buildJudgeInput } from "@/lib/ai/judge-prompt";
import { resolveJudgeProvider, runJudge } from "@/lib/ai/judge";
import { validateJudgeResult } from "@/lib/ai/judge-schema";

export const dynamic = "force-dynamic";

const JUDGING_STALE_MS = 2 * 60 * 1000;

function publicJudgeErrorMessage(err: unknown): string {
  if (err instanceof Error && err.name === "GeminiJudgeError") {
    return err.message.replace(/gemini/gi, "天機判官").replace(/google/gi, "天機判官").slice(0, 160);
  }
  return "天機推演失敗，請稍後重試";
}

// POST /api/matches/[id]/judge — 請天機裁決 (post-match, debate_finished only)
export async function POST(
  _request: NextRequest,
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
    .select("id, title, topic, mode, format, status, ended_reason, winner_side, started_at, ended_at")
    .eq("id", matchId)
    .single();
  if (!match) {
    return NextResponse.json({ error: "找不到這場對戰" }, { status: 404 });
  }

  // Player or admin only
  const [{ data: players }, adminMember] = await Promise.all([
    admin.from("match_players").select("user_id, side").eq("match_id", matchId),
    getAdminMember(user.id),
  ]);
  const isPlayer = (players ?? []).some((p) => p.user_id === user.id);
  if (!isPlayer && !adminMember) {
    return NextResponse.json({ error: "只有對戰玩家或管理員可以請天機裁決" }, { status: 403 });
  }

  if (match.status !== "finished" && match.status !== "cancelled") {
    return NextResponse.json({ error: "戰局尚未收卷，不能裁決" }, { status: 400 });
  }

  const nowIso = new Date().toISOString();

  // Existing judgement short-circuits
  const { data: existing } = await admin
    .from("match_judgements")
    .select("*")
    .eq("match_id", matchId)
    .eq("judge_type", "ai")
    .maybeSingle();

  if (existing) {
    if (existing.status === "completed" || existing.status === "skipped") {
      return NextResponse.json({ ok: true, judgement: existing });
    }
    if (
      existing.status === "judging" &&
      Date.now() - new Date(existing.updated_at as string).getTime() < JUDGING_STALE_MS
    ) {
      return NextResponse.json({ ok: true, judgement: existing });
    }
    // failed or stale judging → retry below
  }

  const upsertJudgement = async (fields: Record<string, unknown>) => {
    const { data } = await admin
      .from("match_judgements")
      .upsert(
        { match_id: matchId, judge_type: "ai", updated_at: nowIso, ...fields },
        { onConflict: "match_id,judge_type" }
      )
      .select("*")
      .single();
    return data;
  };

  // Skip cases — recorded once, returned forever
  const reason = match.ended_reason as string | null;
  const skipWith = async (message: string) => {
    const row = await upsertJudgement({
      status: "skipped",
      provider: "mock",
      summary: message,
      error_message: null,
    });
    return NextResponse.json({ ok: true, judgement: row });
  };

  if (match.status === "cancelled" || reason === "grace_leave" || reason === "grace_surrender" || reason === "cancelled") {
    return skipWith("本場未列入裁決。");
  }
  if (reason === "surrender" || reason === "timeout" || reason === "timeout_forfeit") {
    return skipWith("本場已由戰局判令決定，不進行天機裁決。");
  }
  if (match.mode === "banter") {
    return skipWith("修嘴裁決尚未開放。");
  }
  if (reason !== "debate_finished") {
    return skipWith("本場結束方式不在天機裁決範圍。");
  }

  // Mark judging
  await upsertJudgement({ status: "judging", error_message: null });
  const resolvedForFailure = resolveJudgeProvider();

  try {
    // Transcript + nicknames (nicknames only — never emails/auth rows)
    const proId = (players ?? []).find((p) => p.side === "pro")?.user_id ?? null;
    const conId = (players ?? []).find((p) => p.side === "con")?.user_id ?? null;
    const ids = [proId, conId].filter(Boolean) as string[];
    const { data: profiles } = ids.length
      ? await admin.from("profiles").select("id, nickname").in("id", ids)
      : { data: [] as { id: string; nickname: string | null }[] };
    const nick = (id: string | null, fallback: string) =>
      (id && (profiles ?? []).find((p) => p.id === id)?.nickname) || fallback;

    const { data: rows } = await admin
      .from("match_messages")
      .select("side, content, phase, message_type, created_at")
      .eq("match_id", matchId)
      .order("created_at", { ascending: true })
      .limit(100);

    const input = buildJudgeInput(
      {
        id: match.id,
        title: match.title,
        topic: match.topic ?? null,
        mode: match.mode,
        format: match.format,
        status: match.status,
        ended_reason: reason,
        started_at: match.started_at ?? null,
        ended_at: match.ended_at ?? null,
      },
      nick(proId, "正方"),
      nick(conId, "反方"),
      rows ?? []
    );

    const { provider, model, result: rawResult } = await runJudge(input);
    const validated = validateJudgeResult(rawResult);
    if (!validated.ok) {
      const row = await upsertJudgement({
        status: "failed",
        provider,
        model_name: model,
        error_message: `裁決格式驗證失敗：${validated.error}`,
      });
      return NextResponse.json({ ok: true, judgement: row });
    }
    const r = validated.result;

    const row = await upsertJudgement({
      status: "completed",
      provider,
      model_name: model,
      winner_side: r.winner_side,
      pro_score: r.pro_score,
      con_score: r.con_score,
      summary: r.summary,
      pro_feedback: r.pro_feedback,
      con_feedback: r.con_feedback,
      key_reasoning: r.key_reasoning,
      best_arguments: r.best_arguments,
      weaknesses: r.weaknesses,
      action_analysis: r.action_analysis,
      raw_result: rawResult,
      error_message: null,
      judged_at: nowIso,
    });

    // Write the verdict winner back onto the match (draw stays null; no
    // wins/losses, no MMR — that's a later feature).
    if (!match.winner_side && (r.winner_side === "pro" || r.winner_side === "con")) {
      await admin
        .from("matches")
        .update({ winner_side: r.winner_side, updated_at: nowIso })
        .eq("id", matchId)
        .is("winner_side", null);
    }

    return NextResponse.json({ ok: true, judgement: row });
  } catch (err) {
    const row = await upsertJudgement({
      status: "failed",
      provider: resolvedForFailure.provider,
      model_name: resolvedForFailure.model,
      error_message: publicJudgeErrorMessage(err),
    });
    return NextResponse.json({ ok: true, judgement: row });
  }
}
