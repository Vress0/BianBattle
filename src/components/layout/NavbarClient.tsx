"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import NavbarAuthSection from "./NavbarAuthSection";
import NavbarMessagesLink from "@/components/messages/NavbarMessagesLink";
import NavbarNotificationsLink from "@/components/notifications/NavbarNotificationsLink";

const NAV_LINKS = [
  { href: "/", label: "首頁" },
  { href: "/rooms/debate", label: "辯論房" },
  { href: "/rooms/banter", label: "嘴砲房" },
  { href: "/ranked", label: "排位賽" },
  { href: "/leaderboard", label: "排行榜" },
  { href: "/users/search", label: "搜尋玩家" },
];

interface NavbarClientProps {
  user: { id: string; nickname: string | null } | null;
  isAdmin: boolean;
}

function isActivePath(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

const desktopLinkClass = (active: boolean) =>
  `whitespace-nowrap rounded-lg px-3 py-1.5 text-sm transition-colors ${
    active
      ? "bg-indigo-500/15 text-indigo-300"
      : "text-slate-400 hover:bg-slate-800 hover:text-white"
  }`;

const menuItemClass = (active: boolean) =>
  `flex items-center justify-between rounded-xl border px-4 py-3 text-sm font-medium transition-colors ${
    active
      ? "border-indigo-500/50 bg-indigo-500/10 text-white shadow-[0_0_14px_-6px_rgba(99,102,241,0.8)]"
      : "border-transparent text-slate-300 hover:bg-slate-800/80 hover:text-white"
  }`;

export default function NavbarClient({ user, isAdmin }: NavbarClientProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const pathname = usePathname();
  const closeMenu = () => setMenuOpen(false);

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
    <header className="sticky top-0 z-50 border-b border-slate-800 bg-slate-950/90 backdrop-blur-sm">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3">
        <Link
          href="/"
          className="shrink-0 text-xl font-bold tracking-tight text-white transition-colors hover:text-indigo-400"
        >
          Bian<span className="text-indigo-400">Battle</span>
        </Link>

        {/* ── Desktop nav ─────────────────────────────────── */}
        <div className="hidden items-center md:flex">
          <nav className="flex items-center gap-1">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className={desktopLinkClass(isActivePath(pathname, link.href))}
              >
                {link.label}
              </Link>
            ))}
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
            {isAdmin && (
              <Link
                href="/admin"
                className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm transition-colors ${
                  isActivePath(pathname, "/admin")
                    ? "bg-amber-500/15 text-amber-300"
                    : "text-amber-400 hover:bg-amber-900/30 hover:text-amber-300"
                }`}
              >
                管理後台
              </Link>
            )}
          </nav>
          <NavbarAuthSection user={user} />
        </div>

        {/* ── Mobile hamburger ────────────────────────────── */}
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-expanded={menuOpen}
          aria-controls="mobile-nav-menu"
          aria-label={menuOpen ? "關閉選單" : "開啟選單"}
          className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-700/60 bg-slate-900/60 text-slate-300 transition-colors hover:border-slate-500 hover:text-white active:bg-slate-800 md:hidden"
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
          className="absolute inset-x-0 top-full origin-top animate-rank-in-fade border-t border-slate-800 bg-slate-950/95 shadow-xl shadow-slate-950/60 backdrop-blur-xl md:hidden"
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
            {isAdmin && (
              <Link
                href="/admin"
                onClick={closeMenu}
                className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm font-medium transition-colors ${
                  isActivePath(pathname, "/admin")
                    ? "border-amber-500/50 bg-amber-500/10 text-amber-200"
                    : "border-transparent text-amber-400 hover:bg-amber-900/30 hover:text-amber-300"
                }`}
              >
                管理後台
              </Link>
            )}

            <div className="py-2">
              <div className="border-t border-slate-800" />
            </div>

            <NavbarAuthSection user={user} variant="mobile" onNavigate={closeMenu} />
          </nav>
        </div>
      )}
    </header>
  );
}
