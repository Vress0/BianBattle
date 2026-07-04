import { NextRequest, NextResponse } from "next/server";
import { requireFounder, writeAuditLog } from "@/lib/admin";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const ADMIN_TITLES = new Set(["諸侯"]);

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ userId: string }> }
) {
  const { userId } = await params;
  const auth = await requireFounder();
  if (!auth.ok) return auth.response;

  let body: { title?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "請求格式錯誤" }, { status: 400 });
  }

  if (typeof body.title !== "string" || !ADMIN_TITLES.has(body.title)) {
    return NextResponse.json({ error: "第一版只允許諸侯稱號" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: existing } = await admin
    .from("admin_members")
    .select("role, title")
    .eq("user_id", userId)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: "找不到該管理員" }, { status: 404 });
  }
  if ((existing.role as string) === "founder") {
    return NextResponse.json({ error: "第一版不允許透過 API 修改太祖稱號" }, { status: 403 });
  }

  const { error } = await admin
    .from("admin_members")
    .update({ title: body.title, updated_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("role", "admin");

  if (error) {
    return NextResponse.json({ error: "更新稱號失敗" }, { status: 500 });
  }

  await writeAuditLog(auth.user.id, "update_admin_member_title", {
    targetUserId: userId,
    details: {
      old_title: existing.title as string,
      new_title: body.title,
    },
  });

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ userId: string }> }
) {
  const { userId } = await params;
  const auth = await requireFounder();
  if (!auth.ok) return auth.response;

  if (userId === auth.user.id) {
    return NextResponse.json({ error: "不能移除自己的太祖身分" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: existing } = await admin
    .from("admin_members")
    .select("role, title")
    .eq("user_id", userId)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: "該使用者沒有管理員身分" }, { status: 404 });
  }
  if ((existing.role as string) === "founder") {
    return NextResponse.json({ error: "不能透過 API 移除太祖" }, { status: 403 });
  }

  const { error } = await admin
    .from("admin_members")
    .delete()
    .eq("user_id", userId)
    .eq("role", "admin");

  if (error) {
    return NextResponse.json({ error: "移除諸侯失敗" }, { status: 500 });
  }

  await writeAuditLog(auth.user.id, "remove_admin_member", {
    targetUserId: userId,
    details: { removed_role: existing.role as string, removed_title: existing.title as string },
  });

  return NextResponse.json({ ok: true });
}
