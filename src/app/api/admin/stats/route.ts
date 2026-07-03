import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const admin = createAdminClient();
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayIso = todayStart.toISOString();
  const onlineCutoff = new Date(Date.now() - 90_000).toISOString();

  const [
    { count: totalUsers },
    { count: newUsersToday },
    { count: matchesToday },
    { count: dmsToday },
    { count: onlineNow },
    { count: suspendedUsers },
    { count: bannedUsers },
  ] = await Promise.all([
    admin.from("profiles").select("*", { count: "exact", head: true }),
    admin.from("profiles").select("*", { count: "exact", head: true }).gte("created_at", todayIso),
    admin.from("matches").select("*", { count: "exact", head: true }).gte("created_at", todayIso),
    admin.from("direct_messages").select("*", { count: "exact", head: true }).gte("created_at", todayIso).is("deleted_at", null),
    admin.from("user_statuses").select("*", { count: "exact", head: true }).in("status", ["online", "in_match"]).gte("last_seen_at", onlineCutoff),
    admin.from("user_moderation_status").select("*", { count: "exact", head: true }).eq("status", "suspended"),
    admin.from("user_moderation_status").select("*", { count: "exact", head: true }).eq("status", "banned"),
  ]);

  return NextResponse.json({
    totalUsers:    totalUsers    ?? 0,
    newUsersToday: newUsersToday ?? 0,
    matchesToday:  matchesToday  ?? 0,
    dmsToday:      dmsToday      ?? 0,
    onlineNow:     onlineNow     ?? 0,
    suspendedUsers: suspendedUsers ?? 0,
    bannedUsers:   bannedUsers   ?? 0,
  });
}
