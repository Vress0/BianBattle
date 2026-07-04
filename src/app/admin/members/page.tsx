import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { getAdminMember } from "@/lib/admin";
import AdminMembersClient from "@/components/admin/AdminMembersClient";

export const dynamic = "force-dynamic";

export default async function AdminMembersPage() {
  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);

  if (!user) redirect("/auth/login");

  const admin = await getAdminMember(user.id);
  if (admin?.role !== "founder") redirect("/");

  return (
    <main className="min-h-screen bg-[#030711]">
      <div className="mx-auto max-w-6xl px-4 py-8">
        <Link href="/admin" className="text-sm text-amber-200/80 hover:text-amber-100">
          ← 返回太祖御座
        </Link>

        <header className="mt-5 rounded-2xl border border-amber-100/15 bg-[radial-gradient(ellipse_at_top,rgba(251,191,36,0.10),transparent_55%),rgba(15,23,42,0.72)] p-6 shadow-2xl shadow-black/30">
          <p className="text-xs font-semibold tracking-[0.28em] text-amber-200/70">ADMIN ROSTER</p>
          <h1 className="mt-2 text-3xl font-black text-white">管理員名冊</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            太祖可冊封與移除諸侯；太祖身分仍只能透過 SQL 手動指定或未來明確授權的流程處理。
          </p>
        </header>

        <div className="mt-8">
          <AdminMembersClient />
        </div>
      </div>
    </main>
  );
}
