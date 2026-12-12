"use client";

import type { ReactNode } from "react";
import type { ResolvedPhase } from "@/lib/debate-formats";

type Urgency = "normal" | "warn30" | "warn10" | "final5" | "expired" | "loading";

interface DebateTimerPanelProps {
  currentPhase: string | null;
  currentTurnSide: string | null;
  phaseIndex: number;
  /** This match's phases (from phase_config; classic flow for legacy rows). */
  phases: ResolvedPhase[];
  /** Server-anchored countdown computed by MatchRoom; null until first tick. */
  secondsLeft: number | null;
  /** "pro" | "con" for players, null for spectators. */
  currentUserSide: string | null;
  isPlayer: boolean;
  isAdvancing: boolean;
  /** Side held by the AI opponent, if any. */
  aiSide?: "pro" | "con" | null;
  /** Topic heading shown above the phase line, so 辯題 and 階段 share one card. */
  header?: ReactNode;
  /** Action row (end phase / AI status), rendered under the phase nodes. */
  children?: ReactNode;
}

function urgencyOf(secondsLeft: number | null): Urgency {
  if (secondsLeft === null) return "loading";
  if (secondsLeft <= 0) return "expired";
  if (secondsLeft <= 5) return "final5";
  if (secondsLeft <= 10) return "warn10";
  if (secondsLeft <= 30) return "warn30";
  return "normal";
}

