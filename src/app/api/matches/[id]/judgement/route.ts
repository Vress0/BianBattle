import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { getAdminMember } from "@/lib/admin";
import { toPublicJudgement } from "@/lib/ai/judge-loader";

export const dynamic = "force-dynamic";

// GET /api/matches/[id]/judgement — verdicts are public battle records for
// any logged-in viewer (spectators included). Also tells the panel whether
// this viewer may trigger a judgement and why one wouldn't run.
export async function GET(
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
    .select("id, mode, status, ended_reason")
    .eq("id", matchId)
    .single();
  if (!match) {
    return NextResponse.json({ error: "找不到這場對戰" }, { status: 404 });
  }

  const [{ data: judgement }, { data: players }, adminMember] = await Promise.all([
    admin
      .from("match_judgements")
      .select("*")
      .eq("match_id", matchId)
      .eq("judge_type", "ai")
      .maybeSingle(),
    admin.from("match_players").select("user_id").eq("match_id", matchId),
    getAdminMember(user.id),
  ]);

  const isPlayer = (players ?? []).some((p) => p.user_id === user.id);
  const canTrigger = isPlayer || adminMember !== null;

  const reason = match.ended_reason as string | null;
  let skipReason: string | null = null;
  if (match.status === "cancelled" || reason === "grace_leave" || reason === "grace_surrender" || reason === "cancelled") {
    skipReason = "本場未列入裁決。";
  } else if (reason === "surrender" || reason === "timeout" || reason === "timeout_forfeit") {
    skipReason = "本場已由戰局判令決定，不進行天機裁決。";
  } else if (match.status === "finished" && reason !== "debate_finished") {
    // e.g. a human banter room (free-form, ends only by surrender / timeout).
    skipReason = "本場結束方式不在天機裁決範圍。";
  }

  return NextResponse.json({
    ok: true,
    status: judgement ? judgement.status : "no_judgement",
    judgement: toPublicJudgement(judgement ?? null),
    canTrigger,
    skipReason,
  });
}
