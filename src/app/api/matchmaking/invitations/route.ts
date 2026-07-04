import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { getAdminBadgesByUserIds } from "@/lib/admin-public";

export const dynamic = "force-dynamic";

// GET /api/matchmaking/invitations?mode=debate|banter
// Pending invites addressed to the caller, enriched with inviter profile.
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);
  if (!user) {
    return NextResponse.json({ error: "請先登入" }, { status: 401 });
  }

  const mode = request.nextUrl.searchParams.get("mode");
  if (mode !== null && mode !== "debate" && mode !== "banter") {
    return NextResponse.json({ error: "模式不正確" }, { status: 400 });
  }

  const admin = createAdminClient();
  const nowIso = new Date().toISOString();

  let query = admin
    .from("matchmaking_invites")
    .select("id, mode, format, status, inviter_user_id, inviter_mmr, created_at, expires_at, matched_match_id")
    .eq("invitee_user_id", user.id)
    .eq("status", "pending")
    .gt("expires_at", nowIso);

  if (mode) {
    query = query.eq("mode", mode);
  }

  const { data: invites } = await query
    .order("expires_at", { ascending: true })
    .order("created_at", { ascending: false })
    .limit(5);

  if (!invites || invites.length === 0) {
    return NextResponse.json({ ok: true, invites: [] });
  }

  const inviterIds = [...new Set(invites.map((i) => i.inviter_user_id as string))];
  const [profilesResult, adminBadges] = await Promise.all([
    admin
      .from("profiles")
      .select("id, nickname, avatar_url, wins, losses")
      .in("id", inviterIds),
    getAdminBadgesByUserIds(inviterIds),
  ]);
  const profiles = profilesResult.data;

  const profileMap: Record<string, { nickname: string | null; avatarUrl: string | null; wins: number; losses: number }> = {};
  for (const p of profiles ?? []) {
    profileMap[p.id as string] = {
      nickname: (p.nickname as string | null) ?? null,
      avatarUrl: (p.avatar_url as string | null) ?? null,
      wins: (p.wins as number | null) ?? 0,
      losses: (p.losses as number | null) ?? 0,
    };
  }

  return NextResponse.json({
    ok: true,
    invites: invites.map((i) => {
      const prof = profileMap[i.inviter_user_id as string];
      return {
        id: i.id,
        mode: i.mode,
        format: i.format,
        status: i.status,
        expires_at: i.expires_at,
        matched_match_id: i.matched_match_id,
        inviter_user_id: i.inviter_user_id,
        inviterUserId: i.inviter_user_id,
        inviterNickname: prof?.nickname ?? (i.inviter_user_id as string).slice(0, 8),
        inviterAvatarUrl: prof?.avatarUrl ?? null,
        adminBadge: adminBadges[i.inviter_user_id as string] ?? null,
        inviterAdminBadge: adminBadges[i.inviter_user_id as string] ?? null,
        inviterMmr: i.inviter_mmr,
        inviterWins: prof?.wins ?? 0,
        inviterLosses: prof?.losses ?? 0,
        expiresAt: i.expires_at,
        matchedMatchId: i.matched_match_id,
        isRated: true,
      };
    }),
  });
}
