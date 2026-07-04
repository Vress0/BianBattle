import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";

export const dynamic = "force-dynamic";

const VALID_MODES = new Set(["debate", "banter"]);
const VALID_STATUSES = new Set(["available", "searching", "in_match", "away"]);

// POST /api/lobby/presence  { mode, status, matchId? }
// Heartbeat for lobby matchmaking visibility. last_seen_at within 30s = online.
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);
  if (!user) {
    return NextResponse.json({ error: "請先登入" }, { status: 401 });
  }

  let mode = "";
  let status = "";
  let matchId: string | null = null;
  try {
    const body = (await request.json()) as { mode?: unknown; status?: unknown; matchId?: unknown };
    mode = typeof body.mode === "string" ? body.mode : "";
    status = typeof body.status === "string" ? body.status : "";
    matchId = typeof body.matchId === "string" ? body.matchId : null;
  } catch {
    // fall through to validation
  }
  if (!VALID_MODES.has(mode)) {
    return NextResponse.json({ error: "模式不正確" }, { status: 400 });
  }
  if (!VALID_STATUSES.has(status)) {
    return NextResponse.json({ error: "狀態不正確" }, { status: 400 });
  }

  const admin = createAdminClient();
  const nowIso = new Date().toISOString();

  const { error } = await admin.from("lobby_presence").upsert(
    {
      user_id: user.id,
      mode,
      status,
      current_match_id: matchId,
      last_seen_at: nowIso,
      updated_at: nowIso,
    },
    { onConflict: "user_id" }
  );

  if (error) {
    return NextResponse.json({ error: "更新狀態失敗" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
