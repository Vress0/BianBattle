"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type PresenceMode = "debate" | "banter";
type QueueSnapshot = {
  mode: PresenceMode;
  status: "queued";
  expiresAt: string;
};

const HEARTBEAT_MS = 25_000;
const LAST_MODE_KEY = "bianbattle_presence_mode";
const QUEUE_STATE_KEY = "bianbattle_matchmaking_queue";

function validMode(value: string | null): value is PresenceMode {
  return value === "debate" || value === "banter";
}

function modeFromPath(pathname: string): PresenceMode | null {
  if (pathname.startsWith("/rooms/banter")) return "banter";
  if (pathname.startsWith("/rooms/debate")) return "debate";
  return null;
}

function readPreferredMode(pathname: string): PresenceMode {
  const fromPath = modeFromPath(pathname);
  if (fromPath) {
    try {
      window.localStorage.setItem(LAST_MODE_KEY, fromPath);
    } catch {
      // best effort
    }
    return fromPath;
  }

  try {
    const stored = window.localStorage.getItem(LAST_MODE_KEY);
    if (validMode(stored)) return stored;
  } catch {
    // localStorage can fail; fall through to the stable default.
  }
  return "debate";
}

function readQueueSnapshot(): QueueSnapshot | null {
  try {
    const raw = window.localStorage.getItem(QUEUE_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<QueueSnapshot>;
    if (!validMode(parsed.mode ?? null) || parsed.status !== "queued" || typeof parsed.expiresAt !== "string") {
      window.localStorage.removeItem(QUEUE_STATE_KEY);
      return null;
    }
    if (new Date(parsed.expiresAt).getTime() <= Date.now()) {
      window.localStorage.removeItem(QUEUE_STATE_KEY);
      return null;
    }
    return parsed as QueueSnapshot;
  } catch {
    return null;
  }
}

function activeMatchIdFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/matches\/([^/]+)$/);
  return match?.[1] ?? null;
}

async function postLobbyPresence(mode: PresenceMode, status: "available" | "searching" | "in_match", matchId: string | null = null) {
  try {
    await fetch("/api/lobby/presence", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode, status, matchId }),
    });
  } catch {
    // Presence is best-effort; never block the page.
  }
}

export default function GlobalPresenceHeartbeat() {
  const pathname = usePathname();
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;

    async function sendHeartbeat() {
      const matchId = activeMatchIdFromPath(pathname);
      if (matchId) {
        await postLobbyPresence(readPreferredMode(pathname), "in_match", matchId);
        return;
      }

      const queue = readQueueSnapshot();
      if (queue) {
        await postLobbyPresence(queue.mode, "searching");
        return;
      }

      await postLobbyPresence(readPreferredMode(pathname), "available");
    }

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!session || cancelled) return;

      sendHeartbeat();
      intervalRef.current = setInterval(sendHeartbeat, HEARTBEAT_MS);
    });

    return () => {
      cancelled = true;
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [pathname]);

  return null;
}
