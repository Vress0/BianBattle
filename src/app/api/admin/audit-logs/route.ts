import { NextResponse } from "next/server";
import { requireAdmin, canManageUsers } from "@/lib/admin";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  // Moderators cannot see audit logs
  if (!canManageUsers(auth.role)) {
    return NextResponse.json({ error: "無權限查看稽核紀錄" }, { status: 403 });
  }

  const admin = createAdminClient();

  const { data: logs, error } = await admin
    .from("admin_audit_logs")
    .select("id, actor_id, action, target_user_id, target_match_id, details, created_at")
    .order("created_at", { ascending: false })
    .limit(100);

  if (error || !logs) {
    return NextResponse.json({ error: "查詢失敗" }, { status: 500 });
  }

  // Resolve actor / target nicknames
  const userIds = [
    ...new Set([
      ...logs.map((l) => l.actor_id as string | null),
      ...logs.map((l) => l.target_user_id as string | null),
    ].filter(Boolean) as string[]),
  ];

  const { data: profiles } = userIds.length > 0
    ? await admin.from("profiles").select("id, nickname").in("id", userIds)
    : { data: null };

  const nicknameMap: Record<string, string | null> = {};
  for (const p of profiles ?? []) {
    nicknameMap[p.id as string] = (p.nickname as string | null) ?? null;
  }

  const result = logs.map((l) => ({
    id:                 l.id as string,
    actor_id:           (l.actor_id as string | null) ?? null,
    actorNickname:      l.actor_id ? (nicknameMap[l.actor_id as string] ?? null) : null,
    action:             l.action as string,
    target_user_id:     (l.target_user_id as string | null) ?? null,
    targetUserNickname: l.target_user_id ? (nicknameMap[l.target_user_id as string] ?? null) : null,
    target_match_id:    (l.target_match_id as string | null) ?? null,
    details:            (l.details as Record<string, unknown> | null) ?? null,
    created_at:         l.created_at as string,
  }));

  return NextResponse.json({ logs: result });
}
