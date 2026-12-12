import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { assertUserCanInteract } from "@/lib/moderation";
import { resolveOpponentProvider } from "@/lib/ai/judge-provider";
import { opponentPublicMessage } from "@/lib/ai/judge-errors";
import { executeAiTurn } from "@/lib/ai/opponent/ai-turn-service";
import { createAiTurnDeps } from "@/lib/ai/opponent/ai-turn-supabase";
import { executeBanterTurn } from "@/lib/ai/banter/banter-turn-service";
import { createBanterTurnDeps } from "@/lib/ai/banter/banter-turn-supabase";
import { closeIdleAiBanter } from "@/lib/ai/banter/banter-idle";

export const dynamic = "force-dynamic";
// 2 attempts × 30 s + backoff; below AI_TURN_STALE_MS (75 s).
export const maxDuration = 70;

// POST /api/matches/[id]/ai-turn  { retry?: boolean }
// The human player's room pokes this whenever the AI holds the floor (debate)
// or owes a comeback (banter). The server alone decides whether the AI
// speaks; duplicate pokes are absorbed by the turn claim. Body can only
// request retrying a failed turn.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: matchId } = await params;

  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);
  if (!user) return NextResponse.json({ error: "請先登入" }, { status: 401 });

  const modCheck = await assertUserCanInteract(user.id);
  if (!modCheck.ok) return NextResponse.json({ error: modCheck.error }, { status: 403 });

  let retry = false;
  try {
    const body = (await request.json()) as { retry?: unknown };
    retry = body?.retry === true;
  } catch {
    // empty body is fine
  }

  const admin = createAdminClient();
  const [{ data: me }, { data: match }] = await Promise.all([
    admin.from("match_players").select("id").eq("match_id", matchId).eq("user_id", user.id).maybeSingle(),
    admin.from("matches").select("mode").eq("id", matchId).maybeSingle(),
  ]);
  if (!me) return NextResponse.json({ error: "只有本場玩家可以觸發 AI 對手" }, { status: 403 });

  // An idle 人機嘴砲 is closed instead of answered.
  if (match?.mode === "banter" && (await closeIdleAiBanter(admin, matchId))) {
    return NextResponse.json({ ok: true, result: { state: "finished" } });
  }

  const provider = resolveOpponentProvider();
  if (!provider.ok) {
    return NextResponse.json(
      { ok: true, result: { state: "failed", turnKey: null, errorCode: provider.error.code, message: opponentPublicMessage(provider.error.code) } },
      { status: 200 }
    );
  }

  try {
    // 人機嘴砲: free-form replies with a round limit; debate: phase-driven turns.
    const result =
      match?.mode === "banter"
        ? await executeBanterTurn(createBanterTurnDeps(admin, matchId, provider), { retryFailed: retry })
        : await executeAiTurn(createAiTurnDeps(admin, matchId, provider), { retryFailed: retry });
    return NextResponse.json({ ok: true, result, provider: provider.provider });
  } catch (err) {
    console.error("[ai-turn] unexpected error", err instanceof Error ? err.name : err);
    return NextResponse.json({ error: "AI 對手暫時無法回應，請稍後再試" }, { status: 503 });
  }
}
