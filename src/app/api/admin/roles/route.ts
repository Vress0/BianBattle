import { NextRequest, NextResponse } from "next/server";
import { requireOwner, writeAuditLog } from "@/lib/admin";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await requireOwner();
  if (!auth.ok) return auth.response;

  let body: { userId?: unknown; role?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "請求格式錯誤" }, { status: 400 });
  }

  const { userId, role } = body;

  if (!userId || typeof userId !== "string") {
    return NextResponse.json({ error: "缺少 userId" }, { status: 400 });
  }
  if (!role || !["admin", "moderator"].includes(role as string)) {
    return NextResponse.json({ error: "role 無效（只允許 admin / moderator）" }, { status: 400 });
  }
  if (userId === auth.user.id) {
    return NextResponse.json({ error: "不能修改自己的角色" }, { status: 400 });
  }

  const admin = createAdminClient();

  // Verify the target user exists
  const { data: profile } = await admin
    .from("profiles")
    .select("id, nickname")
    .eq("id", userId)
    .maybeSingle();
  if (!profile) {
    return NextResponse.json({ error: "找不到該使用者" }, { status: 404 });
  }

  const { error } = await admin
    .from("admin_roles")
    .upsert(
      { user_id: userId, role: role as string, created_by: auth.user.id },
      { onConflict: "user_id" }
    );

  if (error) {
    return NextResponse.json({ error: "操作失敗，請稍後再試" }, { status: 500 });
  }

  await writeAuditLog(auth.user.id, "assign_role", {
    targetUserId: userId,
    details: { role: role as string, nickname: (profile.nickname as string | null) ?? null },
  });

  return NextResponse.json({ ok: true });
}
