"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import AdminBadge from "@/components/admin/AdminBadge";
import UserAvatar from "@/components/user/UserAvatar";
import { createClient } from "@/lib/supabase/client";
import type { PublicAdminBadge } from "@/lib/admin-public";

interface GlobalInviteEntry {
  id: string;
  mode: "debate" | "banter";
  format: string;
  status: string;
  expiresAt: string;
  expires_at?: string;
  inviterUserId: string;
  inviter_user_id?: string;
  inviterNickname: string;
  inviterAvatarUrl?: string | null;
  inviterAdminBadge?: PublicAdminBadge | null;
  adminBadge?: PublicAdminBadge | null;
  inviterMmr: number;
  inviterWins: number;
  inviterLosses: number;
  matchedMatchId?: string | null;
  matched_match_id?: string | null;
  isRated?: boolean;
}

const INVITE_POLL_MS = 2500;
const SNOOZE_MS = 15_000;

function secondsUntil(iso: string, nowMs: number): number {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - nowMs) / 1000));
}

function snoozeKey(inviteId: string): string {
  return `bianbattle_invite_dismissed_${inviteId}`;
}

function isInviteSnoozed(inviteId: string): boolean {
  try {
    const value = window.sessionStorage.getItem(snoozeKey(inviteId));
    if (!value) return false;
    const untilMs = Number(value);
    if (Number.isFinite(untilMs) && untilMs > Date.now()) return true;
    window.sessionStorage.removeItem(snoozeKey(inviteId));
  } catch {
    // sessionStorage can fail in private modes; simply allow the modal.
  }
  return false;
}

function snoozeInvite(inviteId: string) {
  try {
    window.sessionStorage.setItem(snoozeKey(inviteId), String(Date.now() + SNOOZE_MS));
  } catch {
    // best effort
  }
}

function unsnoozeInvite(inviteId: string) {
  try {
    window.sessionStorage.removeItem(snoozeKey(inviteId));
  } catch {
    // best effort
  }
}

function modeLabel(mode: "debate" | "banter"): string {
  return mode === "debate" ? "論道戰帖" : "修嘴戰帖";
}

