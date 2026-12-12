import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import PrepTool from "@/components/coach/PrepTool";

export const metadata = { title: "備戰推演｜BianBattle" };

export default async function PrepPage({ searchParams }: { searchParams: Promise<{ topic?: string }> }) {
  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);
  if (!user) redirect("/auth/login?next=/practice/prep");
  const { topic } = await searchParams;

  return (
    <main className="ink-mist-bg min-h-screen bg-slate-950">
      <div className="relative mx-auto max-w-4xl px-4 py-10">
        <div className="mb-2 text-xs font-semibold uppercase tracking-[0.3em] text-violet-200/85">練習模式・PREP</div>
        <h1 className="serif-display text-3xl font-bold text-amber-50">備戰推演</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
          上場前先拆解辯題：名詞定義、正反觀點、論證架構、反駁方向與質詢問題。
          天機推演無法上網查證，不會提供任何研究或數據來源；需要證據的地方會列出「該去查哪一類資料」。
          僅供練習使用，真人對戰進行中無法使用。
        </p>
        <div className="mt-8">
          <PrepTool initialTopic={typeof topic === "string" ? topic.slice(0, 120) : ""} />
        </div>
      </div>
    </main>
  );
}
