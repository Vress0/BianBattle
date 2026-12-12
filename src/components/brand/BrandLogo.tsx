// 劍破陰陽 — BianBattle brand mark: a taiji (the two sides of a debate)
// inside a gold ring, pierced by a long sword that breaks out of the ring.
// Pure SVG so it stays crisp at any size and needs no image request.

import { brandSerif } from "@/lib/fonts/brand";

const GOLD = "#e8c468";
const CREAM = "#f3eee2";
const INK = "#0b0f1a";

export function BrandMark({ className = "h-8 w-8", title }: { className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={className}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      {/* Outer ring: thin gold line */}
      <circle cx="32" cy="32" r="29" fill="none" stroke={GOLD} strokeWidth="1.8" />
      {/* Taiji: cream upper-left, ink lower-right, dots stacked vertically */}
      <g transform="translate(32 32) rotate(180)">
        <circle r="24" fill={INK} />
        <path d="M0,-24 A24,24 0 0 1 0,24 A12,12 0 0 1 0,0 A12,12 0 0 0 0,-24 Z" fill={CREAM} />
        <circle cy="-12" r="3.4" fill={CREAM} />
        <circle cy="12" r="3.4" fill={INK} />
        <circle r="24" fill="none" stroke={GOLD} strokeWidth="1.1" />
      </g>
      {/* Long sword on the 45° diagonal: pommel lower-left, tip piercing the ring upper-right */}
      <g
        transform="translate(32 32) rotate(45)"
        fill={GOLD}
        stroke={INK}
        strokeWidth="1.2"
        strokeLinejoin="round"
        paintOrder="stroke"
      >
        <path d="M0,-33 L2,-29.5 L2,8.6 L-2,8.6 L-2,-29.5 Z" />
        <rect x="-8.5" y="8.6" width="17" height="3" rx="1.3" />
        <rect x="-1.4" y="11.6" width="2.8" height="8.6" rx="0.6" />
        <circle cy="22.6" r="2.4" />
      </g>
    </svg>
  );
}

interface BrandLogoProps {
  /** Mark size + wordmark size. */
  size?: "sm" | "md";
  className?: string;
}

/** The 劍破陰陽 wordmark alone: Cinzel, "Bian" cream + "Battle" gold. */
export function BrandWordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`${brandSerif.className} leading-none tracking-[0.02em] ${className}`}>
      <span style={{ color: CREAM }}>Bian</span>
      <span style={{ color: GOLD }}>Battle</span>
    </span>
  );
}

export default function BrandLogo({ size = "md", className = "" }: BrandLogoProps) {
  const mark = size === "sm" ? "h-7 w-7" : "h-9 w-9";
  const text = size === "sm" ? "text-base" : "text-[22px]";
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <BrandMark className={`${mark} shrink-0`} />
      <BrandWordmark className={text} />
    </span>
  );
}
