import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import ConversationList from "@/components/messages/ConversationList";

export const metadata: Metadata = { title: "私訊 - BianBattle" };

export default async function MessagesPage() {
  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);

  if (!user) redirect("/auth/login?redirectTo=/messages");

  return (
    <main className="ink-mist-bg min-h-screen bg-slate-950">
      <div className="relative mx-auto max-w-2xl px-4 py-10">
        <div className="mb-2 text-xs font-semibold uppercase tracking-[0.3em] text-amber-200/85">
          飛書傳訊・MESSAGES
        </div>
        <h1 className="serif-display mb-6 text-2xl font-bold text-amber-50">私訊</h1>
        <ConversationList />
      </div>
    </main>
  );
}
