"use client";

import Link from "next/link";
import RankIcon from "@/components/brand/RankIcon";
import UserAvatar from "@/components/user/UserAvatar";
import AdminBadge from "@/components/admin/AdminBadge";
import { getRankFromMmr } from "@/lib/rank";
import { getStatusIcon, getStatusBadgeClass } from "@/lib/status-display";
import type { UserEffectiveStatus } from "@/lib/status-display";
import type { UserMatchResultKey } from "@/lib/match-display";
import type { PublicModerationStatus } from "@/lib/moderation-display";
import type { PublicAdminBadge } from "@/lib/admin-public";

// ─── Props ───────────────────────────────────────────────────────────────────

export interface DuelPlayerInfo {
  userId: string;
  nickname: string | null;
  avatarUrl: string | null;
  wins: number;
  losses: number;
  mmr: number;
  disconnected: boolean;
}

interface CultivatorDuelStageProps {
  mode: "debate" | "banter";
  matchStatus: string;
  topic: string | null;
  title: string;
  phaseLabel: string | null;
  currentTurnSide: string | null;
  /** ≤10s left on a debate phase — the whole arena tenses up */
  urgent: boolean;
  /** Debate-phase countdown mirrored in the arena centre (panel stays the source of truth) */
  secondsLeft: number | null;
  roundText: string | null;
  pro: DuelPlayerInfo | null;
  con: DuelPlayerInfo | null;
  proStatus?: UserEffectiveStatus;
  conStatus?: UserEffectiveStatus;
  proRecentResults: UserMatchResultKey[];
  conRecentResults: UserMatchResultKey[];
  proModeration: PublicModerationStatus;
  conModeration: PublicModerationStatus;
  proAdminBadge?: PublicAdminBadge | null;
  conAdminBadge?: PublicAdminBadge | null;
  currentSide: "pro" | "con" | null;
  loggedIn: boolean;
  actionLoading: boolean;
  onJoin: (side: "pro" | "con") => void;
  onViewProfile: (userId: string, side: string) => void;
  /** Last message → one-shot strike animation, keyed by message id */
  lastStrike: { side: string; key: string } | null;
}

// ─── Cultivator figure (pure CSS silhouette) ─────────────────────────────────

