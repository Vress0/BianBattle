"use client";

import { useEffect, useState } from "react";

export const REDUCE_MOTION_KEY = "bb-reduce-motion";

/** Applies the saved preference before paint (inlined in <head>). */
export const REDUCE_MOTION_BOOT_SCRIPT = `try{if(localStorage.getItem("${REDUCE_MOTION_KEY}")==="true")document.documentElement.dataset.reduceMotion="true"}catch(e){}`;

/**
 * 減少動畫：turns off decorative animations / transitions site-wide
 * (html[data-reduce-motion="true"], see globals.css). The OS-level
 * prefers-reduced-motion setting is honoured as well.
 */
export default function MotionToggle({ variant = "icon" }: { variant?: "icon" | "menu" }) {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReduced(document.documentElement.dataset.reduceMotion === "true");
  }, []);

  function toggle() {
    const next = !reduced;
    setReduced(next);
    if (next) document.documentElement.dataset.reduceMotion = "true";
    else delete document.documentElement.dataset.reduceMotion;
    try {
      window.localStorage.setItem(REDUCE_MOTION_KEY, next ? "true" : "false");
    } catch {
      // best effort
    }
  }

  const label = reduced ? "動畫：已減少" : "動畫：完整";
  if (variant === "menu") {
    return (
      <button
        type="button"
        onClick={toggle}
        aria-pressed={reduced}
        className="flex w-full items-center justify-between rounded-xl border border-transparent px-4 py-3 text-sm font-medium text-slate-300 hover:bg-slate-800/60"
      >
        <span>減少動畫</span>
        <span className="text-xs text-slate-500">{reduced ? "開" : "關"}</span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={reduced}
      title={label}
      aria-label="減少動畫"
      className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-amber-100/10 text-sm text-slate-400 transition-colors hover:text-amber-50"
    >
      <span aria-hidden="true">{reduced ? "◌" : "✦"}</span>
    </button>
  );
}
