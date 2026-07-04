"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import RankIcon from "@/components/brand/RankIcon";
import { getRankFromMmr } from "@/lib/rank";

type QueueState = "idle" | "queued" | "matched";

interface QuickMatchPanelProps {
  mode: "debate" | "banter";
  isLoggedIn: boolean;
  myMmr: number | null;
  onCreateRoom: () => void;
}

const STATUS_POLL_MS = 2000;
const PRESENCE_HEARTBEAT_MS = 10_000;
const QUEUE_TTL_MS = 5 * 60_000;
const LAST_MODE_KEY = "bianbattle_presence_mode";
const QUEUE_STATE_KEY = "bianbattle_matchmaking_queue";

function fmtElapsed(seconds: number): string {
  const s = Math.max(0, seconds);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

async function postPresence(mode: string, status: string, matchId: string | null = null) {
  try {
    await fetch("/api/lobby/presence", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode, status, matchId }),
    });
  } catch {
    // heartbeat is best-effort
  }
}

function rememberPresenceMode(mode: "debate" | "banter") {
  try {
    window.localStorage.setItem(LAST_MODE_KEY, mode);
  } catch {
    // best effort
  }
}

function rememberQueuedPresence(mode: "debate" | "banter", queuedAtIso?: string | null) {
  try {
    const queuedAtMs = queuedAtIso ? new Date(queuedAtIso).getTime() : Date.now();
    window.localStorage.setItem(
      QUEUE_STATE_KEY,
      JSON.stringify({
        mode,
        status: "queued",
        expiresAt: new Date(queuedAtMs + QUEUE_TTL_MS).toISOString(),
      })
    );
    rememberPresenceMode(mode);
  } catch {
    // best effort
  }
}

function clearQueuedPresence() {
  try {
    window.localStorage.removeItem(QUEUE_STATE_KEY);
  } catch {
    // best effort
  }
}

