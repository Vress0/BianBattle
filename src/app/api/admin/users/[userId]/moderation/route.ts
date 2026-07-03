import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, canManageUsers, writeAuditLog, getAdminRole } from "@/lib/admin";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ userId: string }> }
) {
  const { userId } = await params;

  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  if (!canManageUsers(auth.role)) {
    return NextResponse.json({ error: "版主無法執行停權操作" }, { status: 403 });
  }

  // Cannot moderate yourself
  if (userId === auth.user.id) {
    return NextResponse.json({ error: "不能對自己執行停權操作" }, { status: 403 });
  }

  let body: { status?: unknown; reason?: unknown; bannedUntil?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "請求格式錯誤" }, { status: 400 });
  }

  const { status, reason, bannedUntil } = body;

  if (!status || !["active", "suspended", "banned"].includes(status as string)) {
    return NextResponse.json({ error: "status 無效" }, { status: 400 });
  }
  if (status !== "active" && (typeof reason !== "string" || !(reason as string).trim())) {
    return NextResponse.json({ error: "請填寫停權原因" }, { status: 400 });
  }

  const admin = createAdminClient();

  // Prevent moderating owners
  const targetRole = await getAdminRole(userId);
  if (targetRole === "owner") {
    return NextResponse.json({ error: "無法停權 owner" }, { status: 403 });
  }

  // Prevent admin from moderating other admins (only owner can)
  if (targetRole === "admin" && auth.role !== "owner") {
    return NextResponse.json({ error: "只有 owner 可以停權其他管理員" }, { status: 403 });
  }

  const now = new Date().toISOString();
  const newStatus = status as string;

  const upsertData: Record<string, unknown> = {
    user_id:    userId,
    status:     newStatus,
    reason:     newStatus === "active" ? null : (reason as string).trim(),
    banned_until: newStatus === "suspended" && bannedUntil && typeof bannedUntil === "string"
      ? bannedUntil
      : newStatus === "banned"
        ? null
        : null,
    updated_at: now,
    updated_by: auth.user.id,
  };

  const { error: upsertErr } = await admin
    .from("user_moderation_status")
    .upsert(upsertData, { onConflict: "user_id" });

  if (upsertErr) {
    return NextResponse.json({ error: "操作失敗，請稍後再試" }, { status: 500 });
  }

  const actionMap: Record<string, string> = {
    active:    "unban_user",
    suspended: "suspend_user",
    banned:    "ban_user",
  };

  await writeAuditLog(auth.user.id, actionMap[newStatus] ?? "moderate_user", {
    targetUserId: userId,
    details: {
      new_status:  newStatus,
      reason:      newStatus === "active" ? null : (reason as string).trim(),
      banned_until: upsertData.banned_until ?? null,
    },
  });

  return NextResponse.json({ ok: true });
}
