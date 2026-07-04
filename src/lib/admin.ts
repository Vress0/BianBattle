// Server-only — never import this file in a Client Component.
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";

export type AdminRole = "founder" | "admin";
export type AdminTitle = "太祖" | "始皇" | "諸侯";

export interface AdminMember {
  userId: string;
  role: AdminRole;
  title: AdminTitle;
}

type AdminOk = {
  ok: true;
  user: { id: string };
  admin: AdminMember;
  role: AdminRole;
  title: AdminTitle;
};
type AdminFail = { ok: false; response: NextResponse };
export type AdminAuth = AdminOk | AdminFail;

type FounderOk = AdminOk & { role: "founder"; admin: AdminMember & { role: "founder" } };
export type FounderAuth = FounderOk | AdminFail;

export async function getAdminMember(userId: string): Promise<AdminMember | null> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("admin_members")
    .select("user_id, role, title")
    .eq("user_id", userId)
    .maybeSingle();

  if (error || !data) return null;

  const role = data.role as AdminRole;
  const title = data.title as AdminTitle;
  if (!["founder", "admin"].includes(role)) return null;
  if (!["太祖", "始皇", "諸侯"].includes(title)) return null;

  return {
    userId: data.user_id as string,
    role,
    title,
  };
}

export async function isFounder(userId: string): Promise<boolean> {
  const member = await getAdminMember(userId);
  return member?.role === "founder";
}

export async function isAdmin(userId: string): Promise<boolean> {
  return (await getAdminMember(userId)) !== null;
}

export async function requireAdmin(): Promise<AdminAuth> {
  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);
  if (!user) {
    return { ok: false, response: NextResponse.json({ error: "未登入" }, { status: 401 }) };
  }

  const member = await getAdminMember(user.id);
  if (!member) {
    return { ok: false, response: NextResponse.json({ error: "無管理員權限" }, { status: 403 }) };
  }

  return {
    ok: true,
    user: { id: user.id },
    admin: member,
    role: member.role,
    title: member.title,
  };
}

export async function requireFounder(): Promise<FounderAuth> {
  const result = await requireAdmin();
  if (!result.ok) return result;
  if (result.role !== "founder") {
    return {
      ok: false,
      response: NextResponse.json({ error: "需要太祖權限" }, { status: 403 }),
    };
  }
  return { ...result, role: "founder", admin: { ...result.admin, role: "founder" } };
}

export function canManageUsers(role: AdminRole): boolean {
  return role === "founder" || role === "admin";
}

export function canManageAdmins(role: AdminRole): boolean {
  return role === "founder";
}

export function adminRoleLabel(role: AdminRole): string {
  return role === "founder" ? "太祖" : "諸侯";
}

// Compatibility for older admin routes/components while they are migrated.
export async function getAdminRole(userId: string): Promise<AdminRole | null> {
  return (await getAdminMember(userId))?.role ?? null;
}

export async function requireOwner(): Promise<FounderAuth> {
  return requireFounder();
}

export async function writeAuditLog(
  actorId: string | null,
  action: string,
  opts?: {
    targetUserId?: string;
    targetMatchId?: string;
    details?: Record<string, unknown>;
  }
) {
  try {
    const admin = createAdminClient();
    await admin.from("admin_audit_logs").insert({
      actor_id:        actorId ?? null,
      action,
      target_user_id:  opts?.targetUserId  ?? null,
      target_match_id: opts?.targetMatchId ?? null,
      details:         opts?.details        ?? null,
    });
  } catch {
    // Best-effort — never crash the caller if audit logging fails.
  }
}
