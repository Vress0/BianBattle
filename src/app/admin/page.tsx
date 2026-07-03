import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { getAdminRole } from "@/lib/admin";
import AdminDashboardClient from "@/components/admin/AdminDashboardClient";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);

  if (!user) redirect("/auth/login");

  const role = await getAdminRole(user.id);
  if (!role) redirect("/");

  return (
    <main className="min-h-screen bg-slate-950">
      <div className="mx-auto max-w-7xl px-4 py-8">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-white">管理後台</h1>
            <p className="mt-0.5 text-sm text-slate-400">
              身分：{role === "owner" ? "最高管理員" : role === "admin" ? "管理員" : "版主"}
            </p>
          </div>
        </div>
        <AdminDashboardClient adminRole={role} />
      </div>
    </main>
  );
}
