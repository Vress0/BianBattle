"use client";

import { useEffect } from "react";
import type { ReactNode } from "react";

// 戰局判令 — the one modal shell for surrender/leave confirms, opponent
// disconnect alerts, and match results. Styled as a 天機判書: ink panel,
// hairline gold frame, corner flourishes, and a big rotated seal character.

export type ModalTone = "danger" | "warning" | "victory" | "neutral" | "info";

interface ModalButton {
  label: string;
  onClick: () => void;
  tone?: "danger" | "primary" | "ghost";
  disabled?: boolean;
}

interface MatchLifecycleModalProps {
  open: boolean;
  tone: ModalTone;
  /** Big seal character, e.g. 認 / 撤 / 勝 / 棄 / 收 / 離 / 歸 */
  seal: string;
  title: string;
  body: ReactNode;
  /** Extra emphasized line under the body, e.g. a countdown */
  countdownText?: string | null;
  primary?: ModalButton;
  secondary?: ModalButton;
  /** Info/result modals close on ESC + overlay click; confirms don't */
  dismissible: boolean;
  onClose: () => void;
}

const SEAL_TONE: Record<ModalTone, string> = {
  danger:  "border-rose-500/60 text-rose-300 shadow-[0_0_22px_-6px_rgba(225,29,72,0.5)]",
  warning: "border-amber-400/60 text-amber-300 shadow-[0_0_22px_-6px_rgba(251,191,36,0.45)]",
  victory: "border-amber-200/70 text-amber-100 shadow-[0_0_26px_-6px_rgba(254,243,199,0.55)]",
  neutral: "border-slate-500/60 text-slate-300",
  info:    "border-cyan-400/60 text-cyan-200 shadow-[0_0_22px_-6px_rgba(56,189,248,0.4)]",
};

const BTN_TONE: Record<NonNullable<ModalButton["tone"]>, string> = {
  danger:  "cinnabar-seal font-semibold",
  primary: "bg-gradient-to-r from-cyan-600 to-indigo-600 font-semibold text-white hover:brightness-110",
  ghost:   "border border-slate-700 text-slate-300 hover:border-amber-100/30 hover:bg-slate-800 hover:text-white",
};

export default function MatchLifecycleModal({
  open,
  tone,
  seal,
  title,
  body,
  countdownText,
  primary,
  secondary,
  dismissible,
  onClose,
}: MatchLifecycleModalProps) {
  useEffect(() => {
    if (!open || !dismissible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, dismissible, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-4">
      {/* Overlay */}
      <div
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
        onClick={dismissible ? onClose : undefined}
      />

      {/* 判書 panel */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="scroll-card relative w-full max-w-sm rounded-2xl p-6 text-center sm:max-w-md sm:p-8"
      >
        {/* Corner gold flourishes */}
        <span aria-hidden className="absolute left-2 top-2 h-4 w-4 border-l border-t border-amber-200/40" />
        <span aria-hidden className="absolute right-2 top-2 h-4 w-4 border-r border-t border-amber-200/40" />
        <span aria-hidden className="absolute bottom-2 left-2 h-4 w-4 border-b border-l border-amber-200/40" />
        <span aria-hidden className="absolute bottom-2 right-2 h-4 w-4 border-b border-r border-amber-200/40" />

        {dismissible && (
          <button
            onClick={onClose}
            aria-label="關閉"
            className="absolute right-3 top-3 rounded p-1 text-slate-500 transition-colors hover:text-white"
          >
            ✕
          </button>
        )}

        {/* Seal */}
        <div
          className={`serif-display mx-auto flex h-16 w-16 -rotate-6 items-center justify-center rounded-xl border-2 bg-[#0a1020] text-3xl font-black sm:h-20 sm:w-20 sm:text-4xl ${SEAL_TONE[tone]}`}
        >
          {seal}
        </div>

        <h2 className="serif-display mt-4 text-xl font-bold text-amber-50 sm:text-2xl">{title}</h2>
        <div className="gold-divider mx-auto mt-3 w-16" />
        <div className="mt-3 text-sm leading-relaxed text-slate-300">{body}</div>

        {countdownText && (
          <p className="mt-3 font-mono text-lg font-bold tabular-nums text-amber-200">{countdownText}</p>
        )}

        {(primary || secondary) && (
          <div className="mt-6 flex flex-col justify-center gap-2.5 sm:flex-row">
            {secondary && (
              <button
                onClick={secondary.onClick}
                disabled={secondary.disabled}
                className={`rounded-xl px-5 py-3 text-sm transition-colors disabled:opacity-50 ${BTN_TONE[secondary.tone ?? "ghost"]}`}
              >
                {secondary.label}
              </button>
            )}
            {primary && (
              <button
                onClick={primary.onClick}
                disabled={primary.disabled}
                className={`rounded-xl px-5 py-3 text-sm transition-colors disabled:opacity-50 ${BTN_TONE[primary.tone ?? "primary"]}`}
              >
                {primary.label}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
