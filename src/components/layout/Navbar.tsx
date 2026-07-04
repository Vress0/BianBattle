import { createClient } from "@/lib/supabase/server";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { getAdminMember } from "@/lib/admin";
import NavbarClient from "./NavbarClient";

export default async function Navbar() {
  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);

  let nickname: string | null = null;
  let avatarUrl: string | null = null;
  let admin: { role: "founder" | "admin"; title: "太祖" | "始皇" | "諸侯" } | null = null;
  if (user) {
    const [profileResult, adminMember] = await Promise.all([
      supabase.from("profiles").select("nickname, avatar_url").eq("id", user.id).single(),
      getAdminMember(user.id),
    ]);
    nickname = profileResult.data?.nickname ?? null;
    avatarUrl = profileResult.data?.avatar_url ?? null;
    admin = adminMember ? { role: adminMember.role, title: adminMember.title } : null;
  }

  return <NavbarClient user={user ? { id: user.id, nickname, avatarUrl } : null} admin={admin} />;
}
