"use client";

import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import Link from "next/link";
import {
  ALL_DEBATE_RANKS,
  ALL_BANTER_RANKS,
  getDebateRankFromMmr,
  getBanterRankFromMmr,
  unifiedRankProgressPercent,
  unifiedMmrToNextRank,
} from "@/lib/rank";
import type { DebateRankInfo, BanterRankInfo } from "@/lib/rank";
import type { UnifiedRankTier } from "@/lib/constants";
import RankIcon from "@/components/brand/RankIcon";

type RealmMode = "debate" | "banter";
type AnyRankInfo = DebateRankInfo | BanterRankInfo;

// Static maps for active-state ring/glow — must be literal so Tailwind JIT detects them
const ACTIVE_RING: Record<UnifiedRankTier, string> = {
  qi_refining:           "ring-2 ring-slate-400/50 shadow-lg shadow-slate-400/10",
  foundation:            "ring-2 ring-green-400/50 shadow-lg shadow-green-400/10",
  golden_core:           "ring-2 ring-amber-400/50 shadow-lg shadow-amber-400/10",
  nascent_soul:          "ring-2 ring-cyan-400/50 shadow-lg shadow-cyan-400/10",
  spirit_transformation: "ring-2 ring-blue-400/50 shadow-lg shadow-blue-400/10",
  void_refining:         "ring-2 ring-violet-400/50 shadow-lg shadow-violet-400/10",
  integration:           "ring-2 ring-indigo-400/50 shadow-lg shadow-indigo-400/10",
  tribulation:           "ring-2 ring-red-400/50 shadow-lg shadow-red-400/10",
};

const DETAIL_GLOW: Record<UnifiedRankTier, string> = {
  qi_refining:           "shadow-slate-500/20",
  foundation:            "shadow-green-500/20",
  golden_core:           "shadow-amber-500/20",
  nascent_soul:          "shadow-cyan-500/20",
  spirit_transformation: "shadow-blue-500/20",
  void_refining:         "shadow-violet-500/20",
  integration:           "shadow-indigo-500/20",
  tribulation:           "shadow-red-500/20",
};

// Depth-darkening overlay per |offset| from center; hover lightens the
// clickable neighbours to hint they navigate.
const DIM_CLASS = [
  "opacity-0",
  "opacity-45 group-hover:opacity-25",
  "opacity-70 group-hover:opacity-55",
  "opacity-80",
];

// 3D ring slot for a card `offset` positions away from the selected one.
// Cards are persistent — only these transforms change — so every navigation
// reads as the ring rotating rather than a swap.
function slotStyle(offset: number): CSSProperties {
  const abs = Math.abs(offset);
  const dir = Math.sign(offset);
  if (abs > 2) {
    return {
      transform: `translate(calc(-50% + ${dir * 130}%), -50%) rotateY(${dir * -42}deg) scale(0.4)`,
      opacity: 0,
      zIndex: 0,
      pointerEvents: "none",
    };
  }
  const x = [0, 58, 100][abs];
  const rot = [0, 24, 34][abs];
  const scale = [1, 0.76, 0.58][abs];
  const opacity = [1, 0.92, 0.55][abs];
  return {
    transform: `translate(calc(-50% + ${dir * x}%), -50%) rotateY(${dir * -rot}deg) scale(${scale})`,
    opacity,
    zIndex: 30 - abs * 10,
  };
}

export interface RankedPlayerData {
  debateMmr: number;
  banterMmr: number;
  wins: number;
  losses: number;
}

export type RankedPlayerState =
  | { status: "ok"; player: RankedPlayerData }
  | { status: "anonymous" }
  | { status: "error" };

