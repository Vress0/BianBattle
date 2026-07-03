import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { getUserModerationDetails } from "@/lib/moderation";
import ForcedLogoutButton from "@/components/moderation/ForcedLogoutButton";

export const dynamic = "force-dynamic";

function formatExpiry(iso: string): string {
  return new Date(iso).toLocaleString("zh-TW", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default async function AccountSuspendedPage() {
  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);

  if (!user) {
    redirect("/auth/login");
  }

  const details = await getUserModerationDetails(user.id);
  const isRestricted = details.status === "suspended" || details.status === "banned";

  if (!isRestricted) {
    redirect("/");
  }

  const isBanned = details.status === "banned";

  return (
    <main className="flex min-h-[80vh] items-center justify-center px-4">
      <div className="w-full max-w-md">
        <div
          className={`rounded-2xl border p-8 text-center ${
            isBanned
              ? "border-red-900/60 bg-red-950/30"
              : "border-amber-900/60 bg-amber-950/30"
          }`}
        >
          <div className="mb-4 text-5xl">{isBanned ? "⛔" : "⚠️"}</div>

          <h1 className="text-xl font-bold text-white">
            {isBanned ? "帳號已被封鎖" : "帳號已被停權"}
          </h1>

          <p className={`mt-2 text-sm ${isBanned ? "text-red-300" : "text-amber-300"}`}>
            {isBanned
              ? "此帳號已被永久封鎖，無法使用任何功能。"
              : "此帳號目前處於停權狀態，部分功能已被停用。"}
          </p>

          {details.reason && (
            <div className="mt-5 rounded-xl border border-slate-700 bg-slate-800/60 px-4 py-3 text-left">
              <p className="text-xs font-medium text-slate-500">停權原因</p>
              <p className="mt-1 text-sm text-slate-200">{details.reason}</p>
            </div>
          )}

          {!isBanned && details.bannedUntil && (
            <div className="mt-3 rounded-xl border border-slate-700 bg-slate-800/60 px-4 py-3 text-left">
              <p className="text-xs font-medium text-slate-500">解除時間</p>
              <p className="mt-1 text-sm text-slate-200">{formatExpiry(details.bannedUntil)}</p>
            </div>
          )}

          {isBanned && (
            <p className="mt-4 text-xs text-slate-500">
              如有疑問，請透過官方管道聯絡管理員。
            </p>
          )}

          <div className="mt-8 flex flex-col items-center gap-3">
            <ForcedLogoutButton />
            <a
              href="/account/suspended"
              className="text-xs text-slate-600 underline underline-offset-2 hover:text-slate-400"
            >
              重新整理（確認停權是否解除）
            </a>
          </div>
        </div>
      </div>
    </main>
  );
}
