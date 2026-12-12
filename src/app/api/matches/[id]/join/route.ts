import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { assertUserCanInteract } from "@/lib/moderation";

export const dynamic = "force-dynamic";

// POST /api/matches/[id]/join  { side: "pro" | "con" }
// Server-side seat taking (replaces the browser INSERT into match_players, so
// that table can be closed to clients — see migration
// 20261210000200_security_hardening.sql). Rules:
//   * only waiting rooms, never AI practice matches;
//   * one seat per user per match; one player per side (unique index → 409);
//   * suspended / banned users cannot join.
// The activation trigger starts the match once both sides are filled.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: matchId } = await params;

  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);
  if (!user) return NextResponse.json({ error: "請先登入" }, { status: 401 });

  const modCheck = await assertUserCanInteract(user.id);
  if (!modCheck.ok) return NextResponse.json({ error: modCheck.error }, { status: 403 });

  let side: "pro" | "con";
  try {
    const body = (await request.json()) as { side?: unknown };
    if (body.side !== "pro" && body.side !== "con") {
      return NextResponse.json({ error: "請選擇正方或反方" }, { status: 400 });
    }
    side = body.side;
  } catch {
    return NextResponse.json({ error: "請選擇正方或反方" }, { status: 400 });
  }

  const admin = createAdminClient();
  const [{ data: match }, { data: seats }] = await Promise.all([
    admin.from("matches").select("*").eq("id", matchId).maybeSingle(),
    admin.from("match_players").select("*").eq("match_id", matchId),
  ]);
  if (!match) return NextResponse.json({ error: "找不到這場對戰" }, { status: 404 });
  if (match.has_ai === true) return NextResponse.json({ error: "AI 練習場不開放加入" }, { status: 403 });
  if (match.status !== "waiting" || match.ended_at) {
    return NextResponse.json({ error: "這場對戰已開始或已結束" }, { status: 409 });
  }

  const rows = seats ?? [];
  if (rows.some((p) => p.user_id === user.id)) {
    return NextResponse.json({ ok: true, alreadyJoined: true });
  }
  if (rows.some((p) => p.side === side)) {
    return NextResponse.json({ error: "此位置已被佔用，請選擇另一方。" }, { status: 409 });
  }

  const { error } = await admin.from("match_players").insert({ match_id: matchId, user_id: user.id, side });
  if (error) {
    if (error.code === "23505") {
      return NextResponse.json({ error: "此位置已被佔用，請選擇另一方。" }, { status: 409 });
    }
    return NextResponse.json({ error: "加入失敗，請稍後再試。" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
