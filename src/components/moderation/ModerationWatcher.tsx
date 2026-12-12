"use client";

import { useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";

// Pages from which a newly-suspended user should be kicked in real time.
// Mirrors the protected-path list in middleware.ts.
const WATCHED_PREFIXES = [
  "/profile",
  "/friends",
  "/messages",
  "/notifications",
  "/admin",
  "/ranked",
  "/rooms",
  "/practice",
];

function isWatchedPath(pathname: string): boolean {
  if (/^\/matches\/[^/]/.test(pathname) && !/^\/matches\/[^/]+\/result/.test(pathname)) {
    return true;
  }
  return WATCHED_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + "/"));
}

export default function ModerationWatcher() {
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!isWatchedPath(pathname)) return;

    async function check() {
      try {
        const res = await fetch("/api/moderation/me", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { isRestricted?: boolean };
        if (data.isRestricted) {
          router.replace("/account/suspended");
        }
      } catch {
        // silently ignore — network errors should not disrupt UX
      }
    }

    void check();
    const id = setInterval(() => void check(), 30_000);
    return () => clearInterval(id);
  }, [pathname, router]);

  return null;
}
