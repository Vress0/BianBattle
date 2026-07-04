import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import FriendsPageClient from "@/components/friends/FriendsPageClient";

export default async function FriendsPage() {
  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);

  if (!user) {
    redirect("/auth/login?redirectTo=/friends");
  }

  return (
    <main className="ink-mist-bg min-h-screen bg-slate-950">
      <div className="relative mx-auto max-w-3xl px-4 py-12">
        <div className="mb-2 text-xs font-semibold uppercase tracking-[0.3em] text-amber-200/85">
          道友名錄・FRIENDS
        </div>
        <h1 className="serif-display text-3xl font-bold text-amber-50 md:text-4xl">好友</h1>
        <div className="gold-divider mt-3 w-24" />
        <p className="mt-2 text-slate-400">管理你的好友、查看邀請。</p>

        <div className="mt-10">
          <FriendsPageClient viewerId={user.id} />
        </div>
      </div>
    </main>
  );
}
