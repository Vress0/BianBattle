"use client";

import Link from "next/link";
import { useNotificationsCount } from "@/hooks/useNotificationsCount";

interface NavbarNotificationsLinkProps {
  variant?: "navbar" | "menu";
  active?: boolean;
  onNavigate?: () => void;
}

export default function NavbarNotificationsLink({
  variant = "navbar",
  active = false,
  onNavigate,
}: NavbarNotificationsLinkProps) {
  const count = useNotificationsCount();
  const badge = count > 99 ? "99+" : count;

  if (variant === "menu") {
    return (
      <Link
        href="/notifications"
        onClick={onNavigate}
        className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm font-medium transition-colors ${
          active
            ? "border-amber-200/35 bg-amber-100/[0.06] text-amber-50 shadow-[0_0_14px_-7px_rgba(254,243,199,0.5)]"
            : "border-transparent text-slate-300 hover:bg-amber-100/[0.05] hover:text-amber-50"
        }`}
      >
        通知
        {count > 0 && (
          <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1.5 text-[11px] font-bold text-white">
            {badge}
          </span>
        )}
      </Link>
    );
  }

  return (
    <Link
      href="/notifications"
      className={`relative whitespace-nowrap rounded-full border px-3 py-1.5 text-sm transition-colors ${
        active
          ? "border-amber-200/30 bg-amber-100/[0.06] text-amber-50 shadow-[0_0_12px_-6px_rgba(254,243,199,0.55)]"
          : "border-transparent text-slate-400 hover:bg-white/5 hover:text-white"
      }`}
    >
      通知
      {count > 0 && (
        <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
          {badge}
        </span>
      )}
    </Link>
  );
}
