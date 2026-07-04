import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { getAdminMember } from "@/lib/admin";

export const dynamic = "force-dynamic";

export async function GET() {
  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);

  if (!user) {
    return NextResponse.json({ ok: true, admin: null });
  }

  const member = await getAdminMember(user.id);
  return NextResponse.json({
    ok: true,
    admin: member
      ? {
          role: member.role,
          title: member.title,
        }
      : null,
  });
}