function fmtCountdown(secondsLeft: number | null): string {
  if (secondsLeft === null) return "--:--";
  const s = Math.max(0, secondsLeft);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

// Role-aware reminder text (spec: 自己 / 對手 / 觀戰 各不同)
function reminderText(
  urgency: Urgency,
  isMyTurn: boolean,
  isPlayer: boolean,
  turnLabel: string,
  phase: ResolvedPhase | null,
  aiTurn: boolean
): string {
  if (urgency === "expired") return "時間到，切換回合中…";
  if (phase?.kind === "prep") return "準備階段，整理論點";
  if (aiTurn && isPlayer) return "AI 對手發言中";
  if (phase?.alternating && isPlayer) return isMyTurn ? "輪到你（一問一答）" : "等待對方回應";
  if (!isPlayer) {
    if (urgency === "warn10" || urgency === "final5") return "本回合即將結束";
    return `目前輪到${turnLabel}發言`;
  }
  if (isMyTurn) {
    switch (urgency) {
      case "final5":  return "最後 5 秒，請盡快送出";
      case "warn10":  return "剩餘 10 秒，請準備收尾";
      case "warn30":  return "剩餘 30 秒，請整理重點";
      default:        return "輪到你發言";
    }
  }
  switch (urgency) {
    case "final5":  return "對手即將結束發言";
    case "warn10":  return "對手剩餘 10 秒";
    case "warn30":  return "對手剩餘 30 秒";
    default:        return "等待對手發言";
  }
}

const PANEL_CLASS: Record<Urgency, string> = {
  loading: "border-slate-700/60",
  normal:  "border-cyan-800/40",
  warn30:  "border-amber-700/60 shadow-lg shadow-amber-900/20",
  warn10:  "border-orange-600/60 shadow-lg shadow-orange-900/30",
  final5:  "border-red-600/70 shadow-xl shadow-red-900/40",
  expired: "border-slate-600/60",
};

const TIMER_CLASS: Record<Urgency, string> = {
  loading: "text-slate-500",
  normal:  "text-cyan-200",
  warn30:  "text-amber-300",
  warn10:  "scale-110 text-orange-300 drop-shadow-[0_0_10px_rgba(251,146,60,0.5)]",
  final5:  "scale-125 animate-pulse text-red-400 drop-shadow-[0_0_12px_rgba(248,113,113,0.6)]",
  expired: "text-slate-400",
};

export default function DebateTimerPanel({
  currentPhase,
  currentTurnSide,
  phaseIndex,
  phases,
  secondsLeft,
  currentUserSide,
  isPlayer,
  isAdvancing,
  aiSide = null,
  header,
  children,
}: DebateTimerPanelProps) {
  const totalPhases = phases.length;
  const phase = phases[phaseIndex] ?? null;
  const phaseLabel = phase?.label ?? currentPhase ?? "—";
  const isPrep = phase?.kind === "prep";
  const sideName = (s: string | null) => (s === "pro" ? "正方" : s === "con" ? "反方" : "—");
  const turnLabel = isPrep
    ? "雙方準備"
    : phase?.alternating
      ? `${sideName(currentTurnSide)}${currentTurnSide === phase.leadSide ? "提問" : "作答"}`
      : sideName(currentTurnSide);
  const isMyTurn = isPlayer && !isPrep && currentUserSide !== null && currentTurnSide === currentUserSide;
  const aiTurn = !isPrep && aiSide !== null && currentTurnSide === aiSide;
  const urgency = urgencyOf(secondsLeft);
  const reminder = reminderText(urgency, isMyTurn, isPlayer, turnLabel, phase, aiTurn);

  // Overall progress: completed phases + elapsed fraction of the current one
  const duration = phase?.durationSeconds ?? 60;
  const fraction =
    secondsLeft === null ? 0 : Math.min(1, Math.max(0, 1 - secondsLeft / duration));
  const progressPct = Math.min(100, ((phaseIndex + fraction) / totalPhases) * 100);

  return (
    <div
      className={`rounded-2xl border bg-[#0a1020] p-4 transition-colors duration-300 sm:p-5 lg:rounded-xl lg:p-3 ${PANEL_CLASS[urgency]}`}
    >
      <div className="flex items-start justify-between gap-x-4">
        {/* Topic + phase + turn */}
        <div className="min-w-0 flex-1">
          {header}
          <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 ${header ? "mt-2 lg:mt-1.5" : ""}`}>
            <span className="rounded border border-amber-200/20 px-1.5 py-px text-[10px] font-semibold tracking-[0.2em] text-amber-200/70">
              第 {Math.min(phaseIndex + 1, totalPhases)}/{totalPhases} 階段
            </span>
            <span className="serif-display text-base font-bold text-amber-50 lg:text-sm">「{phaseLabel}」</span>
            <span
              className={`text-sm font-medium lg:text-xs ${
                isPrep ? "text-slate-300" : currentTurnSide === "pro" ? "text-cyan-300" : "text-amber-300"
              }`}
            >
              {isPrep ? turnLabel : `輪到${turnLabel}`}
              {isMyTurn && <span className="ml-1 text-xs text-green-400">（你）</span>}
              {aiTurn && <span className="ml-1 text-xs text-cyan-200">（AI）</span>}
            </span>
          </div>
          {phase?.hint && <p className="mt-0.5 text-[11px] text-slate-500 lg:hidden">{phase.hint}</p>}
        </div>

        {/* Countdown */}
        <div className="shrink-0 text-right">
          <p
            className={`font-mono text-3xl font-bold tabular-nums transition-all duration-300 sm:text-4xl lg:text-3xl ${TIMER_CLASS[urgency]}`}
          >
            {fmtCountdown(secondsLeft)}
          </p>
          <p
            className={`mt-1 text-xs font-medium sm:text-sm lg:text-xs ${
              urgency === "final5"
                ? "text-red-400"
                : urgency === "warn10"
                  ? "text-orange-300"
                  : urgency === "warn30"
                    ? "text-amber-300"
                    : urgency === "expired"
                      ? "text-slate-400"
                      : "text-slate-500"
            }`}
          >
            {urgency === "expired" && isAdvancing ? "時間到，切換回合中…" : reminder}
          </p>
          {urgency === "expired" && (
            <span className="cinnabar-seal mt-1 inline-block -rotate-3 rounded px-2 py-0.5 text-[10px] font-bold">
              時間到
            </span>
          )}
        </div>
      </div>

      {/* Progress bar */}
      <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-slate-800 lg:mt-2 lg:h-1">
        <div
          className={`h-full rounded-full transition-all duration-500 ${
            urgency === "final5"
              ? "bg-red-500"
              : urgency === "warn10"
                ? "bg-orange-500"
                : urgency === "warn30"
                  ? "bg-amber-500"
                  : "bg-gradient-to-r from-cyan-500 to-indigo-500"
          }`}
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Phase nodes */}
      <div className="mt-3 flex items-center justify-between gap-1 lg:mt-2">
        {phases.map((p, i) => {
          const done = i < phaseIndex;
          const current = i === phaseIndex;
          return (
            <div key={`${p.key}-${i}`} className="flex min-w-0 flex-1 flex-col items-center gap-1" title={`${p.label}・${p.durationSeconds} 秒`}>
              <span
                className={`h-3 w-3 rotate-45 rounded-[3px] border transition-all duration-300 lg:h-2.5 lg:w-2.5 ${
                  current
                    ? `scale-110 ${p.leadSide === "pro" ? "border-cyan-300 bg-cyan-400/30" : p.leadSide === "con" ? "border-amber-300 bg-amber-400/30" : "border-slate-300 bg-slate-400/30"} shadow-[0_0_8px_rgba(254,243,199,0.55)]`
                    : done
                      ? "border-amber-200/40 bg-amber-200/15"
                      : "border-slate-700 bg-transparent"
                }`}
              />
              <span
                className={`hidden truncate text-[10px] sm:block lg:hidden xl:block ${
                  current ? "font-semibold text-white" : done ? "text-slate-500" : "text-slate-600"
                }`}
              >
                {p.label}
              </span>
            </div>
          );
        })}
      </div>
      {children}
    </div>
  );
}
