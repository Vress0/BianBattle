"use client";

import Link from "next/link";
import UserAvatar from "@/components/user/UserAvatar";
import AdminBadge from "@/components/admin/AdminBadge";
import RankIcon from "@/components/brand/RankIcon";
import { getRankFromMmr, unifiedRankProgressPercent } from "@/lib/rank";
import type { UserEffectiveStatus } from "@/lib/status-display";
import type { UserMatchResultKey } from "@/lib/match-display";
import type { PublicModerationStatus } from "@/lib/moderation-display";
import type { PublicAdminBadge } from "@/lib/admin-public";

// 側欄角色卡 — the tall per-side player panel flanking the conversation.
// Absorbs the old duel-stage seat plate + insight stats so the sides carry
// the character art and the centre stays for the debate itself.

export interface SidePanelPlayer {
  /** null for an AI seat */
  userId: string | null;
  isAi?: boolean;
  aiProvider?: string | null;
  nickname: string | null;
  avatarUrl: string | null;
  wins: number;
  losses: number;
  mmr: number;
  disconnected: boolean;
}

export interface SideMessageStats {
  count: number;
  chars: number;
  lastAt: string | null;
  types: { claim: number; rebuttal: number; question: number; flaw: number };
}

interface PlayerSidePanelProps {
  side: "pro" | "con";
  mode: "debate" | "banter";
  matchStatus: string;
  currentTurnSide: string | null;
  player: SidePanelPlayer | null;
  status?: UserEffectiveStatus;
  recentResults: UserMatchResultKey[];
  moderation: PublicModerationStatus;
  adminBadge: PublicAdminBadge | null;
  isCurrentUser: boolean;
  urgent: boolean;
  stats: SideMessageStats;
  flashKey: string | null;
  isWaiting: boolean;
  loggedIn: boolean;
  isParticipant: boolean;
  actionLoading: boolean;
  className?: string;
  onJoin: (side: "pro" | "con") => void;
  onViewProfile: (userId: string, side: string) => void;
}

const HEAVEN_NUMERALS = ["一", "二", "三", "四", "五", "六", "七", "八", "九"];

function clampPct(n: number) {
  return Math.max(12, Math.min(96, Math.round(n)));
}

function rankDisplay(mode: "debate" | "banter", title: string, progress: number) {
  if (mode === "debate") {
    const heaven = HEAVEN_NUMERALS[Math.max(0, Math.min(8, Math.ceil(progress / 100 * 9) - 1))] ?? "一";
    return `${title}境・${heaven}重天`;
  }
  const stages = ["初期", "中期", "後期", "圓滿"];
  const idx = Math.max(0, Math.min(3, Math.floor(progress / 25)));
  return `${title}${stages[idx]}`;
}

function stateChip(
  side: "pro" | "con",
  matchStatus: string,
  mode: string,
  currentTurnSide: string | null,
  disconnected: boolean
): { text: string; cls: string } {
  if (disconnected) return { text: "⚠ 已離席", cls: "border-orange-500/40 bg-orange-950/40 text-orange-300" };
  if (matchStatus === "finished" || matchStatus === "cancelled") {
    return { text: "已收卷", cls: "border-slate-700/60 bg-slate-800/60 text-slate-400" };
  }
  if (matchStatus === "waiting") {
    return { text: "候戰中", cls: "border-slate-700/60 bg-slate-800/60 text-slate-400" };
  }
  if (mode === "banter" || currentTurnSide === null) {
    return { text: "自由攻防", cls: "border-amber-300/30 bg-amber-400/10 text-amber-200" };
  }
  if (currentTurnSide === side) {
    return {
      text: "⚡ 正在論道",
      cls:
        side === "pro"
          ? "border-cyan-300/40 bg-cyan-400/10 text-cyan-200 animate-pulse"
          : "border-amber-300/40 bg-amber-400/10 text-amber-200 animate-pulse",
    };
  }
  return { text: "思索中…", cls: "border-slate-700/60 bg-slate-800/60 text-slate-500" };
}

