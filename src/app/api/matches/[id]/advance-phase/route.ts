import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { advanceDebatePhaseIfExpired } from "@/lib/debate-engine";

export const dynamic = "force-dynamic";

// POST /api/matches/[id]/advance-phase
// Anyone logged in (player or spectator) may poke the clock; the outcome is
// decided purely from DB state + server time. No body is read — the client
// cannot pass a target phase, side, or index.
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
  const result = await advanceDebatePhaseIfExpired(admin, matchId);

  return NextResponse.json({ ok: true, changed: result.changed, finished: result.finished });
}
