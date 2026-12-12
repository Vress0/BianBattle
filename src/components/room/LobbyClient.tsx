"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Avatar from "@/components/ui/Avatar";
import AdminBadge from "@/components/admin/AdminBadge";
import CreateMatchForm from "@/components/room/CreateMatchForm";
import QuickMatchPanel from "@/components/room/QuickMatchPanel";
import MatchInvitePanel from "@/components/room/MatchInvitePanel";
import { STATUS_LABELS, formatDateTime } from "@/lib/match-display";
import { getPhaseLabel } from "@/lib/debate-phases";
import { useUserStatusRealtime } from "@/hooks/useUserStatusRealtime";
import { getStatusIcon, getStatusBadgeClass } from "@/lib/status-display";
import type { PublicAdminBadge } from "@/lib/admin-public";

// ─── Types ───────────────────────────────────────────────────────────────────

export interface LobbySlot {
  userId: string | null;
  nickname: string | null;
  avatarUrl: string | null;
  mmr: number | null;
  wins: number | null;
  losses: number | null;
  adminBadge?: PublicAdminBadge | null;
}

export interface LobbyRoomEntry {
  id: string;
  title: string;
  topic: string | null;
  status: string;
  format: string;
  is_rated: boolean;
  winner_side: string | null;
  ended_reason: string | null;
  current_phase: string | null;
  created_at: string;
  updated_at: string | null;
  pro: LobbySlot;
  con: LobbySlot;
  filled: number;
}

interface LobbyClientProps {
  mode: "debate" | "banter";
  rooms: LobbyRoomEntry[];
  currentUserId: string | null;
  myMmr: number | null;
}

// ─── Filters ─────────────────────────────────────────────────────────────────

type FilterKey = "all" | "waiting" | "active" | "finished" | "joinable" | "similar" | "friends";

const SIMILAR_MMR_RANGE = 300;

function statusGroupRank(status: string): number {
  if (status === "waiting") return 0;
  if (status === "active") return 1;
  if (status === "finished") return 2;
  return 3;
}

function roomTime(r: LobbyRoomEntry): number {
  return new Date(r.updated_at ?? r.created_at).getTime();
}

// ─── Row helpers ─────────────────────────────────────────────────────────────

// 印章式狀態章 — 修仙文墨版狀態文案只在大廳使用，共用 STATUS_LABELS 不動
const XIANXIA_STATUS_LABELS: Record<string, string> = {
  waiting: "待戰",
  active: "開論中",
  finished: "已收卷",
  cancelled: "已撤帖",
};

function statusBadgeClass(status: string): string {
  if (status === "active") return "border border-emerald-400/25 bg-emerald-500/10 text-emerald-300";
  if (status === "waiting") return "border border-amber-300/25 bg-amber-400/10 text-amber-200";
  return "border border-amber-100/10 bg-[#0a1020]/80 text-slate-400";
}

function statusSubtext(room: LobbyRoomEntry, isDebate: boolean): string | null {
  if (room.status === "active") {
    if (!isDebate) return "自由攻防";
    return getPhaseLabel(room.current_phase) ?? null;
  }
  if (room.status === "finished") {
    if (room.winner_side === "pro") return "正方獲勝";
    if (room.winner_side === "con") return "反方獲勝";
    // Ran its full course (debate, or 人機嘴砲) and no verdict winner yet.
    if (room.ended_reason === "debate_finished") return "等待 AI 裁判";
  }
  return null;
}

interface RowAction {
  label: string;
  href: string;
  variant: "primary" | "outline";
}

