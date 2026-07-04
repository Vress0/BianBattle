import { redirect } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { getAdminMember } from "@/lib/admin";
import AdminDashboardClient from "@/components/admin/AdminDashboardClient";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);

  if (!user) redirect("/auth/login");

  const admin = await getAdminMember(user.id);
  if (!admin) redirect("/");

  const isFounder = admin.role === "founder";
  const cards = [
    { title: "玩家管理", desc: "查看玩家、封鎖與解封。", href: "#admin-dashboard" },
    { title: "戰局管理", desc: "查看房間與對戰紀錄。", href: "#admin-dashboard" },
    { title: "檢舉管理", desc: "處理檢舉流程預留。", href: "#admin-dashboard" },
    { title: "AI 裁判", desc: "裁判設定預留。", href: "#admin-dashboard" },
    { title: "系統公告", desc: "公告管理預留。", href: "#admin-dashboard" },
    ...(isFounder
      ? [{ title: "管理員名冊", desc: "冊封或移除諸侯。", href: "/admin/members" }]
      : []),
  ];

  return (
    <main className="min-h-screen bg-[#030711]">
      <div className="mx-auto max-w-7xl px-4 py-8">
        <div className="mb-8 rounded-2xl border border-amber-100/15 bg-[radial-gradient(ellipse_at_top,rgba(251,191,36,0.10),transparent_55%),rgba(15,23,42,0.72)] p-6 shadow-2xl shadow-black/30">
          <div>
            <p className="text-xs font-semibold tracking-[0.28em] text-amber-200/70">BIANBATTLE ADMIN COURT</p>
            <h1 className="mt-2 text-3xl font-black text-white">
              {isFounder ? "太祖御座" : "諸侯府"}
            </h1>
            <p className="mt-2 text-sm text-slate-400">
              身分：
              <span className={isFounder ? "text-amber-200" : "text-orange-300"}>
                {admin.title}
              </span>
              {" · "}所有操作均由 server-side 權限檢查守門。
            </p>
          </div>
        </div>

        <section className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map((card) => (
            <Link
              key={card.title}
              href={card.href}
              className="rounded-xl border border-amber-100/12 bg-slate-950/70 p-5 transition-colors hover:border-amber-200/35 hover:bg-amber-950/10"
            >
              <p className="text-lg font-bold text-amber-50">{card.title}</p>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">{card.desc}</p>
            </Link>
          ))}
        </section>

        <section id="admin-dashboard">
          <AdminDashboardClient adminRole={admin.role} />
        </section>
      </div>
    </main>
  );
}
