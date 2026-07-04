import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import NotificationsPageClient from "@/components/notifications/NotificationsPageClient";

export default async function NotificationsPage() {
  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);
  if (!user) redirect("/auth/login?redirectTo=/notifications");

  return (
    <main className="ink-mist-bg min-h-screen bg-slate-950">
      <div className="relative mx-auto max-w-2xl px-4 py-10">
        <div className="mb-2 text-xs font-semibold uppercase tracking-[0.3em] text-amber-200/85">
          宗門傳令・NOTIFICATIONS
        </div>
        <h1 className="serif-display mb-8 text-2xl font-bold text-amber-50">通知中心</h1>
        <NotificationsPageClient />
      </div>
    </main>
  );
}
