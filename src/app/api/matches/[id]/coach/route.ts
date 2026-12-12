import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { assertUserCanInteract } from "@/lib/moderation";
import { resolveCoachProvider } from "@/lib/ai/judge-provider";
import { AttemptsExhaustedError } from "@/lib/ai/retry";
import { toJudgeError } from "@/lib/ai/judge-errors";
import { loadCoachContext, runCoach } from "@/lib/ai/coach/coach-runner";
import { COACH_PROMPT_VERSION, MAX_COACH_QUESTION } from "@/lib/ai/coach/coach";
import { coachErrorMessage } from "@/lib/ai/coach/coach-errors";
import { releaseAiUsage, reserveAiUsage } from "@/lib/ai/usage-limits";

export const dynamic = "force-dynamic";
// 2 attempts × 40 s + backoff.
export const maxDuration = 90;

function isMissingTable(code: string | undefined) {
  return code === "42P01" || code === "PGRST205";
}

// GET /api/matches/[id]/coach — this user's coach Q&A for the match.
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: matchId } = await params;
  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);
  if (!user) return NextResponse.json({ error: "請先登入" }, { status: 401 });

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("match_coach_messages")
    .select("id, question, response, provider, model, created_at")
    .eq("match_id", matchId)
    .eq("user_id", user.id)
    .order("created_at", { ascending: true })
    .limit(50);
  if (error) {
    if (isMissingTable(error.code)) {
      return NextResponse.json({ ok: true, items: [], available: false, error: "天機教練尚未啟用（資料庫 migration 未套用）" });
    }
    return NextResponse.json({ error: "讀取教練紀錄失敗，請稍後再試" }, { status: 503 });
  }
  const provider = resolveCoachProvider();
  return NextResponse.json({
    ok: true,
    available: provider.ok,
    unavailableReason: provider.ok ? null : coachErrorMessage(provider.error.code),
    items: data ?? [],
  });
}

// POST /api/matches/[id]/coach  { question }
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: matchId } = await params;
  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);
  if (!user) return NextResponse.json({ error: "請先登入" }, { status: 401 });

  const modCheck = await assertUserCanInteract(user.id);
  if (!modCheck.ok) return NextResponse.json({ error: modCheck.error }, { status: 403 });

  let question: string;
  try {
    const body = (await request.json()) as { question?: unknown };
    question = typeof body.question === "string" ? body.question.trim() : "";
  } catch {
    question = "";
  }
  if (!question) return NextResponse.json({ error: "請輸入想問天機教練的問題" }, { status: 400 });
  if (Array.from(question).length > MAX_COACH_QUESTION) {
    return NextResponse.json({ error: `問題不可超過 ${MAX_COACH_QUESTION} 字` }, { status: 400 });
  }

  const provider = resolveCoachProvider();
  if (!provider.ok) {
    return NextResponse.json({ error: coachErrorMessage(provider.error.code), code: provider.error.code }, { status: 503 });
  }

  const admin = createAdminClient();
  const ctx = await loadCoachContext(admin, matchId, user.id);
  if (!ctx.ok) return NextResponse.json({ error: ctx.error }, { status: ctx.status });

  // Recent Q&A for follow-up questions (bounded).
  const { data: history, error: histErr } = await admin
    .from("match_coach_messages")
    .select("question, response")
    .eq("match_id", matchId)
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(3);
  if (histErr) {
    const msg = isMissingTable(histErr.code) ? "天機教練尚未啟用（資料庫 migration 未套用）" : "讀取教練紀錄失敗，請稍後再試";
    return NextResponse.json({ error: msg }, { status: 503 });
  }

  const reservation = await reserveAiUsage(admin, user.id, "coach", { match_id: matchId });
  if (!reservation.ok) return NextResponse.json({ error: reservation.message }, { status: reservation.status });

  let outcome;
  try {
    outcome = await runCoach(
      {
        ...ctx.input,
        question,
        previous_questions: (history ?? []).reverse().map((h) => ({
          question: h.question as string,
          answer_excerpt: Array.from(((h.response as { answer?: string } | null)?.answer ?? "")).slice(0, 200).join(""),
        })),
      },
      provider
    );
  } catch (err) {
    const e = err instanceof AttemptsExhaustedError ? err.judgeError : toJudgeError(err);
    console.warn("[coach] failed", { matchId, code: e.code, detail: e.detail });
    // Config/auth problems never reached the model: give the quota back.
    if (e.code === "not_configured" || e.code === "provider_rejected") await releaseAiUsage(admin, reservation.eventId);
    return NextResponse.json({ error: coachErrorMessage(e.code), code: e.code }, { status: 502 });
  }

  const { data: saved, error: saveErr } = await admin
    .from("match_coach_messages")
    .insert({
      match_id: matchId,
      user_id: user.id,
      question,
      response: outcome.response,
      provider: outcome.provider,
      model: outcome.model,
      meta: { ...outcome.meta, prompt_version: COACH_PROMPT_VERSION },
    })
    .select("id, question, response, provider, model, created_at")
    .single();
  if (saveErr || !saved) {
    // The answer is real; return it even if history could not be stored.
    return NextResponse.json({
      ok: true,
      item: { id: null, question, response: outcome.response, provider: outcome.provider, model: outcome.model, created_at: new Date().toISOString() },
      warning: "回答未能儲存到紀錄中",
    });
  }
  return NextResponse.json({ ok: true, item: saved });
}
