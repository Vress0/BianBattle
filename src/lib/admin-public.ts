// Server-only helper for public admin identity badges.
// This exposes only user_id / role / title, never audit or moderation data.
import { createAdminClient } from "@/lib/supabase/admin";
import type { PublicAdminRole, PublicAdminTitle } from "@/components/admin/AdminBadge";

export interface PublicAdminBadge {
  role: PublicAdminRole;
  title: PublicAdminTitle;
}

function uniqueUserIds(userIds: string[]) {
  return [...new Set(userIds.map((id) => id.trim()).filter(Boolean))];
}

export async function getAdminBadgesByUserIds(
  userIds: string[]
): Promise<Record<string, PublicAdminBadge>> {
  const ids = uniqueUserIds(userIds);
  if (ids.length === 0) return {};

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("admin_members")
    .select("user_id, role, title")
    .in("user_id", ids);

  if (error || !data) return {};

  const badges: Record<string, PublicAdminBadge> = {};
  for (const row of data) {
    const role = row.role as PublicAdminRole;
    const title = row.title as PublicAdminTitle;
    if ((role === "founder" || role === "admin") && ["太祖", "始皇", "諸侯"].includes(title)) {
      badges[row.user_id as string] = { role, title };
    }
  }

  return badges;
}

export async function getAdminBadge(userId: string): Promise<PublicAdminBadge | null> {
  const badges = await getAdminBadgesByUserIds([userId]);
  return badges[userId] ?? null;
}