export default function RankedPageClient({ me }: { me: RankedPlayerState }) {
  const [activeMode, setActiveMode] = useState<RealmMode>("debate");
  const [selectedIdx, setSelectedIdx] = useState(0);

  const ranks: AnyRankInfo[] = activeMode === "debate" ? ALL_DEBATE_RANKS : ALL_BANTER_RANKS;
  const isFirst = selectedIdx === 0;
  const isLast = selectedIdx === ranks.length - 1;

  const modeLabel = activeMode === "debate" ? "論道境界" : "修嘴境界";
  const modeDesc =
    activeMode === "debate"
      ? "以邏輯、證據與反駁能力衡量你的辯論修為。"
      : "以反應、幽默與語言壓制力衡量你的唇槍舌戰修為。";

  const jumpTo = (idx: number) => setSelectedIdx(Math.max(0, Math.min(ranks.length - 1, idx)));
  const goNext = () => jumpTo(selectedIdx + 1);
  const goPrev = () => jumpTo(selectedIdx - 1);

  const switchMode = (mode: RealmMode) => {
    if (mode === activeMode) return;
    setActiveMode(mode);
    setSelectedIdx(0);
  };

  // Arrow-key navigation: ← previous realm, → next realm.
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA"].includes(target.tagName)) return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        setSelectedIdx((i) => Math.min(i + 1, ranks.length - 1));
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setSelectedIdx((i) => Math.max(i - 1, 0));
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [ranks.length]);

  const player = me.status === "ok" ? me.player : null;
  const debateRankInfo = player ? getDebateRankFromMmr(player.debateMmr) : null;
  const banterRankInfo = player ? getBanterRankFromMmr(player.banterMmr) : null;
  const decided = player ? player.wins + player.losses : 0;

  return (
    <div className="space-y-8">

      {/* ── Mode tabs ─────────────────────────────────────── */}
      <div className="flex flex-wrap gap-3">
        <button
          onClick={() => switchMode("debate")}
          className={`flex items-center gap-2 rounded-xl px-6 py-3 text-base font-semibold transition-all duration-200 ${
            activeMode === "debate"
              ? "bg-gradient-to-r from-cyan-600 to-indigo-600 text-white shadow-lg shadow-cyan-900/40"
              : "border border-amber-100/10 bg-[#0a1020]/75 text-slate-400 hover:border-cyan-300/30 hover:bg-cyan-300/10 hover:text-cyan-100"
          }`}
        >
          ⚖️ 論道境界
        </button>
        <button
          onClick={() => switchMode("banter")}
          className={`flex items-center gap-2 rounded-xl px-6 py-3 text-base font-semibold transition-all duration-200 ${
            activeMode === "banter"
              ? "bg-gradient-to-r from-amber-600 to-rose-700 text-amber-50 shadow-lg shadow-rose-900/40"
              : "border border-amber-100/10 bg-[#0a1020]/75 text-slate-400 hover:border-amber-300/30 hover:bg-amber-300/10 hover:text-amber-100"
          }`}
        >
          🔥 修嘴境界
        </button>
      </div>

      <p className="text-base text-slate-400">{modeDesc}</p>

      {/* ── Progress rail (8 nodes, click to jump) ────────── */}
      <div className="scroll-card overflow-x-auto rounded-2xl px-3 py-4 scrollbar-none sm:px-5">
        <div className="flex w-max min-w-full items-center justify-between">
          {ranks.map((r, i) => {
            const isActive = i === selectedIdx;
            const isPassed = i < selectedIdx;
            return (
              <div key={r.tier} className="flex shrink-0 items-center">
                <button
                  type="button"
                  onClick={() => jumpTo(i)}
                  aria-current={isActive ? "step" : undefined}
                  aria-label={`第 ${i + 1} 境：${r.title}`}
                  className="group flex flex-col items-center gap-1.5 px-1.5 py-1 sm:px-2.5"
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold transition-all duration-300 sm:h-9 sm:w-9 ${
                      isActive
                        ? `${r.borderClass} bg-slate-800 ${r.textClass} scale-110 animate-node-pulse ${ACTIVE_RING[r.tier]}`
                        : isPassed
                          ? `${r.borderClass} bg-slate-800/60 ${r.textClass} opacity-80 shadow-[0_0_8px_-1px_rgba(226,232,240,0.35)]`
                          : "border-slate-700 bg-slate-900 text-slate-600 group-hover:border-slate-600 group-hover:text-slate-400"
                    }`}
                  >
                    {i + 1}
                  </span>
                  <span
                    className={`whitespace-nowrap text-[11px] font-medium transition-colors duration-300 sm:text-xs ${
                      isActive ? r.textClass : isPassed ? "text-slate-400" : "text-slate-600 group-hover:text-slate-400"
                    }`}
                  >
                    {r.title}
                  </span>
                </button>
                {i < ranks.length - 1 && (
                  <span
                    className={`mb-4 h-0.5 w-5 shrink-0 rounded-full transition-colors duration-500 sm:w-9 ${
                      i < selectedIdx ? "bg-slate-500" : "bg-slate-800"
                    }`}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* ── 3D realm carousel ─────────────────────────────── */}
      <div key={activeMode} className="animate-rank-in-fade">
        <div
          aria-live="polite"
          onScroll={(e) => {
            // The stage clips overhanging side cards with overflow-hidden;
            // programmatic scrolls (find-in-page, scrollIntoView) could still
            // shift the hidden region and derail the ring — pin it.
            e.currentTarget.scrollLeft = 0;
            e.currentTarget.scrollTop = 0;
          }}
          className="relative h-[450px] overflow-hidden sm:h-[500px] md:h-[420px] lg:h-[450px] [perspective:1400px]"
        >
          {/* Ambient glow + slow-turning gold formation rings behind the ring */}
          <div
            className={`absolute left-1/2 top-1/2 h-64 w-64 -translate-x-1/2 -translate-y-1/2 rounded-full blur-3xl md:h-96 md:w-96 ${
              activeMode === "debate" ? "bg-cyan-500/12" : "bg-amber-500/12"
            }`}
          />
          <div
            aria-hidden
            className="absolute left-1/2 top-1/2 h-72 w-72 animate-array-spin rounded-full border border-amber-100/10 md:h-[26rem] md:w-[26rem]"
          />
          <div
            aria-hidden
            className="absolute left-1/2 top-1/2 h-56 w-56 rounded-full border border-dashed border-amber-100/[0.07] md:h-80 md:w-80"
            style={{ transform: "translate(-50%, -50%)" }}
          />
          {ranks.map((r, i) => {
            const offset = i - selectedIdx;
            const abs = Math.min(Math.abs(offset), 3);
            const isCenter = offset === 0;
            const clickable = !isCenter && abs <= 2;
            return (
              <div
                key={r.tier}
                aria-hidden={!isCenter}
                onClick={clickable ? () => jumpTo(i) : undefined}
                style={slotStyle(offset)}
                className={`group absolute left-1/2 top-1/2 w-[19rem] transform-gpu transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] sm:w-[26rem] md:w-[36rem] lg:w-[40rem] ${
                  clickable ? "cursor-pointer" : ""
                }`}
              >
                <RealmCard
                  rank={r}
                  nextRank={i < ranks.length - 1 ? ranks[i + 1]! : null}
                  index={i}
                  total={ranks.length}
                  mode={activeMode}
                  modeLabel={modeLabel}
                  isCenter={isCenter}
                  dimClass={DIM_CLASS[abs]!}
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* ── Controls: prev / next ──────────────────────────── */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={goPrev}
          disabled={isFirst}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-5 py-2.5 text-sm font-semibold transition-all duration-200 ${
            isFirst
              ? "cursor-not-allowed border-amber-100/10 text-slate-700"
              : "border-amber-100/15 text-slate-300 hover:border-amber-100/35 hover:bg-amber-100/[0.04] hover:text-amber-50 active:scale-95"
          }`}
        >
          <span aria-hidden="true">‹</span> 上一境界
        </button>

        <button
          type="button"
          onClick={goNext}
          disabled={isLast}
          className={`inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-sm font-semibold transition-all duration-200 ${
            isLast
              ? "cursor-not-allowed bg-slate-800 text-slate-600"
              : "bg-gradient-to-r from-yellow-500 to-amber-500 text-slate-950 shadow-lg shadow-amber-500/20 hover:brightness-110 active:scale-95"
          }`}
        >
          {isLast ? (
            <>✦ 最高境界</>
          ) : isFirst ? (
            <>開始旅程 <span aria-hidden="true">›</span></>
          ) : (
            <>下一境界 <span aria-hidden="true">›</span></>
          )}
        </button>
      </div>

      {/* ── Personal rank cards ───────────────────────────── */}
      <section>
        <h2 className="serif-display mb-4 text-lg font-semibold text-amber-50">目前境界</h2>
        {me.status === "anonymous" && (
          <div className="scroll-card rounded-2xl p-6 text-sm text-slate-300">
            登入後即可查看你的論道與修嘴境界。
            <Link href="/auth/login?next=/ranked" className="ml-2 text-amber-200 underline">登入</Link>
          </div>
        )}
        {me.status === "error" && (
          <div className="rounded-2xl border border-rose-300/20 bg-rose-500/10 p-6 text-sm text-rose-200" role="alert">
            暫時無法讀取你的境界資料，請稍後重新整理。
          </div>
        )}
        {player && debateRankInfo && banterRankInfo && (
          <>
            <div className="grid gap-5 md:grid-cols-2">
              <PersonalRankCard
                rankInfo={debateRankInfo}
                mmr={player.debateMmr}
                progress={unifiedRankProgressPercent(player.debateMmr)}
                toNext={unifiedMmrToNextRank(player.debateMmr)}
                color="indigo"
              />
              <PersonalRankCard
                rankInfo={banterRankInfo}
                mmr={player.banterMmr}
                progress={unifiedRankProgressPercent(player.banterMmr)}
                toNext={unifiedMmrToNextRank(player.banterMmr)}
                color="amber"
              />
            </div>
            <p className="mt-3 text-sm text-slate-400">
              真人對戰 {player.wins} 勝 {player.losses} 負
              {decided > 0 ? ` · 勝率 ${Math.round((player.wins / decided) * 1000) / 10}%` : " · 尚無勝負紀錄"}
              <Link href="/profile/growth" className="ml-3 text-amber-200 underline">查看修行紀錄與排位積分變化</Link>
            </p>
          </>
        )}
      </section>

      {/* ── Rules ─────────────────────────────────────────── */}
      <section className="scroll-card rounded-2xl p-6">
        <h2 className="serif-display mb-4 font-semibold text-amber-50">排位規則</h2>
        <ul className="space-y-2 text-sm text-slate-400">
          {[
            "只有「快速匹配」的真人對戰計入排位；AI 練習、自建房間與好友約戰只記勝負，不影響 MMR",
            "MMR 採 Elo 制（K=32）：勝利加分、敗場扣分，擊敗高分對手加得更多，平手依雙方差距微調",
            "論道（正式辯論）的勝負由天機判官裁決決定；投降或逾時離場直接判負",
            "每場只結算一次，由伺服器原子化寫入；玩家無法自行修改 MMR 或戰績",
            "論道境界與修嘴境界完全獨立計算，新玩家起始 MMR 為 1000",
          ].map((rule) => (
            <li key={rule} className="flex gap-2">
              <span className="text-yellow-400">▸</span>
              {rule}
            </li>
          ))}
        </ul>
      </section>

      {/* ── Start buttons ─────────────────────────────────── */}
      <div className="flex flex-col gap-3 sm:flex-row">
        <Link
          href="/rooms/debate"
          className="flex-1 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 py-3 text-center font-semibold text-white transition-all hover:brightness-110"
        >
          開始論道排位
        </Link>
        <Link
          href="/rooms/banter"
          className="flex-1 rounded-xl bg-gradient-to-r from-amber-600 to-rose-700 py-3 text-center font-semibold text-amber-50 transition-all hover:brightness-110"
        >
          開始唇槍舌戰排位
        </Link>
      </div>
    </div>
  );
}

// ─── Realm card (one slot of the 3D ring) ────────────────────────────────────

interface RealmCardProps {
  rank: AnyRankInfo;
  nextRank: AnyRankInfo | null;
  index: number;
  total: number;
  mode: RealmMode;
  modeLabel: string;
  isCenter: boolean;
  dimClass: string;
}

function RealmCard({ rank, nextRank, index, total, mode, modeLabel, isCenter, dimClass }: RealmCardProps) {
  const mmrRange =
    rank.maxMmr !== null
      ? `${rank.minMmr.toLocaleString()}–${rank.maxMmr.toLocaleString()} MMR`
      : `${rank.minMmr.toLocaleString()}+ MMR`;

  return (
    <div
      className={`relative overflow-hidden rounded-3xl border-2 bg-[#0a1020] p-5 shadow-2xl md:p-7 ${rank.borderClass} ${
        isCenter ? `${DETAIL_GLOW[rank.tier]} transition-transform duration-300 hover:scale-[1.015]` : ""
      }`}
    >
      {/* Full detail — drives the card height; fades out when not center */}
      <div className={`transition-opacity duration-300 ${isCenter ? "opacity-100" : "opacity-0"}`}>
        <div className="mb-4 flex items-center justify-between gap-3">
          <p className="text-xs font-semibold uppercase tracking-widest text-slate-500">{modeLabel}</p>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-amber-100/15 bg-[#060a14]/80 px-3 py-1 text-xs font-semibold text-slate-300">
            第 {index + 1} / {total} 境
          </span>
        </div>

        <div className="flex flex-col items-center gap-5 text-center md:flex-row md:items-center md:gap-7 md:text-left">
          <RankIcon
            mode={mode}
            rankTitle={rank.title}
            size="hero"
            className={`border-2 bg-slate-950/60 ${rank.borderClass} ${isCenter ? ACTIVE_RING[rank.tier] : ""}`}
          />

          <div className="flex-1 space-y-3">
            <h2 className={`text-3xl font-bold leading-none md:text-5xl ${rank.textClass}`}>
              {rank.title}
            </h2>
            <p className="font-mono text-sm text-slate-400 md:text-base">{mmrRange}</p>
            <p className="text-base leading-relaxed text-slate-300 md:text-lg">{rank.description}</p>

            <div className="pt-1">
              {nextRank ? (
                <div className="inline-flex flex-wrap items-center gap-2 rounded-xl border border-amber-100/15 bg-[#060a14]/70 px-4 py-2.5 text-sm">
                  <span className="text-slate-500">下一境界</span>
                  <span className={`font-bold ${nextRank.textClass}`}>{nextRank.title}</span>
                  <span className="text-slate-700">·</span>
                  <span className="font-mono text-slate-400">
                    還差 {nextRank.minMmr - rank.minMmr} MMR
                  </span>
                </div>
              ) : (
                <span className="inline-flex items-center gap-2 rounded-xl border border-yellow-800/60 bg-yellow-950/30 px-4 py-2.5 text-sm font-semibold text-yellow-400">
                  ✦ 已達最高境界
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Side-card preview — big centered icon + name; cross-fades with the
          full detail as the card rotates through the center slot */}
      <div
        className={`absolute inset-0 flex flex-col items-center justify-center gap-4 transition-opacity duration-300 ${
          isCenter ? "pointer-events-none opacity-0" : "opacity-100"
        }`}
      >
        <RankIcon
          mode={mode}
          rankTitle={rank.title}
          size="hero"
          className={`border-2 bg-slate-950/60 ${rank.borderClass}`}
        />
        <p className={`text-2xl font-bold md:text-3xl ${rank.textClass}`}>{rank.title}</p>
      </div>

      {/* Depth dim — darker the further from center; lightens on hover */}
      <div className={`pointer-events-none absolute inset-0 bg-slate-950 transition-opacity duration-500 ${dimClass}`} />
    </div>
  );
}

// ─── Personal rank card ──────────────────────────────────────────────────────

interface PersonalRankCardProps {
  rankInfo: DebateRankInfo | BanterRankInfo;
  mmr: number;
  progress: number;
  toNext: number;
  color: "indigo" | "amber";
}

function PersonalRankCard({ rankInfo, mmr, progress, toNext, color }: PersonalRankCardProps) {
  const border = color === "indigo" ? "border-cyan-900/50" : "border-amber-900/50";
  const accent = color === "indigo" ? "text-cyan-300" : "text-amber-300";
  const glow = color === "indigo" ? "shadow-lg shadow-cyan-950/40" : "shadow-lg shadow-rose-950/40";
  const bar =
    color === "indigo"
      ? "bg-gradient-to-r from-cyan-500 to-indigo-400"
      : "bg-gradient-to-r from-amber-500 to-yellow-400";

  return (
    <div className={`rounded-2xl border bg-gradient-to-br from-[#0a1020] to-[#02040a] p-6 ${border} ${glow}`}>
      <p className={`text-xs font-semibold uppercase tracking-widest ${accent}`}>{rankInfo.realmType}</p>
      <div className="mt-5 flex items-center gap-5">
        <RankIcon
          mode={rankInfo.mode}
          rankTitle={rankInfo.title}
          size="2xl"
          className={`border ${border}`}
        />
        <div>
          <p className={`text-3xl font-bold ${rankInfo.textClass}`}>{rankInfo.title}</p>
          <p className="mt-1 font-mono text-base text-slate-400">{mmr.toLocaleString()} MMR</p>
        </div>
      </div>
      <p className="mt-4 text-sm leading-relaxed text-slate-500">{rankInfo.description}</p>
      <div className="mt-5">
        <div className="mb-2 flex justify-between text-xs text-slate-500">
          <span>境界進度</span>
          {toNext > 0 ? (
            <span>距下一境界 <span className="font-mono text-slate-400">{toNext} MMR</span></span>
          ) : (
            <span className="text-yellow-400">已達最高境界</span>
          )}
        </div>
        <div className="h-2.5 overflow-hidden rounded-full bg-[#060a14]">
          <div
            className={`h-full rounded-full transition-all ${bar}`}
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>
    </div>
  );
}
