import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const q      = searchParams.get("q")?.trim() ?? "";
  const status = searchParams.get("status") ?? "all";
  const limit  = Math.min(Number(searchParams.get("limit") ?? "50"), 100);

  const admin = createAdminClient();

  let query = admin
    .from("profiles")
    .select(
      "id, nickname, avatar_url, wins, losses, debate_mmr, banter_mmr, created_at"
    )
    .order("created_at", { ascending: false })
    .limit(limit);

  if (q) {
    query = query.ilike("nickname", `%${q}%`);
  }

  const { data: profiles, error } = await query;
  if (error || !profiles) {
    return NextResponse.json({ error: "查詢失敗" }, { status: 500 });
  }

  const profileIds = profiles.map((p) => p.id as string);

  // Fetch moderation statuses and user_statuses in parallel
  const [modResult, statusResult, adminRolesResult] = await Promise.all([
    profileIds.length > 0
      ? admin.from("user_moderation_status").select("user_id, status, reason, banned_until").in("user_id", profileIds)
      : Promise.resolve({ data: null }),
    profileIds.length > 0
      ? admin.from("user_statuses").select("user_id, last_seen_at, status").in("user_id", profileIds)
      : Promise.resolve({ data: null }),
    profileIds.length > 0
      ? admin.from("admin_members").select("user_id, role, title").in("user_id", profileIds)
      : Promise.resolve({ data: null }),
  ]);

  type ModRow = { user_id: string; status: string; reason: string | null; banned_until: string | null };
  type StatusRow = { user_id: string; last_seen_at: string; status: string };
  type RoleRow = { user_id: string; role: string; title: string };

  const modMap: Record<string, ModRow> = {};
  for (const m of (modResult.data ?? []) as ModRow[]) {
    modMap[m.user_id] = m;
  }
  const statusMap: Record<string, StatusRow> = {};
  for (const s of (statusResult.data ?? []) as StatusRow[]) {
    statusMap[s.user_id] = s;
  }
  const roleMap: Record<string, { role: string; title: string }> = {};
  for (const r of (adminRolesResult.data ?? []) as RoleRow[]) {
    roleMap[r.user_id] = { role: r.role, title: r.title };
  }

  let users = profiles.map((p) => {
    const mod = modMap[p.id as string];
    const lastSeen = statusMap[p.id as string];
    const modStatus = (mod?.status ?? "active") as string;
    const effectiveMod =
      modStatus !== "active" && mod?.banned_until && new Date(mod.banned_until) < new Date()
        ? "active"
        : modStatus;
    return {
      id:         p.id as string,
      nickname:   (p.nickname as string | null) ?? null,
      avatar_url: (p.avatar_url as string | null) ?? null,
      wins:        (p.wins as number | null) ?? 0,
      losses:      (p.losses as number | null) ?? 0,
      debate_mmr:  (p.debate_mmr as number | null) ?? 1000,
      banter_mmr:  (p.banter_mmr as number | null) ?? 1000,
      created_at:  p.created_at as string,
      admin_role:  roleMap[p.id as string]?.role ?? null,
      admin_title: roleMap[p.id as string]?.title ?? null,
      moderation: mod
        ? { status: effectiveMod, reason: mod.reason, banned_until: mod.banned_until }
        : null,
      last_seen_at: lastSeen?.last_seen_at ?? null,
    };
  });

  // Filter by status if specified
  if (status !== "all") {
    users = users.filter((u) => (u.moderation?.status ?? "active") === status);
  }

  return NextResponse.json({ users });
}
