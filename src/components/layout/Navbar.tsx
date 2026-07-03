import { createClient } from "@/lib/supabase/server";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { getAdminRole } from "@/lib/admin";
import NavbarClient from "./NavbarClient";

export default async function Navbar() {
  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);

  let nickname: string | null = null;
  let isAdmin = false;
  if (user) {
    const [profileResult, adminRole] = await Promise.all([
      supabase.from("profiles").select("nickname").eq("id", user.id).single(),
      getAdminRole(user.id),
    ]);
    nickname = profileResult.data?.nickname ?? null;
    isAdmin = adminRole !== null;
  }

  return <NavbarClient user={user ? { id: user.id, nickname } : null} isAdmin={isAdmin} />;
}
