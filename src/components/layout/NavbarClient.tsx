"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import NavbarAuthSection from "./NavbarAuthSection";
import NavbarMessagesLink from "@/components/messages/NavbarMessagesLink";
import NavbarNotificationsLink from "@/components/notifications/NavbarNotificationsLink";
import MotionToggle from "@/components/ui/MotionToggle";
import AdminBadge from "@/components/admin/AdminBadge";
import BrandLogo from "@/components/brand/BrandLogo";

const NAV_LINKS = [
  { href: "/", label: "首頁" },
  { href: "/rooms/debate", label: "辯論房" },
  { href: "/rooms/banter", label: "嘴砲房" },
  { href: "/ranked", label: "排位賽" },
  { href: "/leaderboard", label: "排行榜" },
  { href: "/users/search", label: "搜尋玩家" },
];

interface NavbarClientProps {
  user: { id: string; nickname: string | null; avatarUrl: string | null } | null;
  admin: { role: "founder" | "admin"; title: "太祖" | "始皇" | "諸侯" } | null;
}

function isActivePath(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

// 玉牌點亮 — hairline gold edge + faint ink-gold wash when active, no heavy frame
const desktopLinkClass = (active: boolean) =>
  `whitespace-nowrap rounded-full border px-3 py-1.5 text-sm transition-colors ${
    active
      ? "border-amber-200/30 bg-amber-100/[0.06] text-amber-50 shadow-[0_0_12px_-6px_rgba(254,243,199,0.55)]"
      : "border-transparent text-slate-400 hover:bg-white/5 hover:text-white"
  }`;

const menuItemClass = (active: boolean) =>
  `flex items-center justify-between rounded-xl border px-4 py-3 text-sm font-medium transition-colors ${
    active
      ? "border-amber-200/35 bg-amber-100/[0.06] text-amber-50 shadow-[0_0_14px_-7px_rgba(254,243,199,0.5)]"
      : "border-transparent text-slate-300 hover:bg-amber-100/[0.05] hover:text-amber-50"
  }`;

export default function NavbarClient({ user, admin }: NavbarClientProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const pathname = usePathname();
  const closeMenu = () => setMenuOpen(false);
  const adminLabel = admin?.role === "founder" ? "太祖御令" : "諸侯府";

  // Close the mobile menu on any route change — state adjustment during
  // render (React's recommended alternative to a setState-in-effect).
  const [lastPathname, setLastPathname] = useState(pathname);
  if (lastPathname !== pathname) {
    setLastPathname(pathname);
    setMenuOpen(false);
  }

  // Close on Escape while open.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  return (
    <header className="sticky top-0 z-50 border-b border-amber-100/10 bg-[#030711]/90 backdrop-blur-sm">
      <div className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-3">
        {/* ── Zone 1: brand ───────────────────────────────── */}
        <Link
          href="/"
          aria-label="BianBattle 首頁"
          className="shrink-0 transition-opacity hover:opacity-85"
        >
          <BrandLogo />
        </Link>

        {/* ── Zone 2: primary nav (centered) ──────────────── */}
        <nav className="hidden min-w-0 flex-1 items-center justify-center gap-1 xl:flex">
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={desktopLinkClass(isActivePath(pathname, link.href))}
            >
              {link.label}
            </Link>
          ))}
        </nav>

        {/* ── Zone 3: social / admin / user ───────────────── */}
        <div className="hidden shrink-0 items-center gap-1 xl:flex">
          {user && (
            <Link
              href="/friends"
              className={desktopLinkClass(isActivePath(pathname, "/friends"))}
            >
              好友
            </Link>
          )}
          {user && <NavbarMessagesLink active={isActivePath(pathname, "/messages")} />}
          {user && <NavbarNotificationsLink active={isActivePath(pathname, "/notifications")} />}
          {admin && (
            <Link
              href="/admin"
              title={adminLabel}
              className={`inline-flex items-center gap-2 whitespace-nowrap rounded-full border px-2.5 py-1 text-sm transition-colors ${
                isActivePath(pathname, "/admin")
                  ? admin.role === "founder"
                    ? "border-amber-300/50 bg-amber-500/15 text-amber-100 shadow-[0_0_18px_-8px_rgba(251,191,36,0.8)]"
                    : "border-orange-300/45 bg-orange-500/15 text-orange-100"
                  : admin.role === "founder"
                    ? "border-amber-400/25 bg-amber-500/10 text-amber-200 hover:bg-amber-500/15"
                    : "border-orange-400/25 bg-orange-500/10 text-orange-300 hover:bg-orange-500/15"
              }`}
            >
              <AdminBadge role={admin.role} title={admin.title} size="xs" />
            </Link>
          )}
          <MotionToggle />
          <NavbarAuthSection user={user} />
        </div>

        {/* ── Mobile hamburger ────────────────────────────── */}
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-expanded={menuOpen}
          aria-controls="mobile-nav-menu"
          aria-label={menuOpen ? "關閉選單" : "開啟選單"}
          className="ml-auto flex h-10 w-10 items-center justify-center rounded-lg border border-amber-100/15 bg-[#0a1020]/75 text-slate-300 transition-colors hover:border-amber-100/35 hover:text-amber-50 active:bg-amber-100/[0.06] xl:hidden"
        >
          <svg
            viewBox="0 0 24 24"
            className="h-5 w-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            {menuOpen ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
          </svg>
        </button>
      </div>

      {/* ── Mobile dropdown menu ──────────────────────────── */}
      {menuOpen && (
        <div
          id="mobile-nav-menu"
          className="absolute inset-x-0 top-full origin-top animate-rank-in-fade border-t border-amber-100/10 bg-[#030711]/95 shadow-xl shadow-slate-950/60 backdrop-blur-xl xl:hidden"
        >
          <nav className="max-h-[calc(100vh-72px)] space-y-1 overflow-y-auto px-4 py-4">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                onClick={closeMenu}
                className={menuItemClass(isActivePath(pathname, link.href))}
              >
                {link.label}
              </Link>
            ))}
            {user && (
              <Link
                href="/friends"
                onClick={closeMenu}
                className={menuItemClass(isActivePath(pathname, "/friends"))}
              >
                好友
              </Link>
            )}
            {user && (
              <NavbarMessagesLink
                variant="menu"
                active={isActivePath(pathname, "/messages")}
                onNavigate={closeMenu}
              />
            )}
            {user && (
              <NavbarNotificationsLink
                variant="menu"
                active={isActivePath(pathname, "/notifications")}
                onNavigate={closeMenu}
              />
            )}
            <MotionToggle variant="menu" />
            {admin && (
              <Link
                href="/admin"
                onClick={closeMenu}
                className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm font-medium transition-colors ${
                  isActivePath(pathname, "/admin")
                    ? admin.role === "founder"
                      ? "border-amber-500/50 bg-amber-500/10 text-amber-200"
                      : "border-orange-500/50 bg-orange-500/10 text-orange-200"
                    : admin.role === "founder"
                      ? "border-transparent text-amber-300 hover:bg-amber-900/30 hover:text-amber-200"
                      : "border-transparent text-orange-300 hover:bg-orange-900/30 hover:text-orange-200"
                }`}
              >
                <span>{adminLabel}</span>
                <AdminBadge role={admin.role} title={admin.title} size="xs" />
              </Link>
            )}

            <div className="py-2">
              <div className="border-t border-amber-100/10" />
            </div>

            <NavbarAuthSection user={user} variant="mobile" onNavigate={closeMenu} />
          </nav>
        </div>
      )}
    </header>
  );
}
