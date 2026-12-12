import { NextRequest, NextResponse } from "next/server";
import { settleMatch } from "@/lib/match-settlement";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { getAdminMember } from "@/lib/admin";
import { runJudge } from "@/lib/ai/judge";
import { resolveJudgeProvider } from "@/lib/ai/judge-provider";
import { executeJudgement } from "@/lib/ai/judge-service";
import { createSupabaseJudgementStore, JudgementStoreError, type JudgementRecord } from "@/lib/ai/judge-store";
import { loadJudgeInput, toPublicJudgement } from "@/lib/ai/judge-loader";
import { judgePromptVersionFor } from "@/lib/ai/judge-prompt";

export const dynamic = "force-dynamic";
// Must stay below JUDGING_STALE_MS (150 s) in judge-service: worst case is
// 2 attempts × 45 s timeout + backoff ≈ 92 s.
export const maxDuration = 120;

// POST /api/matches/[id]/judge — 請天機裁決 (post-match, debate_finished only).
// Debate → 天機裁決 (six dimensions); banter that ran its full course (人機嘴砲)
// → 修嘴裁決 (five dimensions). Same claim / store / settlement path.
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
    .select("*") // includes phase_config when migrated; absent → classic format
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

  const store = createSupabaseJudgementStore(admin);
  let existing: JudgementRecord | null;
  try {
    existing = await store.get(matchId);
  } catch (err) {
    if (err instanceof JudgementStoreError) {
      return NextResponse.json({ error: "讀取裁決紀錄失敗，請稍後再試" }, { status: 503 });
    }
    throw err;
  }

  // Finished verdicts / skips short-circuit before any work.
  if (existing && (existing.status === "completed" || existing.status === "skipped")) {
    // Idempotent: finishes a settlement that a previous request may have
    // missed (crash between verdict and settlement). No-op when settled.
    if (existing.status === "completed" && match.status === "finished") await settleMatch(admin, matchId);
    return NextResponse.json({ ok: true, outcome: "already_completed", judgement: toPublicJudgement(existing) });
  }

  // Skip cases — recorded once, returned forever. provider="system" so a
  // skip is never mistaken for a mock or real-model verdict.
  const reason = match.ended_reason as string | null;
  const skipWith = async (message: string) => {
    const nowIso = new Date().toISOString();
    const { data } = await admin
      .from("match_judgements")
      .upsert(
        {
          match_id: matchId,
          judge_type: "ai",
          status: "skipped",
          provider: "system",
          model_name: null,
          summary: message,
          error_message: null,
          updated_at: nowIso,
        },
        { onConflict: "match_id,judge_type" }
      )
      .select("*")
      .single();
    return NextResponse.json({ ok: true, outcome: "already_completed", judgement: toPublicJudgement(data) });
  };

  if (match.status === "cancelled" || reason === "grace_leave" || reason === "grace_surrender" || reason === "cancelled") {
    return skipWith("本場未列入裁決。");
  }
  if (reason === "surrender" || reason === "timeout" || reason === "timeout_forfeit") {
    return skipWith("本場已由戰局判令決定，不進行天機裁決。");
  }
  if (reason !== "debate_finished") {
    return skipWith("本場結束方式不在天機裁決範圍。");
  }

  let result: Awaited<ReturnType<typeof executeJudgement>>;
  try {
    result = await executeJudgement(matchId, {
      store,
      resolveProvider: () => resolveJudgeProvider(),
      loadInput: () => loadJudgeInput(admin, match, reason),
      runJudge: (input, provider) => runJudge(input, provider),
      log: (message, detail) => console.warn(message, detail),
      promptVersion: judgePromptVersionFor(match.mode as string),
    });
  } catch (err) {
    // Store failures only (provider errors are recorded as status=failed).
    // A claimed row left in 'judging' becomes re-claimable after the stale
    // window, so the user can retry.
    console.error("[judge] store error", err instanceof Error ? err.name : err);
    return NextResponse.json({ error: "天機裁決紀錄寫入失敗，請稍後再試" }, { status: 503 });
  }

  // Write the verdict winner back onto the match (draw stays null), then
  // settle. Settlement is exactly-once in the DB function and derives the
  // outcome from the stored verdict, so a repeated judge request or a retry
  // after a crash can never double count. AI practice: marked settled, no
  // stats. Before the settlement migration this is a no-op (as before: no
  // wins/losses from verdicts).
  const row = result.row;
  if (
    result.outcome === "completed" &&
    row &&
    !match.winner_side &&
    (row.winner_side === "pro" || row.winner_side === "con")
  ) {
    await admin
      .from("matches")
      .update({ winner_side: row.winner_side, updated_at: new Date().toISOString() })
      .eq("id", matchId)
      .is("winner_side", null);
  }
  if (row && row.status === "completed") {
    await settleMatch(admin, matchId);
  }

  return NextResponse.json({ ok: true, outcome: result.outcome, judgement: toPublicJudgement(row) });
}