function rowAction(room: LobbyRoomEntry, currentUserId: string | null): RowAction {
  const isMine =
    !!currentUserId && (room.pro.userId === currentUserId || room.con.userId === currentUserId);
  if (room.status === "waiting") {
    if (isMine) return { label: "回到房間", href: `/matches/${room.id}`, variant: "primary" };
    if (room.filled < 2) return { label: "加入房間", href: `/matches/${room.id}`, variant: "primary" };
    return { label: "觀戰", href: `/matches/${room.id}`, variant: "outline" };
  }
  if (room.status === "active") {
    if (isMine) return { label: "回到對戰", href: `/matches/${room.id}`, variant: "primary" };
    return { label: "觀戰", href: `/matches/${room.id}`, variant: "outline" };
  }
  return { label: "查看紀錄", href: `/matches/${room.id}/result`, variant: "outline" };
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function LobbyClient({ mode, rooms, currentUserId, myMmr }: LobbyClientProps) {
  const isDebate = mode === "debate";
  const [filter, setFilter] = useState<FilterKey>("all");
  const [query, setQuery] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [createOpponent, setCreateOpponent] = useState<"human" | "ai">("human");
  // Bumped on every "open the form" click so a repeat click still scrolls to it.
  const [createFocusNonce, setCreateFocusNonce] = useState(0);
  const createFormRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (createFocusNonce === 0 || !createOpen) return;
    const el = createFormRef.current;
    if (!el) return;
    const reduceMotion =
      document.documentElement.dataset.reduceMotion === "true" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    el.querySelector<HTMLInputElement | HTMLTextAreaElement>("input:not([type=hidden]), textarea")?.focus({ preventScroll: true });
  }, [createFocusNonce, createOpen]);

  const openCreateForm = (opponent: "human" | "ai", toggle = false) => {
    setCreateOpponent(opponent);
    if (toggle && createOpen && createOpponent === opponent) {
      setCreateOpen(false);
      return;
    }
    setCreateOpen(true);
    setCreateFocusNonce((n) => n + 1);
  };

  const allPlayerIds = useMemo(() => {
    const ids: string[] = [];
    for (const r of rooms) {
      if (r.pro.userId) ids.push(r.pro.userId);
      if (r.con.userId) ids.push(r.con.userId);
    }
    return [...new Set(ids)];
  }, [rooms]);
  const statusMap = useUserStatusRealtime(allPlayerIds);

  const stats = useMemo(
    () => ({
      waiting: rooms.filter((r) => r.status === "waiting").length,
      active: rooms.filter((r) => r.status === "active").length,
      finished: rooms.filter((r) => r.status === "finished").length,
      joinable: rooms.filter((r) => r.status === "waiting" && r.filled < 2).length,
    }),
    [rooms]
  );

  const similarEnabled = myMmr !== null;

  const filters: { key: FilterKey; label: string; disabled?: boolean; hint?: string }[] = [
    { key: "all", label: "全部" },
    { key: "waiting", label: "等待中" },
    { key: "active", label: "對戰中" },
    { key: "finished", label: "已結束" },
    { key: "joinable", label: "可加入" },
    { key: "similar", label: "同級", disabled: !similarEnabled, hint: "登入後可用" },
    { key: "friends", label: "好友", disabled: true, hint: "好友篩選即將開放" },
  ];

  function matchesFilter(room: LobbyRoomEntry): boolean {
    switch (filter) {
      case "all":
        return room.status !== "cancelled";
      case "waiting":
        return room.status === "waiting";
      case "active":
        return room.status === "active";
      case "finished":
        return room.status === "finished" || room.status === "cancelled";
      case "joinable":
        return room.status === "waiting" && room.filled < 2;
      case "similar": {
        if (myMmr === null || room.status === "cancelled") return false;
        const near = (slot: LobbySlot) =>
          slot.mmr !== null && Math.abs(slot.mmr - myMmr) <= SIMILAR_MMR_RANGE;
        return near(room.pro) || near(room.con);
      }
      default:
        return true;
    }
  }

  function matchesQuery(room: LobbyRoomEntry): boolean {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return [
      room.topic ?? "",
      room.title,
      room.pro.nickname ?? "",
      room.con.nickname ?? "",
      room.id.slice(0, 6),
    ].some((field) => field.toLowerCase().includes(q));
  }

  const filtered = rooms
    .filter((r) => matchesFilter(r) && matchesQuery(r))
    .sort((a, b) => {
      const groupDiff = statusGroupRank(a.status) - statusGroupRank(b.status);
      if (groupDiff !== 0) return groupDiff;
      // Joinable rooms surface above full waiting rooms
      if (a.status === "waiting" && b.status === "waiting") {
        const aJoin = a.filled < 2 ? 0 : 1;
        const bJoin = b.filled < 2 ? 0 : 1;
        if (aJoin !== bJoin) return aJoin - bJoin;
      }
      return roomTime(b) - roomTime(a);
    });

  const accent = isDebate
    ? {
        tabActive: "border border-cyan-400/40 bg-cyan-500/15 text-cyan-100 shadow-lg shadow-cyan-900/30",
        inputFocus: "focus:border-cyan-500/60 focus:ring-cyan-500/50",
        rowHover: "hover:border-cyan-500/40",
        primaryBtn: "bg-gradient-to-r from-cyan-600 to-indigo-600 hover:brightness-110 text-white",
        statChip: "text-cyan-300",
      }
    : {
        tabActive: "border border-amber-400/40 bg-amber-500/15 text-amber-100 shadow-lg shadow-amber-900/30",
        inputFocus: "focus:border-amber-500/60 focus:ring-amber-500/50",
        rowHover: "hover:border-rose-500/40",
        primaryBtn: "bg-gradient-to-r from-amber-600 to-rose-700 hover:brightness-110 text-amber-50",
        statChip: "text-amber-300",
      };

  const actionBtnClass = (variant: RowAction["variant"], size: "sm" | "md" = "sm") => {
    const pad = size === "sm" ? "px-3.5 py-1.5" : "px-4 py-2.5";
    return variant === "primary"
      ? `rounded-lg ${pad} text-xs font-semibold transition-colors ${accent.primaryBtn}`
      : `rounded-lg border border-amber-100/15 ${pad} text-xs font-medium text-slate-300 transition-colors hover:border-amber-100/35 hover:bg-amber-100/[0.04] hover:text-amber-50`;
  };

  const statusDot = (userId: string | null) => {
    if (!userId || !statusMap[userId] || statusMap[userId] === "offline") return null;
    return (
      <span
        className={`text-[10px] ${getStatusBadgeClass(statusMap[userId]!)}`}
        title={statusMap[userId] === "in_match" ? "對局中" : "在線"}
      >
        {getStatusIcon(statusMap[userId]!)}
      </span>
    );
  };

  const slotLine = (slot: LobbySlot, sideLabel: string, sideClass: string) => (
    <div className="flex min-w-0 items-center gap-1.5">
      <span className={`shrink-0 text-[10px] font-semibold ${sideClass}`}>{sideLabel}</span>
      {slot.nickname ? (
        <>
          <Avatar src={slot.avatarUrl} name={slot.nickname} size="xs" />
          <span className="truncate text-sm text-slate-300">{slot.nickname}</span>
          <AdminBadge role={slot.adminBadge?.role} title={slot.adminBadge?.title} size="xs" />
          {statusDot(slot.userId)}
          {slot.mmr !== null && (
            <span className="shrink-0 font-mono text-[11px] text-slate-500">{slot.mmr}</span>
          )}
          {slot.wins !== null && slot.losses !== null && (
            <span className="hidden shrink-0 text-[11px] text-slate-600 xl:inline">
              {slot.wins}勝{slot.losses}負
            </span>
          )}
        </>
      ) : (
        <span className="text-sm text-slate-600">（空位）</span>
      )}
    </div>
  );

  const searchPlaceholder = isDebate ? "搜尋辯題、玩家、房間…" : "搜尋嘴砲題目、玩家、房間…";

  return (
    <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      {/* ── Left: search / tabs / list ─────────────────────── */}
      <div className="min-w-0">
        {/* Incoming match invites */}
        <MatchInvitePanel mode={mode} isLoggedIn={currentUserId !== null} />

        {/* Stats chips */}
        <div className="flex flex-wrap gap-2 text-xs">
          {[
            { label: "等待中", value: stats.waiting },
            { label: "對戰中", value: stats.active },
            { label: "已結束", value: stats.finished },
            { label: "可加入", value: stats.joinable },
          ].map((s) => (
            <span
              key={s.label}
              className="inline-flex items-center gap-1.5 rounded-full border border-amber-100/12 bg-slate-900/70 px-3 py-1 text-slate-400"
            >
              {s.label}
              <span className={`font-mono font-bold ${accent.statChip}`}>{s.value}</span>
            </span>
          ))}
        </div>

        {/* Search */}
        <div className="mt-4">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={searchPlaceholder}
            className={`w-full rounded-xl border border-amber-100/15 bg-[#0a1020] px-4 py-2.5 text-sm text-amber-50 placeholder-slate-500 outline-none focus:ring-1 ${accent.inputFocus}`}
          />
        </div>

        {/* Filter tabs */}
        <div className="mt-4 flex flex-wrap gap-2">
          {filters.map((f) => (
            <button
              key={f.key}
              onClick={() => !f.disabled && setFilter(f.key)}
              disabled={f.disabled}
              title={f.disabled ? f.hint : undefined}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${
                f.disabled
                  ? "cursor-not-allowed border border-amber-100/10 bg-[#060a14] text-slate-600"
                  : filter === f.key
                    ? accent.tabActive
                    : "border border-amber-100/10 bg-[#0a1020]/75 text-slate-400 hover:border-amber-100/25 hover:bg-amber-100/[0.04] hover:text-amber-50"
              }`}
            >
              {f.label}
              {f.key === "friends" && <span className="ml-1 text-[10px]">（即將開放）</span>}
            </button>
          ))}
        </div>

        {/* Room list */}
        <div id="lobby-room-list" className="mt-4 scroll-mt-24">
          {filtered.length === 0 ? (
            <div className="rounded-xl border border-dashed border-amber-100/20 py-14 text-center">
              <p className="text-slate-500">
                {query.trim() ? "找不到符合的房間。" : "目前沒有房間，開一場新的對戰吧！"}
              </p>
            </div>
          ) : (
            <>
              {/* Desktop: lobby table */}
              <div className="hidden overflow-hidden rounded-xl border border-amber-100/12 md:block">
                <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1.7fr)_auto_minmax(90px,auto)_auto] items-center gap-3 border-b border-amber-100/12 bg-[#0b1120]/90 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-amber-200/60">
                  <span>房間 / 題目</span>
                  <span>玩家</span>
                  <span>模式</span>
                  <span>狀態</span>
                  <span className="text-right">操作</span>
                </div>
                <div className="divide-y divide-amber-100/[0.07]">
                  {filtered.map((room) => {
                    const action = rowAction(room, currentUserId);
                    const subtext = statusSubtext(room, isDebate);
                    return (
                      <div
                        key={room.id}
                        className={`grid grid-cols-[minmax(0,2fr)_minmax(0,1.7fr)_auto_minmax(90px,auto)_auto] items-center gap-3 border-l-2 border-transparent bg-[#0a1020] px-4 py-3 transition-colors hover:bg-amber-100/[0.035] ${accent.rowHover}`}
                      >
                        <div className="min-w-0">
                          <Link
                            href={`/matches/${room.id}`}
                            className="block truncate text-sm font-semibold text-white hover:underline"
                          >
                            {room.topic ?? room.title ?? (isDebate ? "未命名辯論" : "未命名嘴砲")}
                          </Link>
                          <p className="mt-0.5 font-mono text-[11px] uppercase text-slate-600">
                            #{room.id.slice(0, 6)} · {formatDateTime(room.created_at)}
                          </p>
                        </div>

                        <div className="min-w-0 space-y-1">
                          {slotLine(room.pro, "正", "text-cyan-300")}
                          {slotLine(room.con, "反", "text-amber-400")}
                        </div>

                        <div className="text-xs text-slate-400">
                          <p>{room.format || "1v1"}</p>
                          <p className="mt-0.5 text-slate-500">{room.is_rated ? "排位" : "一般"}</p>
                        </div>

                        <div>
                          <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${statusBadgeClass(room.status)}`}>
                            {XIANXIA_STATUS_LABELS[room.status] ?? STATUS_LABELS[room.status] ?? room.status}
                          </span>
                          <p className="mt-1 text-[11px] text-slate-500">
                            {subtext ?? `${room.filled}/2`}
                          </p>
                        </div>

                        <div className="text-right">
                          <Link href={action.href} className={actionBtnClass(action.variant)}>
                            {action.label}
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Mobile: stacked cards */}
              <div className="space-y-3 md:hidden">
                {filtered.map((room) => {
                  const action = rowAction(room, currentUserId);
                  const subtext = statusSubtext(room, isDebate);
                  return (
                    <div key={room.id} className="scroll-card rounded-xl p-4">
                      <div className="flex items-start justify-between gap-2">
                        <p className="min-w-0 flex-1 text-sm font-semibold text-white line-clamp-2">
                          {room.topic ?? room.title ?? (isDebate ? "未命名辯論" : "未命名嘴砲")}
                        </p>
                        <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${statusBadgeClass(room.status)}`}>
                          {XIANXIA_STATUS_LABELS[room.status] ?? STATUS_LABELS[room.status] ?? room.status}
                        </span>
                      </div>

                      <div className="mt-3 space-y-1.5">
                        {slotLine(room.pro, "正", "text-cyan-300")}
                        {slotLine(room.con, "反", "text-amber-400")}
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
                        <span className="font-mono uppercase">#{room.id.slice(0, 6)}</span>
                        <span>·</span>
                        <span>{room.format || "1v1"}</span>
                        <span>·</span>
                        <span>{room.is_rated ? "排位" : "一般"}</span>
                        <span>·</span>
                        <span>{room.filled}/2</span>
                        {subtext && (
                          <>
                            <span>·</span>
                            <span className="text-slate-400">{subtext}</span>
                          </>
                        )}
                      </div>

                      <Link
                        href={action.href}
                        className={`mt-3 block w-full text-center ${actionBtnClass(action.variant, "md")}`}
                      >
                        {action.label}
                      </Link>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>

      {/* ── Right: quick match + create room ──────────────── */}
      <div className="order-first min-w-0 lg:order-none">
        {/* Sticky only while the create form is closed: the open form is taller
            than the viewport and its submit button would be unreachable. */}
        <div className={`flex flex-col gap-4 ${createOpen ? "" : "lg:sticky lg:top-20"}`}>
          {isDebate ? (
            <div className="scroll-card rounded-xl p-4">
              <p className="serif-display text-sm font-bold text-amber-50">AI 一對一練習</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                與 AI 辯手「天機劍靈」進行完整賽制對練：自選辯題、持方、難度與各階段時間，賽後由天機判官六項評分，並可請天機教練逐則分析。
              </p>
              <button
                type="button"
                onClick={() => openCreateForm("ai")}
                className="mt-3 w-full rounded-lg bg-gradient-to-r from-cyan-600 to-indigo-600 px-3 py-2 text-sm font-semibold text-white transition-all hover:brightness-110"
              >
                與 AI 對練
              </button>
              <div className="mt-2 flex gap-2 text-xs">
                <Link href="/practice/prep" className="flex-1 rounded-lg border border-violet-300/20 px-2 py-1.5 text-center text-violet-100 hover:bg-violet-500/10">
                  備戰推演
                </Link>
                <Link href="/profile/growth" className="flex-1 rounded-lg border border-amber-100/15 px-2 py-1.5 text-center text-slate-300 hover:bg-amber-100/[0.04]">
                  修行紀錄
                </Link>
              </div>
            </div>
          ) : (
            <div className="scroll-card rounded-xl p-4">
              <p className="serif-display text-sm font-bold text-amber-50">人機嘴砲</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                跟「天機劍靈」鬥嘴：自選題目、持方、難度與回合數，你每丟一句，劍靈就接一句回嘴，回合用完由劍靈收尾。練習不計戰績。
              </p>
              <button
                type="button"
                onClick={() => openCreateForm("ai")}
                className="mt-3 w-full rounded-lg bg-gradient-to-r from-amber-600 to-rose-700 px-3 py-2 text-sm font-semibold text-amber-50 transition-all hover:brightness-110"
              >
                與 AI 嘴砲
              </button>
            </div>
          )}
          <QuickMatchPanel
            mode={mode}
            isLoggedIn={currentUserId !== null}
            myMmr={myMmr}
            onCreateRoom={() => openCreateForm("human", true)}
          />
          {createOpen && (
            <div ref={createFormRef} className="scroll-mt-24">
              {currentUserId && (
                <CreateMatchForm
                  key={createOpponent}
                  mode={mode}
                  currentUserId={currentUserId}
                  open={createOpen}
                  onOpenChange={setCreateOpen}
                  defaultOpponent={createOpponent}
                />
              )}
              {!currentUserId && (
                <div className="scroll-card rounded-xl p-4 text-center text-sm text-slate-400">
                  <Link href="/auth/login" className="text-cyan-300 hover:underline">
                    登入
                  </Link>
                  後即可建立房間。
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
