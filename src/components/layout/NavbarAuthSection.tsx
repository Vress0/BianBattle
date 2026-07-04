"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import UserAvatar from "@/components/user/UserAvatar";

interface NavbarAuthSectionProps {
  user: { id: string; nickname?: string | null; avatarUrl?: string | null } | null;
  variant?: "desktop" | "mobile";
  onNavigate?: () => void;
}

export default function NavbarAuthSection({
  user,
  variant = "desktop",
  onNavigate,
}: NavbarAuthSectionProps) {
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  async function handleLogout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/");
    router.refresh();
  }

  // Close the desktop dropdown on outside click / Escape
  useEffect(() => {
    if (!menuOpen) return;
    function onPointerDown(e: MouseEvent | TouchEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  // Never email — nickname or the first 8 chars of the user id only.
  const displayName = user ? user.nickname ?? user.id.slice(0, 8) : null;

  if (variant === "mobile") {
    if (!user) {
      return (
        <Link
          href="/auth/login"
          onClick={onNavigate}
          className="ink-button block w-full rounded-xl px-4 py-3 text-center text-sm font-semibold transition-all"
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
          className="flex items-center justify-between gap-3 rounded-xl border border-amber-100/15 bg-[#0a1020]/75 px-4 py-3 transition-colors hover:border-amber-100/30 hover:bg-amber-100/[0.04]"
        >
          <span className="flex min-w-0 items-center gap-2">
            <UserAvatar avatarUrl={user.avatarUrl} nickname={displayName} size="sm" />
            <span className="truncate text-sm font-semibold text-white">{displayName}</span>
          </span>
          <span className="shrink-0 text-xs text-slate-500">個人資料 ›</span>
        </Link>
        <button
          type="button"
          onClick={() => {
            onNavigate?.();
            void handleLogout();
          }}
          className="flex w-full items-center rounded-xl border border-transparent px-4 py-3 text-left text-sm font-medium text-slate-400 transition-colors hover:bg-amber-100/[0.04] hover:text-amber-50"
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
        className="ml-2 rounded-lg border border-cyan-300/30 bg-cyan-400/10 px-3 py-1.5 text-sm font-medium text-cyan-100 transition-colors hover:border-cyan-200/50 hover:bg-cyan-300/15"
      >
        登入
      </Link>
    );
  }

  const menuItemClass =
    "block w-full rounded-lg px-3 py-2 text-left text-sm text-slate-300 transition-colors hover:bg-amber-100/[0.06] hover:text-amber-50";

  return (
    <div ref={menuRef} className="relative ml-2">
      {/* User chip */}
      <button
        type="button"
        onClick={() => setMenuOpen((v) => !v)}
        aria-expanded={menuOpen}
        aria-haspopup="menu"
        className={`flex items-center gap-2 rounded-full border py-1 pl-1 pr-2.5 transition-colors ${
          menuOpen
            ? "border-amber-200/40 bg-amber-100/[0.06]"
            : "border-amber-100/12 bg-[#0a1020]/75 hover:border-amber-200/30"
        }`}
      >
        <UserAvatar avatarUrl={user.avatarUrl} nickname={displayName} size="sm" />
        <span className="max-w-[120px] truncate text-sm font-medium text-slate-200">{displayName}</span>
        <svg
          viewBox="0 0 20 20"
          fill="currentColor"
          aria-hidden="true"
          className={`h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform duration-200 ${menuOpen ? "rotate-180" : ""}`}
        >
          <path
            fillRule="evenodd"
            d="M5.23 7.21a.75.75 0 011.06.02L10 11.06l3.71-3.83a.75.75 0 111.08 1.04l-4.25 4.39a.75.75 0 01-1.08 0L5.21 8.27a.75.75 0 01.02-1.06z"
            clipRule="evenodd"
          />
        </svg>
      </button>

      {/* Dropdown */}
      {menuOpen && (
        <div
          role="menu"
          className="absolute right-0 top-full z-50 mt-2 w-52 rounded-xl border border-amber-100/15 bg-[#0b1120]/95 p-1.5 shadow-xl shadow-slate-950/60 backdrop-blur-xl"
        >
          <Link href="/profile" role="menuitem" onClick={() => setMenuOpen(false)} className={menuItemClass}>
            個人資料
          </Link>
          <button
            type="button"
            role="menuitem"
            disabled
            title="即將開放"
            className="block w-full cursor-not-allowed rounded-lg px-3 py-2 text-left text-sm text-slate-600"
          >
            設定（即將開放）
          </button>
          <div className="my-1.5 border-t border-amber-100/10" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              void handleLogout();
            }}
            className="block w-full rounded-lg px-3 py-2 text-left text-sm text-red-400 transition-colors hover:bg-red-500/10 hover:text-red-300"
          >
            登出
          </button>
        </div>
      )}
    </div>
  );
}