export function CultivatorFigure({
  side,
  lit,
  ended,
  flashKey,
}: {
  side: "pro" | "con";
  lit: boolean;
  ended: boolean;
  flashKey: string | null;
}) {
  const isPro = side === "pro";
  const auraColor = isPro ? "bg-cyan-400/25" : "bg-orange-400/25";
  const rimColor = isPro ? "ring-cyan-300/50" : "ring-amber-300/50";
  const robeGrad = isPro
    ? "bg-gradient-to-b from-[#12233d] via-[#0b1526] to-transparent"
    : "bg-gradient-to-b from-[#33180f] via-[#1d0f10] to-transparent";
  const ringBorder = isPro ? "border-cyan-300/40" : "border-amber-300/40";
  const glowShadow = lit
    ? isPro
      ? "drop-shadow-[0_0_18px_rgba(56,189,248,0.45)]"
      : "drop-shadow-[0_0_18px_rgba(251,146,60,0.45)]"
    : "";

  return (
    <div
      className={`relative mx-auto flex h-28 w-24 items-end justify-center transition-all duration-500 md:h-40 md:w-32 lg:h-32 lg:w-28 xl:h-36 xl:w-32 2xl:h-40 ${
        ended ? "opacity-45 saturate-50" : lit ? "opacity-100" : "opacity-55 saturate-[0.6]"
      }`}
    >
      {/* One-shot flash on speak */}
      {flashKey && <div key={flashKey} className="duel-figure-flash pointer-events-none absolute inset-0 z-10" />}

      {/* Aura */}
      <div
        aria-hidden
        className={`absolute inset-x-2 top-0 bottom-4 rounded-full blur-2xl ${auraColor} ${
          lit && !ended ? "duel-aura-breathe" : "opacity-30"
        }`}
      />

      {/* Sword streaks (pro) / talisman sparks (con) behind the figure */}
      {isPro ? (
        <div
          aria-hidden
          className={`absolute left-0 top-6 h-0.5 w-14 -rotate-[24deg] rounded-full bg-gradient-to-r from-transparent via-cyan-200/70 to-transparent transition-opacity duration-500 md:w-20 ${
            lit && !ended ? "opacity-90" : "opacity-25"
          }`}
        />
      ) : (
        <div
          aria-hidden
          className={`absolute right-0 top-5 h-6 w-4 rotate-[14deg] border border-amber-200/50 bg-gradient-to-b from-amber-400/25 to-rose-900/40 transition-opacity duration-500 [clip-path:polygon(12%_0,88%_0,78%_100%,50%_86%,22%_100%)] md:h-8 md:w-5 ${
            lit && !ended ? "opacity-90" : "opacity-25"
          }`}
        />
      )}

      {/* Head with crown light */}
      <div className="absolute left-1/2 top-3 z-[2] -translate-x-1/2 md:top-6">
        <div className={`h-6 w-6 rounded-full bg-[#0d1424] ring-1 md:h-8 md:w-8 ${rimColor} ${glowShadow}`} />
        <div
          aria-hidden
          className={`absolute -top-1 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full ${
            isPro ? "bg-cyan-200" : "bg-amber-200"
          } ${lit && !ended ? "opacity-90" : "opacity-30"}`}
        />
      </div>

      {/* Robe silhouette */}
      <div
        className={`absolute bottom-3 left-1/2 z-[1] h-16 w-16 -translate-x-1/2 md:h-26 md:w-24 md:bottom-4 ${robeGrad} ${glowShadow} [clip-path:polygon(50%_0,72%_14%,88%_100%,12%_100%,28%_14%)]`}
      />

      {/* Foot formation ring */}
      <div aria-hidden className="absolute bottom-0 left-1/2 h-6 w-20 -translate-x-1/2 md:h-8 md:w-28 [perspective:120px]">
        <div
          className={`absolute inset-0 rounded-[50%] border transition-all duration-500 ${ringBorder} ${
            lit && !ended ? "opacity-90" : "opacity-30"
          }`}
        />
        <div
          className={`absolute inset-1 rounded-[50%] border border-dashed ${ringBorder} ${
            lit && !ended ? "duel-ring-spin opacity-70" : "opacity-20"
          }`}
        />
      </div>
    </div>
  );
}

// ─── Seat plate under each figure ────────────────────────────────────────────

const RESULT_DOT: Record<string, string> = {
  win: "bg-emerald-400",
  loss: "bg-rose-400",
};

function speakStateChip(
  side: "pro" | "con",
  matchStatus: string,
  mode: string,
  currentTurnSide: string | null
): { text: string; cls: string } {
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
      text: "正在論道",
      cls:
        side === "pro"
          ? "border-cyan-300/40 bg-cyan-400/10 text-cyan-200 animate-pulse"
          : "border-amber-300/40 bg-amber-400/10 text-amber-200 animate-pulse",
    };
  }
  return { text: "聽辯中", cls: "border-slate-700/60 bg-slate-800/60 text-slate-500" };
}

