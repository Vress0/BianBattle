import { NextRequest, NextResponse } from "next/server";
import { requireOwner, writeAuditLog } from "@/lib/admin";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ userId: string }> }
) {
  const { userId } = await params;

  const auth = await requireOwner();
  if (!auth.ok) return auth.response;

  if (userId === auth.user.id) {
    return NextResponse.json({ error: "不能移除自己的 owner 身分" }, { status: 400 });
  }

  const admin = createAdminClient();

  const { data: existing } = await admin
    .from("admin_roles")
    .select("role")
    .eq("user_id", userId)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: "該使用者沒有管理員身分" }, { status: 404 });
  }

  // Owners cannot be removed by this endpoint (only the SQL editor can change owner)
  if ((existing.role as string) === "owner") {
    return NextResponse.json({ error: "無法透過此 API 移除 owner 身分" }, { status: 403 });
  }

  const { error } = await admin
    .from("admin_roles")
    .delete()
    .eq("user_id", userId);

  if (error) {
    return NextResponse.json({ error: "操作失敗，請稍後再試" }, { status: 500 });
  }

  await writeAuditLog(auth.user.id, "remove_role", {
    targetUserId: userId,
    details: { removed_role: existing.role as string },
  });

  return NextResponse.json({ ok: true });
}
