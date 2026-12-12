import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { assertUserCanInteract } from "@/lib/moderation";
import { resolveCoachProvider } from "@/lib/ai/judge-provider";
import { AttemptsExhaustedError } from "@/lib/ai/retry";
import { toJudgeError } from "@/lib/ai/judge-errors";
import { MAX_PREP_TOPIC } from "@/lib/ai/coach/prep";
import { isInLiveHumanMatch, runPrep } from "@/lib/ai/coach/prep-runner";
import { coachErrorMessage } from "@/lib/ai/coach/coach-errors";
import { releaseAiUsage, reserveAiUsage } from "@/lib/ai/usage-limits";

export const dynamic = "force-dynamic";
export const maxDuration = 100;

function optText(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? Array.from(t).slice(0, max).join("") : null;
}

// POST /api/practice/prep  { topic, side, pro_position?, con_position? }
// Practice-only debate preparation. Refused during a live human match.
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);
  if (!user) return NextResponse.json({ error: "請先登入" }, { status: 401 });

  const modCheck = await assertUserCanInteract(user.id);
  if (!modCheck.ok) return NextResponse.json({ error: modCheck.error }, { status: 403 });

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "請求格式不正確" }, { status: 400 });
  }
  const topic = typeof body.topic === "string" ? body.topic.trim() : "";
  if (!topic) return NextResponse.json({ error: "請輸入辯題" }, { status: 400 });
  if (Array.from(topic).length > MAX_PREP_TOPIC) {
    return NextResponse.json({ error: `辯題不可超過 ${MAX_PREP_TOPIC} 字` }, { status: 400 });
  }
  if (body.side !== "pro" && body.side !== "con") {
    return NextResponse.json({ error: "請選擇要準備的持方" }, { status: 400 });
  }

  const provider = resolveCoachProvider();
  if (!provider.ok) {
    return NextResponse.json({ error: coachErrorMessage(provider.error.code), code: provider.error.code }, { status: 503 });
  }

  const admin = createAdminClient();
  const live = await isInLiveHumanMatch(admin, user.id);
  if (live === null) return NextResponse.json({ error: "暫時無法確認對戰狀態，請稍後再試" }, { status: 503 });
  if (live) {
    return NextResponse.json({ error: "真人對戰進行中不可使用備戰推演（維護公平性）" }, { status: 403 });
  }

  const reservation = await reserveAiUsage(admin, user.id, "prep");
  if (!reservation.ok) return NextResponse.json({ error: reservation.message }, { status: reservation.status });

  try {
    const out = await runPrep(
      {
        topic,
        side: body.side,
        pro_position: optText(body.pro_position, 60),
        con_position: optText(body.con_position, 60),
      },
      provider
    );
    return NextResponse.json({ ok: true, ...out });
  } catch (err) {
    const e = err instanceof AttemptsExhaustedError ? err.judgeError : toJudgeError(err);
    console.warn("[prep] failed", { code: e.code, detail: e.detail });
    if (e.code === "not_configured" || e.code === "provider_rejected") await releaseAiUsage(admin, reservation.eventId);
    return NextResponse.json({ error: coachErrorMessage(e.code), code: e.code }, { status: 502 });
  }
}
