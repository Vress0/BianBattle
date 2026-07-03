// Server-only — never import this file in a Client Component.
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";

export type AdminRole = "owner" | "admin" | "moderator";

// ─── Role helpers ─────────────────────────────────────────────────────────────

export async function getAdminRole(userId: string): Promise<AdminRole | null> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("admin_roles")
    .select("role")
    .eq("user_id", userId)
    .maybeSingle();
  return (data?.role as AdminRole) ?? null;
}

export function canManageUsers(role: AdminRole): boolean {
  return role === "owner" || role === "admin";
}

export function canManageAdmins(role: AdminRole): boolean {
  return role === "owner";
}

// ─── Request guards ───────────────────────────────────────────────────────────

type AdminOk = { ok: true; user: { id: string }; role: AdminRole };
type AdminFail = { ok: false; response: NextResponse };
type AdminAuth = AdminOk | AdminFail;

export async function requireAdmin(): Promise<AdminAuth> {
  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);
  if (!user) {
    return { ok: false, response: NextResponse.json({ error: "未登入" }, { status: 401 }) };
  }
  const role = await getAdminRole(user.id);
  if (!role) {
    return { ok: false, response: NextResponse.json({ error: "無管理員權限" }, { status: 403 }) };
  }
  return { ok: true, user: { id: user.id }, role };
}

type OwnerOk = { ok: true; user: { id: string }; role: "owner" };
type OwnerAuth = OwnerOk | AdminFail;

export async function requireOwner(): Promise<OwnerAuth> {
  const result = await requireAdmin();
  if (!result.ok) return result;
  if (result.role !== "owner") {
    return {
      ok: false,
      response: NextResponse.json({ error: "需要最高管理員權限" }, { status: 403 }),
    };
  }
  return { ok: true, user: result.user, role: "owner" };
}

// ─── Audit log ────────────────────────────────────────────────────────────────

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
    // Best-effort — never crash the caller if audit logging fails
  }
}