export default function GlobalInviteListener() {
  const router = useRouter();
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [invites, setInvites] = useState<GlobalInviteEntry[]>([]);
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(() => new Set());
  const [activeInviteId, setActiveInviteId] = useState<string | null>(null);
  const [respondingId, setRespondingId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const pollInFlightRef = useRef(false);

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (cancelled) return;
      setIsLoggedIn(!!session?.user);
      setAuthReady(true);
    });

    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setIsLoggedIn(!!session?.user);
      setAuthReady(true);
      if (!session?.user) {
        setInvites([]);
        setActiveInviteId(null);
        setRespondingId(null);
      }
    });

    return () => {
      cancelled = true;
      data.subscription.unsubscribe();
    };
  }, []);

  const hideInvite = useCallback((inviteId: string) => {
    setHiddenIds((prev) => {
      const next = new Set(prev);
      next.add(inviteId);
      return next;
    });
    setInvites((prev) => prev.filter((invite) => invite.id !== inviteId));
    setActiveInviteId((prev) => (prev === inviteId ? null : prev));
  }, []);

  const fetchInvites = useCallback(async () => {
    if (pollInFlightRef.current) return;
    pollInFlightRef.current = true;
    try {
      const res = await fetch("/api/matchmaking/invitations", { cache: "no-store" });
      if (res.status === 401) {
        setIsLoggedIn(false);
        setInvites([]);
        setActiveInviteId(null);
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as { invites?: GlobalInviteEntry[] };
      setInvites((data.invites ?? []).filter((invite) => invite.status === "pending"));
    } catch {
      // transient network issue; keep the last visible invite.
    } finally {
      pollInFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (!authReady || !isLoggedIn) return;
    const firstFetchId = window.setTimeout(fetchInvites, 0);
    const id = window.setInterval(fetchInvites, INVITE_POLL_MS);
    return () => {
      window.clearTimeout(firstFetchId);
      window.clearInterval(id);
    };
  }, [authReady, fetchInvites, isLoggedIn]);

  useEffect(() => {
    if (!isLoggedIn || invites.length === 0) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [invites.length, isLoggedIn]);

  const visibleInvites = useMemo(
    () =>
      invites
        .filter((invite) => !hiddenIds.has(invite.id))
        .filter((invite) => secondsUntil(invite.expiresAt, nowMs) > 0)
        .sort((a, b) => new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime()),
    [hiddenIds, invites, nowMs]
  );

  const activeInvite = activeInviteId
    ? (visibleInvites.find((invite) => invite.id === activeInviteId) ?? null)
    : null;

  useEffect(() => {
    if (!activeInviteId || activeInvite) return;
    const id = window.setTimeout(() => setActiveInviteId(null), 0);
    return () => window.clearTimeout(id);
  }, [activeInvite, activeInviteId]);

  useEffect(() => {
    if (!isLoggedIn || activeInviteId || respondingId || visibleInvites.length === 0) return;
    const nextInvite = visibleInvites[0];
    if (!nextInvite || isInviteSnoozed(nextInvite.id)) return;
    const id = window.setTimeout(() => {
      if (!isInviteSnoozed(nextInvite.id)) {
        setError(null);
        setActiveInviteId(nextInvite.id);
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, [activeInviteId, isLoggedIn, respondingId, visibleInvites]);

  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(null), 3000);
    return () => window.clearTimeout(id);
  }, [notice]);

  async function handleAccept(invite: GlobalInviteEntry) {
    if (respondingId) return;
    setRespondingId(invite.id);
    setError(null);
    try {
      const res = await fetch(`/api/matchmaking/invitations/${invite.id}/accept`, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as {
        matchId?: string;
        matched_match_id?: string;
        error?: string;
      };
      const matchId = data.matchId ?? data.matched_match_id;
      if (res.ok && matchId) {
        hideInvite(invite.id);
        router.push(`/matches/${matchId}`);
        return;
      }
      setError(data.error ?? "戰帖已失效，請稍後再試。");
    } catch {
      setError("應戰失敗，請稍後再試。");
    } finally {
      setRespondingId(null);
    }
  }

  async function handleDecline(invite: GlobalInviteEntry) {
    if (respondingId) return;
    setRespondingId(invite.id);
    setError(null);
    try {
      const res = await fetch(`/api/matchmaking/invitations/${invite.id}/decline`, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "婉拒失敗，請稍後再試。");
        return;
      }
      hideInvite(invite.id);
      setNotice("已婉拒戰帖");
    } catch {
      setError("婉拒失敗，請稍後再試。");
    } finally {
      setRespondingId(null);
    }
  }

  function handleLater(invite: GlobalInviteEntry) {
    snoozeInvite(invite.id);
    setActiveInviteId(null);
    setError(null);
    setNotice("戰帖已暫收，稍後提醒你");
  }

  if (!authReady || !isLoggedIn) return null;

  const floatingCount = visibleInvites.length;
  const activeLeft = activeInvite ? secondsUntil(activeInvite.expiresAt, nowMs) : 0;
  const activeBusy = activeInvite ? respondingId === activeInvite.id : false;
  const activeAdminBadge = activeInvite?.inviterAdminBadge ?? activeInvite?.adminBadge ?? null;

  return (
    <>
      {activeInvite && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center overflow-y-auto bg-[#020611]/82 px-3 py-5 backdrop-blur-md">
          <div className="relative w-full max-w-[calc(100vw-24px)] overflow-hidden rounded-2xl border border-amber-200/25 bg-[#08111f] shadow-2xl shadow-black/70 sm:max-w-lg">
            <div className="pointer-events-none absolute -left-20 top-12 h-40 w-40 rounded-full bg-cyan-400/15 blur-3xl" />
            <div className="pointer-events-none absolute -right-20 bottom-10 h-40 w-40 rounded-full bg-rose-500/15 blur-3xl" />
            <div className="relative p-5 break-words sm:p-6">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.32em] text-amber-200/75">
                    全站戰帖
                  </p>
                  <h2 className="serif-display mt-1 text-2xl font-black text-amber-50">戰帖送達</h2>
                </div>
                <button
                  type="button"
                  onClick={() => handleLater(activeInvite)}
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-amber-100/15 bg-slate-950/60 text-sm text-slate-400 transition-colors hover:border-amber-200/50 hover:text-amber-100"
                  aria-label="稍後處理戰帖"
                >
                  X
                </button>
              </div>

              <div className="mt-5 flex flex-col items-center text-center">
                <div className="serif-display grid h-20 w-20 -rotate-6 place-items-center rounded-2xl border-2 border-rose-300/45 bg-[#120912] text-5xl font-black text-rose-200 shadow-[0_0_32px_-12px_rgba(251,113,133,0.9)]">
                  戰
                </div>
                <div className="mt-5 flex max-w-full flex-col items-center gap-2">
                  <UserAvatar
                    avatarUrl={activeInvite.inviterAvatarUrl}
                    nickname={activeInvite.inviterNickname}
                    size="xl"
                    side={activeInvite.mode === "debate" ? "pro" : "con"}
                  />
                  <div className="flex max-w-full flex-wrap items-center justify-center gap-1.5">
                    <span className="serif-display max-w-full break-words text-lg font-bold text-amber-50">
                      {activeInvite.inviterNickname}
                    </span>
                    <AdminBadge role={activeAdminBadge?.role} title={activeAdminBadge?.title} size="xs" />
                  </div>
                </div>
              </div>

              <div className="mt-5 rounded-xl border border-amber-100/15 bg-black/20 px-4 py-3 text-center">
                <p className="text-sm leading-relaxed text-slate-200">
                  <span className="font-semibold text-amber-100">{activeInvite.inviterNickname}</span>
                  {" "}向你遞出戰帖
                </p>
                <p className="serif-display mt-1 text-lg font-bold text-amber-50">是否即刻應戰？</p>
                <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-xs text-slate-400">
                  <span className="rounded-full border border-amber-200/20 px-2.5 py-1 text-amber-100">
                    {modeLabel(activeInvite.mode)}
                  </span>
                  <span className="rounded-full border border-slate-700 px-2.5 py-1">
                    {activeInvite.format}
                  </span>
                  <span className="rounded-full border border-slate-700 px-2.5 py-1">
                    {activeInvite.isRated === false ? "休閒" : "排位"}
                  </span>
                  <span className="rounded-full border border-slate-700 px-2.5 py-1 font-mono">
                    {activeInvite.inviterMmr.toLocaleString()} MMR
                  </span>
                </div>
                <p className={`mt-3 text-xs font-semibold tabular-nums ${activeLeft <= 10 ? "text-rose-300" : "text-amber-200/80"}`}>
                  戰帖將於 {activeLeft} 秒後失效
                </p>
              </div>

              {error && <p className="mt-3 text-center text-xs text-rose-300">{error}</p>}

              <div className="mt-5 flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  onClick={() => handleAccept(activeInvite)}
                  disabled={activeBusy}
                  className="flex-1 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 px-5 py-3 text-sm font-bold text-white shadow-lg shadow-cyan-950/40 transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {activeBusy ? "應戰中…" : "應戰"}
                </button>
                <button
                  type="button"
                  onClick={() => handleDecline(activeInvite)}
                  disabled={activeBusy}
                  className="flex-1 rounded-xl border border-rose-300/25 bg-rose-950/20 px-5 py-3 text-sm font-semibold text-rose-100 transition-colors hover:border-rose-200/45 hover:bg-rose-900/30 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  婉拒
                </button>
                <button
                  type="button"
                  onClick={() => handleLater(activeInvite)}
                  disabled={activeBusy}
                  className="flex-1 rounded-xl border border-slate-700 bg-slate-950/40 px-5 py-3 text-sm font-semibold text-slate-300 transition-colors hover:border-slate-500 hover:bg-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  稍後
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {!activeInvite && floatingCount > 0 && (
        <button
          type="button"
          onClick={() => {
            const invite = visibleInvites[0];
            if (!invite) return;
            unsnoozeInvite(invite.id);
            setError(null);
            setActiveInviteId(invite.id);
          }}
          className="fixed bottom-5 right-4 z-[85] max-w-[calc(100vw-24px)] rounded-full border border-amber-200/35 bg-[#08111f]/95 px-4 py-2 text-sm font-semibold text-amber-100 shadow-xl shadow-black/40 backdrop-blur transition-colors hover:border-amber-100/60 hover:bg-[#101a2b]"
        >
          {floatingCount} 封戰帖
        </button>
      )}

      {notice && !activeInvite && (
        <div className="fixed bottom-5 left-1/2 z-[84] max-w-[calc(100vw-24px)] -translate-x-1/2 rounded-full border border-amber-200/25 bg-[#08111f]/95 px-4 py-2 text-xs text-amber-100 shadow-lg backdrop-blur">
          {notice}
        </div>
      )}
    </>
  );
}
