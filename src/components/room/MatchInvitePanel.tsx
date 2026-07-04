"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import AdminBadge from "@/components/admin/AdminBadge";
import UserAvatar from "@/components/user/UserAvatar";
import type { PublicAdminBadge } from "@/lib/admin-public";

interface InviteEntry {
  id: string;
  mode: string;
  inviterUserId: string;
  inviterNickname: string;
  inviterAvatarUrl?: string | null;
  adminBadge?: PublicAdminBadge | null;
  inviterMmr: number;
  inviterWins: number;
  inviterLosses: number;
  expiresAt: string;
}

interface MatchInvitePanelProps {
  mode: "debate" | "banter";
  isLoggedIn: boolean;
}

const INVITE_POLL_MS = 2000;
const MAX_VISIBLE = 3;

function secondsUntil(iso: string, nowMs: number): number {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - nowMs) / 1000));
}

export default function MatchInvitePanel({ mode, isLoggedIn }: MatchInvitePanelProps) {
  const router = useRouter();
  const isDebate = mode === "debate";

  const [invites, setInvites] = useState<InviteEntry[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [respondingId, setRespondingId] = useState<string | null>(null);
  const hasAcceptedRef = useRef(false);
  const pollInFlightRef = useRef(false);

  // Poll incoming invites
  useEffect(() => {
    if (!isLoggedIn) return;
    let stale = false;
    async function fetchInvites() {
      if (pollInFlightRef.current || hasAcceptedRef.current) return;
      pollInFlightRef.current = true;
      try {
        const res = await fetch(`/api/matchmaking/invitations?mode=${mode}`);
        if (res.ok && !stale) {
          const data = (await res.json()) as { invites?: InviteEntry[] };
          if (!stale && !hasAcceptedRef.current) setInvites(data.invites ?? []);
        }
      } catch {
        // keep last list on transient errors
      } finally {
        pollInFlightRef.current = false;
      }
    }
    fetchInvites();
    const id = setInterval(fetchInvites, INVITE_POLL_MS);
    return () => {
      stale = true;
      clearInterval(id);
    };
  }, [isLoggedIn, mode]);

  // Countdown tick (drives per-card 00:24 display + local expiry hiding)
  useEffect(() => {
    if (invites.length === 0) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [invites.length]);

  async function handleAccept(inviteId: string) {
    if (hasAcceptedRef.current) return;
    setRespondingId(inviteId);
    setError(null);
    try {
      const res = await fetch(`/api/matchmaking/invitations/${inviteId}/accept`, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { matchId?: string; error?: string };
      if (res.ok && data.matchId) {
        hasAcceptedRef.current = true;
        router.push(`/matches/${data.matchId}`);
        return;
      }
      setError(data.error ?? "邀請已失效");
      setInvites((prev) => prev.filter((i) => i.id !== inviteId));
    } catch {
      setError("接受邀請失敗，請稍後再試");
    }
    setRespondingId(null);
  }

  async function handleDecline(inviteId: string) {
    setRespondingId(inviteId);
    setError(null);
    try {
      await fetch(`/api/matchmaking/invitations/${inviteId}/decline`, { method: "POST" });
    } catch {
      // best-effort — hide locally regardless
    }
    setInvites((prev) => prev.filter((i) => i.id !== inviteId));
    setRespondingId(null);
  }

  const visible = invites.filter((i) => secondsUntil(i.expiresAt, nowMs) > 0).slice(0, MAX_VISIBLE);
  if (!isLoggedIn || visible.length === 0) return null;

  const accent = isDebate
    ? { border: "border-cyan-400/40", glow: "shadow-cyan-900/40", accept: "bg-gradient-to-r from-cyan-600 to-indigo-600 hover:brightness-110 text-white", label: "論道" }
    : { border: "border-amber-400/40", glow: "shadow-rose-900/40", accept: "bg-gradient-to-r from-amber-600 to-rose-700 hover:brightness-110 text-amber-50", label: "開嘴" };

  return (
    <div className="mb-4 space-y-2">
      {visible.map((invite) => {
        const left = secondsUntil(invite.expiresAt, nowMs);
        const busy = respondingId === invite.id;
        return (
          <div
            key={invite.id}
            className={`flex flex-col gap-3 rounded-2xl border bg-gradient-to-br from-slate-900/95 to-[#030711] p-4 shadow-lg sm:flex-row sm:items-center sm:justify-between ${accent.border} ${accent.glow}`}
          >
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.3em] text-amber-200/80">戰帖送達</p>
              <p className="serif-display mt-0.5 flex flex-wrap items-center gap-1.5 text-sm font-bold text-amber-50">
                <UserAvatar
                  avatarUrl={invite.inviterAvatarUrl}
                  nickname={invite.inviterNickname}
                  size="sm"
                  side={isDebate ? "pro" : "con"}
                />
                <span>{invite.inviterNickname}</span>
                <AdminBadge
                  role={invite.adminBadge?.role}
                  title={invite.adminBadge?.title}
                  size="xs"
                />
                <span>邀你{accent.label}</span>
              </p>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-400">
                <span className="font-mono">{invite.inviterMmr.toLocaleString()} MMR</span>
                <span className="text-slate-600">·</span>
                <span>{invite.inviterWins}勝{invite.inviterLosses}負</span>
                <span className="text-slate-600">·</span>
                <span className={`font-mono font-semibold tabular-nums ${left <= 10 ? "text-red-400" : "text-slate-300"}`}>
                  00:{String(left).padStart(2, "0")}
                </span>
              </p>
            </div>
            <div className="flex shrink-0 gap-2">
              <button
                onClick={() => handleAccept(invite.id)}
                disabled={busy}
                className={`flex-1 rounded-lg px-4 py-2 text-sm font-semibold transition-colors disabled:opacity-50 sm:flex-none ${accent.accept}`}
              >
                {busy ? "應戰中…" : "應戰"}
              </button>
              <button
                onClick={() => handleDecline(invite.id)}
                disabled={busy}
                className="flex-1 rounded-lg border border-slate-700 px-4 py-2 text-sm font-medium text-slate-300 transition-colors hover:border-slate-500 hover:bg-slate-800 hover:text-white disabled:opacity-50 sm:flex-none"
              >
                婉拒
              </button>
            </div>
          </div>
        );
      })}
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}
