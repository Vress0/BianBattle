import { NextRequest, NextResponse } from "next/server";
import { requireFounder, writeAuditLog } from "@/lib/admin";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const USERNAME_RE = /^[a-zA-Z0-9_]{3,20}$/;

interface MemberRow {
  user_id: string;
  role: "founder" | "admin";
  title: "太祖" | "始皇" | "諸侯";
  created_at: string;
  created_by: string | null;
}

export async function GET() {
  const auth = await requireFounder();
  if (!auth.ok) return auth.response;

  const admin = createAdminClient();
  const { data: members, error } = await admin
    .from("admin_members")
    .select("user_id, role, title, created_at, created_by")
    .order("role", { ascending: false })
    .order("created_at", { ascending: true });

  if (error || !members) {
    return NextResponse.json({ error: "查詢管理員名冊失敗" }, { status: 500 });
  }

  const userIds = [...new Set(members.map((m) => m.user_id as string))];
  const { data: profiles } = userIds.length > 0
    ? await admin.from("profiles").select("id, nickname").in("id", userIds)
    : { data: null };

  const nicknameMap: Record<string, string | null> = {};
  for (const profile of profiles ?? []) {
    nicknameMap[profile.id as string] = (profile.nickname as string | null) ?? null;
  }

  return NextResponse.json({
    ok: true,
    members: (members as MemberRow[]).map((member) => ({
      user_id: member.user_id,
      nickname: nicknameMap[member.user_id] ?? null,
      role: member.role,
      title: member.title,
      created_at: member.created_at,
      created_by: member.created_by,
    })),
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireFounder();
  if (!auth.ok) return auth.response;

  let body: { nickname?: unknown; username?: unknown; role?: unknown; title?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "請求格式錯誤" }, { status: 400 });
  }

  const nickname = typeof body.nickname === "string"
    ? body.nickname.trim()
    : typeof body.username === "string"
      ? body.username.trim()
      : "";
  const role = body.role;
  const title = body.title ?? "諸侯";

  if (!nickname) {
    return NextResponse.json({ error: "請輸入使用者名字" }, { status: 400 });
  }
  if (!USERNAME_RE.test(nickname)) {
    return NextResponse.json(
      { error: "使用者名字只能使用英文、數字、底線，長度 3～20 字元" },
      { status: 400 }
    );
  }
  if (role !== "admin") {
    return NextResponse.json({ error: "第一版只允許指派諸侯" }, { status: 400 });
  }
  if (title !== "諸侯") {
    return NextResponse.json({ error: "諸侯稱號必須是「諸侯」" }, { status: 400 });
  }
  const admin = createAdminClient();

  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("id, nickname")
    .ilike("nickname", nickname)
    .maybeSingle();

  if (profileError || !profile) {
    return NextResponse.json({ error: "找不到該使用者名字" }, { status: 404 });
  }

  const userId = profile.id as string;
  if (userId === auth.user.id) {
    return NextResponse.json({ error: "不能指派自己" }, { status: 400 });
  }

  const { data: existing } = await admin
    .from("admin_members")
    .select("role")
    .eq("user_id", userId)
    .maybeSingle();

  if ((existing?.role as string | undefined) === "founder") {
    return NextResponse.json({ error: "不能修改太祖身分" }, { status: 403 });
  }

  const { error } = await admin
    .from("admin_members")
    .upsert(
      {
        user_id: userId,
        role: "admin",
        title: "諸侯",
        created_by: auth.user.id,
      },
      { onConflict: "user_id" }
    );

  if (error) {
    return NextResponse.json({ error: "指派諸侯失敗" }, { status: 500 });
  }

  await writeAuditLog(auth.user.id, "assign_admin_member", {
    targetUserId: userId,
    details: {
      role: "admin",
      title: "諸侯",
      nickname: (profile.nickname as string | null) ?? null,
    },
  });

  return NextResponse.json({ ok: true });
}
