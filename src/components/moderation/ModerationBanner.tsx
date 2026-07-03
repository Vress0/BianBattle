import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";

function formatExpiry(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString("zh-TW", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default async function ModerationBanner() {
  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);
  if (!user) return null;

  const admin = createAdminClient();
  const { data } = await admin
    .from("user_moderation_status")
    .select("status, reason, banned_until")
    .eq("user_id", user.id)
    .maybeSingle();

  if (!data) return null;

  const status = data.status as string;
  if (status !== "suspended" && status !== "banned") return null;

  const bannedUntil = data.banned_until as string | null;
  if (bannedUntil && new Date(bannedUntil) < new Date()) return null;

  const reason = data.reason as string | null;
  const isBanned = status === "banned";

  return (
    <div
      className={`border-b px-4 py-3 text-sm ${
        isBanned
          ? "border-red-900/60 bg-red-950/80 text-red-200"
          : "border-amber-900/60 bg-amber-950/80 text-amber-200"
      }`}
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-start gap-x-4 gap-y-1">
        <span className="font-semibold">
          {isBanned
            ? "⛔ 你的帳號目前已被永久封鎖，無法使用大部分功能。"
            : "⚠️ 你的帳號目前已被停權，部分功能無法使用。"}
        </span>
        {reason && (
          <span className="opacity-80">
            原因：{reason}
          </span>
        )}
        {!isBanned && bannedUntil && (
          <span className="opacity-80">
            解除時間：{formatExpiry(bannedUntil)}
          </span>
        )}
      </div>
    </div>
  );
}
