import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { assertUserCanInteract } from "@/lib/moderation";
import { advancePhase } from "@/lib/debate-engine";
import { canYieldPhase, resolveMatchPhases } from "@/lib/debate-formats";
import { isAiPlayerRow } from "@/lib/ai-seat";

export const dynamic = "force-dynamic";

// POST /api/matches/[id]/yield-phase  { phaseIndex }
// 「結束本階段」: the speaker (or the questioner in cross-examination) ends
// the current phase early. phaseIndex is the phase the client saw — if the
// match already moved on, nothing happens (no accidental double-skip).
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: matchId } = await params;

  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);
  if (!user) return NextResponse.json({ error: "請先登入" }, { status: 401 });

  const modCheck = await assertUserCanInteract(user.id);
  if (!modCheck.ok) return NextResponse.json({ error: modCheck.error }, { status: 403 });

  let expectedIndex: number;
  try {
    const body = (await request.json()) as { phaseIndex?: unknown };
    if (typeof body.phaseIndex !== "number" || !Number.isInteger(body.phaseIndex) || body.phaseIndex < 0) {
      return NextResponse.json({ error: "階段資料不正確" }, { status: 400 });
    }
    expectedIndex = body.phaseIndex;
  } catch {
    return NextResponse.json({ error: "階段資料不正確" }, { status: 400 });
  }

  const admin = createAdminClient();
  const [{ data: match }, { data: players }] = await Promise.all([
    admin.from("matches").select("*").eq("id", matchId).maybeSingle(),
    admin.from("match_players").select("*").eq("match_id", matchId),
  ]);
  if (!match) return NextResponse.json({ error: "找不到這場對戰" }, { status: 404 });

  const me = (players ?? []).find((p) => p.user_id === user.id);
  if (!me) return NextResponse.json({ error: "只有本場玩家可以結束階段" }, { status: 403 });
  if (match.status !== "active" || match.ended_at || match.mode !== "debate" || match.current_phase === null) {
    return NextResponse.json({ error: "目前沒有進行中的辯論階段" }, { status: 409 });
  }
  if ((match.phase_index as number) !== expectedIndex) {
    return NextResponse.json({ ok: true, changed: false });
  }

  const phase = resolveMatchPhases(match.phase_config)[expectedIndex];
  const opponentIsAi = (players ?? []).some((p) => p.side !== me.side && isAiPlayerRow(p));
  if (!phase || !canYieldPhase(phase, match.current_turn_side as string | null, me.side, { opponentIsAi })) {
    return NextResponse.json({ error: "目前不能由你結束此階段" }, { status: 403 });
  }

  const result = await advancePhase(admin, matchId, { reason: "yield", expectedIndex });
  return NextResponse.json({ ok: true, changed: result.changed, finished: result.finished });
}
