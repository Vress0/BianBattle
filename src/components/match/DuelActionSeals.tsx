"use client";

// 行動印章 — purely client-side visual categorisation. Selection only swaps
// the input placeholder; nothing extra is sent to the messages API and no
// schema changes are involved.

export type DuelActionKey = "argument" | "rebuttal" | "question" | "flaw";

export const DUEL_ACTION_PLACEHOLDERS: Record<DuelActionKey, string> = {
  argument: "請輸入你的核心論點…",
  rebuttal: "請輸入你的反駁…",
  question: "請提出追問…",
  flaw: "請指出對方破綻…",
};

const ACTIONS: {
  key: DuelActionKey;
  label: string;
  glyph: string;
  active: string;
  idle: string;
}[] = [
  {
    key: "argument",
    label: "論點",
    glyph: "論",
    active: "border-cyan-300/70 bg-cyan-500/15 text-cyan-100 shadow-[0_0_16px_-4px_rgba(56,189,248,0.6)]",
    idle: "border-cyan-800/40 text-cyan-300/60 hover:border-cyan-500/50 hover:text-cyan-200",
  },
  {
    key: "rebuttal",
    label: "反駁",
    glyph: "駁",
    active: "border-violet-300/70 bg-violet-500/15 text-violet-100 shadow-[0_0_16px_-4px_rgba(167,139,250,0.6)]",
    idle: "border-violet-800/40 text-violet-300/60 hover:border-violet-500/50 hover:text-violet-200",
  },
  {
    key: "question",
    label: "追問",
    glyph: "問",
    active: "border-emerald-300/70 bg-emerald-500/15 text-emerald-100 shadow-[0_0_16px_-4px_rgba(52,211,153,0.6)]",
    idle: "border-emerald-800/40 text-emerald-300/60 hover:border-emerald-500/50 hover:text-emerald-200",
  },
  {
    key: "flaw",
    label: "破綻",
    glyph: "破",
    active: "border-orange-300/70 bg-orange-500/15 text-orange-100 shadow-[0_0_16px_-4px_rgba(251,146,60,0.6)]",
    idle: "border-orange-800/40 text-orange-300/60 hover:border-orange-500/50 hover:text-orange-200",
  },
];

interface DuelActionSealsProps {
  selected: DuelActionKey;
  onSelect: (key: DuelActionKey) => void;
  /** True when the viewer can currently speak — seals are decorative otherwise */
  enabled: boolean;
  /** One-row toolbar layout (battle composer). */
  compact?: boolean;
}

export default function DuelActionSeals({ selected, onSelect, enabled, compact = false }: DuelActionSealsProps) {
  if (compact) {
    // One-row toolbar variant for the battle composer: same seals, ~32px tall.
    return (
      <div className="flex items-center gap-1.5" role="group" aria-label="出招類型">
        {ACTIONS.map((a) => {
          const isSelected = selected === a.key;
          return (
            <button
              key={a.key}
              type="button"
              onClick={() => enabled && onSelect(a.key)}
              disabled={!enabled}
              aria-pressed={isSelected}
              title={enabled ? DUEL_ACTION_PLACEHOLDERS[a.key] : "目前無法出招"}
              className={`group flex items-center gap-1 rounded-full py-0.5 pl-0.5 pr-2 transition-colors ${
                isSelected ? "bg-amber-100/[0.06]" : "hover:bg-amber-100/[0.04]"
              } ${enabled ? "" : "cursor-not-allowed opacity-40"}`}
            >
              <span
                className={`serif-display grid h-7 w-7 place-items-center rounded-full border-2 bg-[#0a1020] text-sm font-bold transition-all duration-200 ${
                  isSelected ? a.active : a.idle
                }`}
              >
                {a.glyph}
              </span>
              <span
                className={`text-[11px] font-semibold transition-colors ${
                  isSelected ? "text-amber-100" : "text-slate-500 group-hover:text-slate-300"
                }`}
              >
                {a.label}
              </span>
            </button>
          );
        })}
      </div>
    );
  }
  return (
    <div className="mt-4 flex items-start justify-center gap-4 sm:gap-6 lg:mt-1 lg:gap-4">
      {ACTIONS.map((a) => {
        const isSelected = selected === a.key;
        return (
          <button
            key={a.key}
            type="button"
            onClick={() => enabled && onSelect(a.key)}
            disabled={!enabled}
            aria-pressed={isSelected}
            title={enabled ? DUEL_ACTION_PLACEHOLDERS[a.key] : "目前無法出招"}
            className={`group flex flex-col items-center gap-1.5 lg:gap-1 ${enabled ? "" : "cursor-not-allowed opacity-40"}`}
          >
            <span
              className={`serif-display grid h-12 w-12 place-items-center rounded-full border-2 bg-[#0a1020] text-lg font-bold transition-all duration-200 sm:h-14 sm:w-14 sm:text-xl lg:h-10 lg:w-10 lg:text-base ${
                isSelected ? a.active : a.idle
              }`}
            >
              {a.glyph}
            </span>
            <span
              className={`text-xs font-semibold transition-colors lg:text-[11px] ${
                isSelected ? "text-amber-100" : "text-slate-500 group-hover:text-slate-300"
              }`}
            >
              {a.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