export default function QuickMatchPanel({ mode, isLoggedIn, myMmr, onCreateRoom }: QuickMatchPanelProps) {
  const router = useRouter();
  const isDebate = mode === "debate";

  const [queueState, setQueueState] = useState<QueueState>("idle");
  const [queuedAtMs, setQueuedAtMs] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [invitedCount, setInvitedCount] = useState(0);
  const [pendingInvites, setPendingInvites] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const requestInFlightRef = useRef(false);
  // Matched navigation must fire exactly once — consumed_at guards the server
  // side, this ref guards the client side.
  const hasRedirectedRef = useRef(false);
  const queueStateRef = useRef<QueueState>("idle");

  useEffect(() => {
    rememberPresenceMode(mode);
  }, [mode]);

  // Keep the heartbeat's view of queue state fresh without re-arming its timer
  useEffect(() => {
    queueStateRef.current = queueState;
  }, [queueState]);

  const goToMatch = useCallback(
    (matchId: string) => {
      if (hasRedirectedRef.current) return;
      hasRedirectedRef.current = true;
      clearQueuedPresence();
      setQueueState("matched");
      postPresence(mode, "in_match", matchId);
      router.push(`/matches/${matchId}`);
    },
    [router, mode]
  );

  // Restore queue state on mount, then report presence matching that state.
  useEffect(() => {
    if (!isLoggedIn) return;
    let stale = false;
    (async () => {
      let presenceStatus = "available";
      try {
        const res = await fetch(`/api/matchmaking/status?mode=${mode}`);
        if (res.ok && !stale) {
          const data = (await res.json()) as {
            status?: string;
            matchId?: string;
            queuedAt?: string;
            invitedCount?: number;
            pendingInvites?: number;
          };
          if (data.status === "matched" && data.matchId) {
            goToMatch(data.matchId);
            return;
          }
          if (data.status === "queued" || data.status === "inviting") {
            setQueueState("queued");
            setQueuedAtMs(data.queuedAt ? new Date(data.queuedAt).getTime() : Date.now());
            setInvitedCount(data.invitedCount ?? 0);
            setPendingInvites(data.pendingInvites ?? 0);
            rememberQueuedPresence(mode, data.queuedAt);
            presenceStatus = "searching";
          }
        }
      } catch {
        // stay idle
      }
      if (!stale) postPresence(mode, presenceStatus);
    })();
    return () => {
      stale = true;
    };
  }, [isLoggedIn, mode, goToMatch]);

  // Presence heartbeat every 10s — invitable while idle, searching while queued
  useEffect(() => {
    if (!isLoggedIn) return;
    const id = setInterval(() => {
      const state = queueStateRef.current;
      if (state === "matched") return;
      postPresence(mode, state === "queued" ? "searching" : "available");
    }, PRESENCE_HEARTBEAT_MS);
    return () => clearInterval(id);
  }, [isLoggedIn, mode]);

  // Elapsed-time ticker while queued
  useEffect(() => {
    if (queueState !== "queued" || queuedAtMs === null) return;
    const id = setInterval(() => {
      setElapsed(Math.floor((Date.now() - queuedAtMs) / 1000));
    }, 500);
    return () => clearInterval(id);
  }, [queueState, queuedAtMs]);

  // Status poll while queued. Not cancelled on unmount — the ticket stays
  // alive; coming back to the lobby restores it.
  useEffect(() => {
    if (queueState !== "queued") return;
    const id = setInterval(async () => {
      if (requestInFlightRef.current) return;
      requestInFlightRef.current = true;
      try {
        const res = await fetch(`/api/matchmaking/status?mode=${mode}`);
        if (res.ok) {
          const data = (await res.json()) as {
            status?: string;
            matchId?: string;
            expired?: boolean;
            invitedCount?: number;
            pendingInvites?: number;
          };
          if (data.status === "matched" && data.matchId) {
            goToMatch(data.matchId);
          } else if (data.status === "queued" || data.status === "inviting") {
            setInvitedCount(data.invitedCount ?? 0);
            setPendingInvites(data.pendingInvites ?? 0);
          } else if (data.status === "idle") {
            setQueueState("idle");
            clearQueuedPresence();
            setNotice("戰帖無人應，暫未尋得論敵，請再試一次。");
            postPresence(mode, "available");
          }
        }
      } catch {
        // transient network error — keep polling
      } finally {
        requestInFlightRef.current = false;
      }
    }, STATUS_POLL_MS);
    return () => clearInterval(id);
  }, [queueState, mode, goToMatch]);

  async function handleJoin() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/matchmaking/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        status?: string;
        queuedAt?: string;
        invitedCount?: number;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "加入匹配失敗，請稍後再試");
      } else {
        setQueueState("queued");
        setQueuedAtMs(data.queuedAt ? new Date(data.queuedAt).getTime() : Date.now());
        setElapsed(0);
        setInvitedCount(data.invitedCount ?? 0);
        setPendingInvites(data.invitedCount ?? 0);
        rememberQueuedPresence(mode, data.queuedAt);
      }
    } catch {
      setError("加入匹配失敗，請稍後再試");
    }
    setBusy(false);
  }

  async function handleCancel() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/matchmaking/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode }),
      });
      if (res.ok) {
        setQueueState("idle");
        setQueuedAtMs(null);
        setInvitedCount(0);
        setPendingInvites(0);
        setNotice(null);
        clearQueuedPresence();
      } else {
        setError("取消失敗，請稍後再試");
      }
    } catch {
      setError("取消失敗，請稍後再試");
    }
    setBusy(false);
  }

  const rank = myMmr !== null ? getRankFromMmr(myMmr, mode) : null;

  const accent = isDebate
    ? {
        big: "bg-gradient-to-r from-cyan-600 to-indigo-600 shadow-cyan-950/50 hover:shadow-cyan-900/50",
        text: "text-cyan-300",
        border: "border-cyan-900/50",
        glow: "shadow-cyan-950/40",
        ring: "ring-cyan-500/30",
        dot: "bg-cyan-300",
      }
    : {
        big: "bg-gradient-to-r from-amber-600 to-rose-700 shadow-rose-950/50 hover:shadow-rose-900/50",
        text: "text-amber-300",
        border: "border-amber-900/50",
        glow: "shadow-rose-950/40",
        ring: "ring-amber-500/30",
        dot: "bg-amber-300",
      };

  return (
    <div className={`scroll-card rounded-2xl p-5 shadow-xl ${accent.glow}`}>
      <p className={`text-xs font-semibold uppercase tracking-[0.25em] ${accent.text}`}>發出戰帖・QUICK MATCH</p>
      <h2 className="serif-display mt-1 text-lg font-bold text-amber-50">快速匹配</h2>

      {/* My summary */}
      {isLoggedIn && rank && myMmr !== null && (
        <div className="mt-4 flex items-center gap-3 rounded-xl border border-amber-100/12 bg-[#0a1020]/75 px-3.5 py-2.5">
          <RankIcon mode={mode} rankTitle={rank.title} size="md" />
          <div className="min-w-0">
            <p className={`truncate text-sm font-bold ${rank.textClass}`}>{rank.title}</p>
            <p className="font-mono text-xs text-slate-400">{myMmr.toLocaleString()} MMR</p>
          </div>
        </div>
      )}

      {/* State area */}
      <div className="mt-4">
        {!isLoggedIn ? (
          <div className="space-y-3">
            <p className="text-sm text-slate-400">登入後即可快速匹配對手。</p>
            <Link
              href="/auth/login"
              className={`block w-full rounded-xl px-5 py-3.5 text-center text-base font-bold text-white shadow-lg transition-all hover:brightness-110 active:scale-95 ${accent.big}`}
            >
              登入後開始匹配
            </Link>
          </div>
        ) : queueState === "matched" ? (
          <div className="rounded-xl border border-green-800/60 bg-green-950/30 px-4 py-3.5 text-center">
            <p className="text-sm font-semibold text-green-400">論敵已應戰，正在進入擂台…</p>
          </div>
        ) : queueState === "queued" ? (
          <div className="space-y-3">
            <div className={`rounded-xl border border-amber-100/15 bg-[#0a1020]/80 px-4 py-3.5 text-center ring-2 ${accent.ring}`}>
              <p className="flex items-center justify-center gap-2 text-sm font-semibold text-white">
                戰帖已發出，邀請同境界論敵…
                <span className="flex items-center gap-1">
                  <span className={`h-1.5 w-1.5 animate-bounce rounded-full [animation-delay:-0.3s] ${accent.dot}`} />
                  <span className={`h-1.5 w-1.5 animate-bounce rounded-full [animation-delay:-0.15s] ${accent.dot}`} />
                  <span className={`h-1.5 w-1.5 animate-bounce rounded-full ${accent.dot}`} />
                </span>
              </p>
              <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-white">{fmtElapsed(elapsed)}</p>
              <p className="mt-1 text-xs text-slate-400">
                {invitedCount > 0
                  ? `已送出 ${invitedCount} 張戰帖${pendingInvites > 0 ? "・等待論敵應戰" : ""}`
                  : "正在尋找可邀請的玩家…"}
              </p>
              {elapsed >= 10 && (
                <p className="mt-1 animate-pulse text-xs text-slate-500">正在擴大搜尋範圍…</p>
              )}
            </div>
            <button
              onClick={handleCancel}
              disabled={busy}
              className="w-full rounded-xl border border-amber-100/15 px-4 py-2.5 text-sm font-semibold text-slate-300 transition-colors hover:border-amber-100/35 hover:bg-amber-100/[0.04] hover:text-amber-50 disabled:opacity-50"
            >
              取消匹配
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <button
              onClick={handleJoin}
              disabled={busy}
              className={`w-full rounded-xl px-5 py-3.5 text-base font-bold text-white shadow-lg transition-all hover:brightness-110 active:scale-95 disabled:opacity-50 ${accent.big}`}
            >
              ⚡ {isDebate ? "極速匹配辯論" : "極速匹配嘴砲"}
            </button>
            <p className="text-center text-xs text-slate-500">系統會自動邀請與你境界相近的論敵</p>
          </div>
        )}
      </div>

      {notice && <p className="mt-2 text-xs text-amber-400">{notice}</p>}
      {error && <p className="mt-2 text-xs text-red-400">{error}</p>}

      {/* Secondary lobby actions */}
      <div className="mt-4 grid grid-cols-2 gap-2 border-t border-amber-100/10 pt-4">
        <a
          href="#lobby-room-list"
          className="rounded-lg border border-amber-100/15 px-3 py-2 text-center text-sm font-medium text-slate-300 transition-colors hover:border-amber-100/35 hover:bg-amber-100/[0.04] hover:text-amber-50"
        >
          選場
        </a>
        <button
          onClick={onCreateRoom}
          className="rounded-lg border border-amber-100/15 px-3 py-2 text-sm font-medium text-slate-300 transition-colors hover:border-amber-100/35 hover:bg-amber-100/[0.04] hover:text-amber-50"
        >
          建立房間
        </button>
        <button
          disabled
          title="即將開放"
          className="col-span-2 cursor-not-allowed rounded-lg border border-amber-100/10 px-3 py-2 text-sm font-medium text-slate-600"
        >
          {isDebate ? "AI 練習" : "人機嘴砲"}（即將開放）
        </button>
      </div>
    </div>
  );
}
