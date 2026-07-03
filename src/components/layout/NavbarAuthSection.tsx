"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

interface NavbarAuthSectionProps {
  user: { id: string; nickname?: string | null } | null;
  variant?: "desktop" | "mobile";
  onNavigate?: () => void;
}

export default function NavbarAuthSection({
  user,
  variant = "desktop",
  onNavigate,
}: NavbarAuthSectionProps) {
  const router = useRouter();

  async function handleLogout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/");
    router.refresh();
  }

  const displayName = user ? user.nickname ?? user.id.slice(0, 8) : null;

  if (variant === "mobile") {
    if (!user) {
      return (
        <Link
          href="/auth/login"
          onClick={onNavigate}
          className="block w-full rounded-xl bg-indigo-600 px-4 py-3 text-center text-sm font-semibold text-white transition-colors hover:bg-indigo-500"
        >
          登入 / 註冊
        </Link>
      );
    }

    return (
      <div className="space-y-1">
        <Link
          href="/profile"
          onClick={onNavigate}
          className="flex items-center justify-between gap-3 rounded-xl border border-slate-700/60 bg-slate-900/60 px-4 py-3 transition-colors hover:border-slate-500 hover:bg-slate-800"
        >
          <span className="truncate text-sm font-semibold text-white">{displayName}</span>
          <span className="shrink-0 text-xs text-slate-500">個人資料 ›</span>
        </Link>
        <button
          type="button"
          onClick={() => {
            onNavigate?.();
            void handleLogout();
          }}
          className="flex w-full items-center rounded-xl border border-transparent px-4 py-3 text-left text-sm font-medium text-slate-400 transition-colors hover:bg-slate-800/80 hover:text-white"
        >
          登出
        </button>
      </div>
    );
  }

  if (!user) {
    return (
      <Link
        href="/auth/login"
        className="ml-2 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-indigo-500"
      >
        登入
      </Link>
    );
  }

  return (
    <div className="ml-2 flex items-center gap-2">
      <Link
        href="/profile"
        className="max-w-[140px] truncate rounded-lg px-3 py-1.5 text-sm text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
      >
        {displayName}
      </Link>
      <button
        onClick={handleLogout}
        className="rounded-lg px-3 py-1.5 text-sm text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
      >
        登出
      </button>
    </div>
  );
}