function fmtClock(seconds: number): string {
  const s = Math.max(0, seconds);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

// Decorative trait chips — placeholder flavour until real per-player traits exist
const PRO_TRAITS = ["思維縝密", "口才絕倫", "氣勢如虹"];
const CON_TRAITS = ["氣勢強勁", "擅長反駁", "洞察敏銳"];

// ─── Stage ───────────────────────────────────────────────────────────────────

export default function CultivatorDuelStage({
  mode,
  matchStatus,
  topic,
  title,
  phaseLabel,
  currentTurnSide,
  urgent,
  secondsLeft,
  roundText,
  pro,
  con,
  proStatus,
  conStatus,
  proRecentResults,
  conRecentResults,
  proModeration,
  conModeration,
  proAdminBadge,
  conAdminBadge,
  currentSide,
  loggedIn,
  actionLoading,
  onJoin,
  onViewProfile,
  lastStrike,
}: CultivatorDuelStageProps) {
  const isBanter = mode === "banter";
  const isActive = matchStatus === "active";
  const isWaiting = matchStatus === "waiting";
  const ended = matchStatus === "finished" || matchStatus === "cancelled";
  const isParticipant = currentSide !== null;

  const litSide = (side: "pro" | "con"): boolean => {
    if (ended) return false;
    if (isWaiting) return false;
    if (isBanter || currentTurnSide === null) return true;
    return currentTurnSide === side;
  };

  const renderSeat = (
    side: "pro" | "con",
    player: DuelPlayerInfo | null,
    status: UserEffectiveStatus | undefined,
    recent: UserMatchResultKey[],
    moderation: PublicModerationStatus,
    adminBadge: PublicAdminBadge | null | undefined
  ) => {
    const isPro = side === "pro";
    const accentText = isPro ? "text-cyan-300" : "text-amber-300";
    const rank = player ? getRankFromMmr(player.mmr, mode) : null;
    const chip = speakStateChip(side, matchStatus, mode, currentTurnSide);
    const flashKey = lastStrike && lastStrike.side === side ? lastStrike.key : null;

    return (
      <div className="flex min-w-0 flex-col items-center gap-2">
        <p className={`text-[10px] font-semibold uppercase tracking-[0.3em] ${accentText}`}>
          {isPro ? "⚖️ 正方・論道席" : "🛡️ 反方・論道席"}
        </p>

        {player ? (
          <>
            <CultivatorFigure side={side} lit={litSide(side)} ended={ended} flashKey={flashKey} />
            <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${chip.cls}`}>
              {chip.text}
            </span>
            <UserAvatar
              avatarUrl={player.avatarUrl}
              nickname={player.nickname}
              size="lg"
              side={side}
              pulse={litSide(side) && !ended && !isBanter}
            />
            <div className="w-full min-w-0 text-center">
              <p className="flex items-center justify-center gap-1.5">
                <span className="serif-display truncate text-sm font-bold text-amber-50">
                  {player.nickname ?? player.userId.slice(0, 8)}
                </span>
                <AdminBadge role={adminBadge?.role} title={adminBadge?.title} size="xs" />
                {status && status !== "offline" && (
                  <span className={`text-[10px] ${getStatusBadgeClass(status)}`} title={status === "in_match" ? "對局中" : "在線"}>
                    {getStatusIcon(status)}
                  </span>
                )}
                {currentSide === side && <span className={`text-[10px] ${accentText}`}>（你）</span>}
              </p>
              {rank && (
                <p className="mt-1 flex items-center justify-center gap-1.5">
                  <RankIcon mode={mode} rankTitle={rank.title} size="sm" />
                  <span className={`text-xs font-semibold ${rank.textClass}`}>{rank.title}</span>
                  <span className="font-mono text-[11px] text-slate-500">{player.mmr}</span>
                </p>
              )}
              <p className="mt-1 text-[11px] text-slate-500">
                {player.wins}勝{player.losses}負
                {moderation !== "active" && (
                  <span className="cinnabar-seal ml-1.5 rounded px-1 py-px text-[9px]">戒律中</span>
                )}
              </p>
              {(() => {
                const total = player.wins + player.losses;
                const spirit = total > 0 ? Math.round((player.wins / total) * 100) : 50;
                return (
                  <div className="mx-auto mt-1.5 w-full max-w-[9rem]">
                    <div className="flex justify-between text-[9px] text-slate-600">
                      <span>氣勢</span>
                      <span className="font-mono">{spirit}%</span>
                    </div>
                    <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full ${isPro ? "bg-gradient-to-r from-cyan-500 to-indigo-400" : "bg-gradient-to-r from-amber-500 to-rose-500"}`}
                        style={{ width: `${spirit}%` }}
                      />
                    </div>
                  </div>
                );
              })()}
              <p className="mt-1.5 hidden flex-wrap items-center justify-center gap-1 md:flex">
                {(isPro ? PRO_TRAITS : CON_TRAITS).map((t) => (
                  <span key={t} className="talisman-badge rounded-full px-1.5 py-px text-[9px]">
                    {t}
                  </span>
                ))}
              </p>
              {recent.length > 0 && (
                <p className="mt-1 flex items-center justify-center gap-1">
                  {recent.slice(0, 5).map((r, i) => (
                    <span key={i} className={`h-1.5 w-1.5 rounded-full ${RESULT_DOT[r] ?? "bg-slate-600"}`} />
                  ))}
                </p>
              )}
              {player.disconnected && !ended && (
                <p className="mt-1 text-[11px] text-orange-400">⚠ 已離席</p>
              )}
              <button
                onClick={() => onViewProfile(player.userId, side)}
                className="mt-1 text-[11px] text-slate-500 transition-colors hover:text-amber-200"
              >
                查看名帖
              </button>
            </div>
          </>
        ) : (
          <>
            {/* Empty seat */}
            <div className="relative mx-auto flex h-28 w-24 items-end justify-center opacity-50 md:h-44 md:w-32">
              <div className="absolute bottom-3 left-1/2 h-16 w-16 -translate-x-1/2 rounded-t-full border border-dashed border-slate-600/60 md:h-24 md:w-20 md:bottom-4" />
              <div className="absolute bottom-0 left-1/2 h-6 w-20 -translate-x-1/2 rounded-[50%] border border-dashed border-slate-600/50 md:h-8 md:w-28" />
              <span className="serif-display absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-sm text-slate-500">
                空席
              </span>
            </div>
            {isWaiting && !isParticipant && loggedIn && (
              <button
                onClick={() => onJoin(side)}
                disabled={actionLoading}
                className={`w-full max-w-[10rem] rounded-lg px-3 py-1.5 text-sm font-medium text-white transition-all hover:brightness-110 disabled:opacity-50 ${
                  isPro
                    ? "bg-gradient-to-r from-cyan-700 to-indigo-700"
                    : "bg-gradient-to-r from-amber-700 to-rose-800"
                }`}
              >
                {isPro ? "入正方席" : "入反方席"}
              </button>
            )}
            {isWaiting && !loggedIn && (
              <Link href="/auth/login" className="text-xs text-cyan-300 hover:underline">
                登入後入席
              </Link>
            )}
          </>
        )}
      </div>
    );
  };

  return (
    <div
      className={`scroll-card relative mt-4 overflow-hidden rounded-2xl p-4 transition-shadow duration-500 sm:p-5 ${
        urgent ? "shadow-[0_0_28px_-8px_rgba(225,29,72,0.5)]" : ""
      }`}
    >
      {/* Arena backdrop — moonlit ink mountains */}
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute left-1/2 top-2 h-16 w-16 -translate-x-[190%] rounded-full bg-[radial-gradient(circle,rgba(254,243,199,0.28),rgba(254,243,199,0.08)_45%,transparent_72%)] md:h-24 md:w-24" />
        <div className="absolute inset-x-0 bottom-0 h-1/2 bg-[radial-gradient(ellipse_60%_100%_at_20%_100%,rgba(15,30,55,0.55),transparent_70%),radial-gradient(ellipse_55%_90%_at_82%_100%,rgba(40,22,14,0.5),transparent_70%)]" />
        <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#030711] to-transparent" />
        <div className="absolute -left-10 top-1/3 h-40 w-40 rounded-full bg-cyan-500/[0.07] blur-3xl" />
        <div className="absolute -right-10 top-1/3 h-40 w-40 rounded-full bg-orange-500/[0.07] blur-3xl" />
        {urgent && <div className="absolute inset-0 animate-pulse bg-rose-900/[0.06]" />}
      </div>

      {/* Strike overlay — remounts per message id, plays once */}
      {lastStrike && (
        <div
          key={lastStrike.key}
          aria-hidden
          className={`duel-slash ${lastStrike.side === "pro" ? "duel-slash-left" : "duel-slash-right"}`}
        />
      )}

      <div className="relative grid grid-cols-2 items-start gap-3 md:grid-cols-[minmax(160px,220px)_minmax(0,1fr)_minmax(160px,220px)] md:gap-4">
        {renderSeat("pro", pro, proStatus, proRecentResults, proModeration, proAdminBadge)}

        {/* Centre arena — medallion, energy clash, countdown, topic scroll */}
        <div className="order-last col-span-2 md:order-none md:col-span-1">
          {/* 「對」 medallion */}
          <div className="relative z-[1] mx-auto flex h-14 w-14 items-center justify-center md:h-16 md:w-16">
            <div className={`absolute inset-0 rounded-full border ${ended ? "border-slate-600/40" : "border-amber-200/40"}`} />
            <div className={`absolute inset-1 rounded-full border border-dashed ${ended ? "border-slate-700/40" : "border-amber-200/25 duel-ring-spin"}`} />
            <span className={`serif-display text-2xl font-black md:text-3xl ${ended ? "text-slate-500" : "text-amber-200"}`}>
              對
            </span>
          </div>

          {/* Energy clash over the platform */}
          <div className="relative mx-auto mt-2 h-10 w-full max-w-md md:h-12">
            <div className="absolute bottom-0 left-1/2 h-5 w-[92%] -translate-x-1/2 rounded-[50%] border border-amber-100/15 bg-[radial-gradient(ellipse_at_center,rgba(254,243,199,0.06),transparent_70%)] md:h-6" />
            <div
              className={`absolute left-[6%] top-1/2 h-0.5 w-[38%] -translate-y-1/2 rounded-full bg-gradient-to-r from-transparent via-cyan-300/70 to-cyan-100/80 transition-opacity duration-500 ${
                !ended && litSide("pro") ? "opacity-90" : "opacity-15"
              }`}
            />
            <div
              className={`absolute right-[6%] top-1/2 h-0.5 w-[38%] -translate-y-1/2 rounded-full bg-gradient-to-l from-transparent via-amber-300/70 to-amber-100/80 transition-opacity duration-500 ${
                !ended && litSide("con") ? "opacity-90" : "opacity-15"
              }`}
            />
            <div
              className={`duel-clash-core absolute left-1/2 top-1/2 h-8 w-8 rounded-full md:h-10 md:w-10 ${
                ended
                  ? "hidden"
                  : urgent
                    ? "bg-[radial-gradient(circle,rgba(254,205,211,0.9),rgba(225,29,72,0.4)_45%,transparent_72%)]"
                    : "bg-[radial-gradient(circle,rgba(255,247,237,0.85),rgba(251,191,36,0.35)_40%,rgba(56,189,248,0.18)_60%,transparent_75%)]"
              }`}
            />
          </div>

          {/* Round + countdown mirror (DebateTimerPanel remains the full control) */}
          {secondsLeft !== null && !ended && (
            <div className="mt-1 text-center">
              {roundText && (
                <p className="text-[10px] font-semibold uppercase tracking-[0.3em] text-amber-200/70">{roundText}</p>
              )}
              <p
                className={`font-mono text-2xl font-bold tabular-nums md:text-3xl ${
                  urgent ? "animate-pulse text-red-400" : "text-amber-50"
                }`}
              >
                {fmtClock(secondsLeft)}
              </p>
            </div>
          )}

          {/* Topic scroll — 戰帖 */}
          <div className="relative mx-auto mt-2 flex max-w-md flex-col items-center justify-center rounded-xl border border-amber-100/15 bg-[#0a1020]/80 px-4 py-4 text-center">
            <p className="relative text-[10px] font-semibold uppercase tracking-[0.3em] text-amber-200/70">
              {isBanter ? "修嘴戰帖" : "論道戰帖"}・{mode === "debate" ? "論道" : "修嘴"}・1v1
            </p>
            <p className="serif-display relative mt-2 break-words text-base font-bold leading-snug text-amber-50 sm:text-lg">
              {topic ?? title ?? (isBanter ? "未命名修嘴" : "未命名論道")}
            </p>
            <div className="gold-divider relative mt-3 w-16" />
            <p className="relative mt-2 text-xs text-slate-400">
              {ended
                ? matchStatus === "cancelled"
                  ? "戰帖已撤"
                  : "戰局已收卷・等待天機裁決"
                : isWaiting
                  ? "靜候雙方入席"
                  : phaseLabel
                    ? `現下章節・「${phaseLabel}」`
                    : isBanter
                      ? "自由攻防・見招拆招"
                      : "論戰進行中"}
            </p>
            {isActive && !isBanter && currentTurnSide && (
              <p className={`relative mt-1 text-xs font-semibold ${currentTurnSide === "pro" ? "text-cyan-300" : "text-amber-300"}`}>
                {currentTurnSide === "pro" ? "青玉劍鳴・正方執言" : "朱砂符動・反方執言"}
              </p>
            )}
          </div>
        </div>

        {renderSeat("con", con, conStatus, conRecentResults, conModeration, conAdminBadge)}
      </div>
    </div>
  );
}