function Bar({ label, pct, cls }: { label: string; pct: number; cls: string }) {
  return (
    <div>
      <div className="flex justify-between text-[10px] text-slate-500">
        <span>{label}</span>
        <span className="font-mono">{pct}%</span>
      </div>
      <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-slate-800">
        <div className={`h-full rounded-full ${cls}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export default function PlayerSidePanel({
  side,
  mode,
  matchStatus,
  currentTurnSide,
  player,
  status,
  moderation,
  adminBadge,
  isCurrentUser,
  urgent,
  stats,
  isWaiting,
  loggedIn,
  isParticipant,
  actionLoading,
  className,
  onJoin,
  onViewProfile,
}: PlayerSidePanelProps) {
  const isPro = side === "pro";
  const ended = matchStatus === "finished" || matchStatus === "cancelled";
  const lit =
    !ended &&
    matchStatus === "active" &&
    (mode === "banter" || currentTurnSide === null || currentTurnSide === side);

  const accentText = isPro ? "text-cyan-300" : "text-amber-300";
  const border = isPro ? "border-cyan-900/50" : "border-amber-900/50";
  const litGlow = lit
    ? isPro
      ? "shadow-[0_0_26px_-10px_rgba(56,189,248,0.6)]"
      : "shadow-[0_0_26px_-10px_rgba(251,146,60,0.6)]"
    : "";
  const sectName = isPro ? "青雲劍宗" : "玄冥劍宗";
  const barA = isPro ? "bg-gradient-to-r from-cyan-500 to-indigo-400" : "bg-gradient-to-r from-amber-500 to-rose-500";
  const barB = isPro ? "bg-gradient-to-r from-sky-400 to-cyan-300" : "bg-gradient-to-r from-orange-400 to-amber-300";
  const barC = isPro ? "bg-gradient-to-r from-blue-400 to-cyan-300" : "bg-gradient-to-r from-orange-500 to-yellow-300";

  const chip = player
    ? stateChip(side, matchStatus, mode, currentTurnSide, player.disconnected && !ended)
    : null;
  const rank = player ? getRankFromMmr(player.mmr, mode) : null;
  const rankProgress = player ? unifiedRankProgressPercent(player.mmr) : 0;
  const typedKinds = (["claim", "rebuttal", "question", "flaw"] as const).filter((k) => stats.types[k] > 0).length;
  const spirit = clampPct(48 + stats.count * 7 + (lit ? 10 : 0));
  const insight = stats.count === 0 ? 34 : clampPct((typedKinds / 4) * 62 + Math.min(30, stats.count * 4) + 18);
  const agility = clampPct(42 + stats.types.question * 11 + stats.types.rebuttal * 7 + (isPro ? 4 : 0));
  const precision = clampPct(46 + stats.types.flaw * 13 + Math.min(28, stats.chars / 22));
  const realmTitle = rank ? rankDisplay(mode, rank.title, rankProgress) : "未入境";
  const realmDescription = rank?.description ?? "靜候入席，戰意未啟。";

  return (
    <aside
      className={`scrollbar-none hidden min-w-0 flex-col gap-3 overflow-y-auto rounded-2xl border bg-gradient-to-b [&>*]:shrink-0 from-[#0b1322] to-[#060a14] p-3 transition-shadow duration-500 lg:flex lg:min-h-0 xl:gap-3 ${border} ${litGlow} ${className ?? "lg:h-full"} ${
        urgent && lit ? "shadow-[0_0_26px_-8px_rgba(225,29,72,0.55)]" : ""
      }`}
    >
      {/* Seat label */}
      {player ? (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className={`rounded-lg border px-3 py-1 text-sm font-semibold ${isPro ? "border-cyan-300/30 bg-cyan-400/10 text-cyan-200" : "border-amber-300/30 bg-amber-400/10 text-amber-200"}`}>
              {isPro ? "正方" : "反方"}
            </span>
            {chip && (
              <span className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${chip.cls}`}>
                {chip.text}
              </span>
            )}
          </div>

          <div className="relative flex flex-col items-center rounded-2xl border border-amber-100/10 bg-[#08111f]/80 px-3 py-4">
            <div aria-hidden className={`absolute inset-x-5 top-4 h-px bg-gradient-to-r from-transparent ${isPro ? "via-cyan-200/35" : "via-amber-200/35"} to-transparent`} />
            <div className={`rounded-full border p-2 ${isPro ? "border-cyan-300/25 bg-cyan-400/5" : "border-amber-300/25 bg-amber-400/5"}`}>
              <UserAvatar avatarUrl={player.avatarUrl} nickname={player.nickname} size="2xl" side={side} pulse={lit && mode === "debate"} />
            </div>
            <div className="mt-3 text-center">
              <p className="flex flex-wrap items-center justify-center gap-1.5">
                <span className="serif-display truncate text-xl font-bold text-amber-50">
                  {player.nickname ?? player.userId?.slice(0, 8) ?? "—"}
                </span>
                {player.isAi && (
                  <span
                    className={`rounded px-1.5 py-px text-[10px] font-bold ${
                      player.aiProvider === "mock"
                        ? "border border-rose-300/50 bg-rose-500/15 text-rose-100"
                        : "border border-cyan-300/40 bg-cyan-500/10 text-cyan-100"
                    }`}
                  >
                    {player.aiProvider === "mock" ? "MOCK" : "AI"}
                  </span>
                )}
                {status && status !== "offline" && (
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]" title="在線" />
                )}
                <AdminBadge role={adminBadge?.role} title={adminBadge?.title} size="xs" />
              </p>
              <p className="mt-1 text-xs text-slate-400">
                {player.isAi ? "AI 辯手・練習對手" : realmTitle}・{sectName}
                {isCurrentUser && <span className={`ml-1.5 ${accentText}`}>（你）</span>}
              </p>
            </div>
          </div>

          {/* 境界 */}
          <div className="rounded-xl border border-amber-100/10 bg-[#0a1020]/90 px-3 py-3">
            <div className="flex items-center gap-3">
              {rank && (
                <RankIcon
                  mode={mode}
                  rankTitle={rank.title}
                  size="lg"
                  className={`border ${isPro ? "border-cyan-300/25" : "border-amber-300/25"} bg-[#06101d]`}
                />
              )}
              <div className="min-w-0">
                <p className={`serif-display truncate text-lg font-bold ${rank?.textClass ?? "text-amber-100"}`}>
                  {realmTitle}
                </p>
                <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-slate-400">{realmDescription}</p>
              </div>
            </div>
          </div>

          {/* 戰鬥狀態 */}
          <div className="rounded-xl border border-amber-100/10 bg-[#0a1020]/90 px-3 py-3">
            <p className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.25em] text-amber-200/70">
              戰鬥狀態
              {moderation !== "active" && (
                <span className="cinnabar-seal rounded px-1.5 py-px text-[9px]">戒律中</span>
              )}
            </p>
            <div className="mt-2 space-y-2">
              <Bar label="氣勢" pct={spirit} cls={barA} />
              <Bar label="悟道" pct={insight} cls={barB} />
              <Bar label="身法" pct={agility} cls={barC} />
              <Bar label="思維縝密" pct={precision} cls={barA} />
            </div>
            {player.userId ? (
              <button
                onClick={() => onViewProfile(player.userId as string, side)}
                className="mt-3 w-full rounded-lg border border-amber-100/15 px-2 py-1.5 text-[11px] text-slate-400 transition-colors hover:border-amber-100/30 hover:text-amber-100"
              >
                查看名帖
              </button>
            ) : (
              <p className="mt-3 text-center text-[11px] text-slate-500">AI 練習對手・不計入戰績</p>
            )}
          </div>
        </>
      ) : (
        <>
          {/* Empty seat */}
          <div className="relative mx-auto flex h-40 w-28 items-center justify-center opacity-60">
            <div className="absolute inset-x-4 top-4 bottom-8 rounded-t-full border border-dashed border-slate-600/60" />
            <div className="absolute bottom-2 left-1/2 h-7 w-24 -translate-x-1/2 rounded-[50%] border border-dashed border-slate-600/50" />
            <span className="serif-display text-sm text-slate-500">空席</span>
          </div>
          {isWaiting && !isParticipant && loggedIn && (
            <button
              onClick={() => onJoin(side)}
              disabled={actionLoading}
              className={`w-full rounded-lg px-3 py-2 text-sm font-medium text-white transition-all hover:brightness-110 disabled:opacity-50 ${
                isPro ? "bg-gradient-to-r from-cyan-700 to-indigo-700" : "bg-gradient-to-r from-amber-700 to-rose-800"
              }`}
            >
              {isPro ? "入正方席" : "入反方席"}
            </button>
          )}
          {isWaiting && !loggedIn && (
            <Link href="/auth/login" className="text-center text-xs text-cyan-300 hover:underline">
              登入後入席
            </Link>
          )}
        </>
      )}
    </aside>
  );
}
