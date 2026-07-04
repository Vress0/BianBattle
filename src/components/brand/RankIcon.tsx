"use client";

import Image from "next/image";
import { useState } from "react";

// Actual filenames in /public/icons/banter-ranks/ (築基 ≠ 筑基)
const BANTER_FILE: Record<string, string> = {
  練氣: "練氣",
  築基: "築基",
  筑基: "築基",
  金丹: "金丹",
  元嬰: "元嬰",
  化神: "化神",
  煉虛: "煉虛",
  合體: "合體",
  渡劫: "渡劫",
};

const DEBATE_FILE: Record<string, string> = {
  人仙: "人仙",
  地仙: "地仙",
  天仙: "天仙",
  金仙: "金仙",
  太乙金仙: "太乙金仙",
  大羅金仙: "大羅金仙",
  準聖: "準聖",
  聖人: "聖人",
};

type IconSize = "sm" | "md" | "lg" | "xl" | "2xl" | "hero";

// Image pixel size (inside container). Source PNGs are 1254×1254, so even
// "hero" (288 → 576w retina variant) stays well below the source resolution.
const SIZE_PX: Record<IconSize, number> = { sm: 28, md: 40, lg: 64, xl: 96, "2xl": 128, hero: 288 };
// Tailwind padding class per size
const PAD_CLASS: Record<IconSize, string> = { sm: "p-1", md: "p-1.5", lg: "p-2", xl: "p-3", "2xl": "p-3", hero: "p-3 sm:p-4" };
// Container border-radius per size
const ROUND_CLASS: Record<IconSize, string> = { sm: "rounded-lg", md: "rounded-xl", lg: "rounded-xl", xl: "rounded-2xl", "2xl": "rounded-2xl", hero: "rounded-3xl" };
// hero renders inside a responsive square so the artwork can be a big
// centerpiece on desktop without overflowing narrow cards on mobile.
const HERO_BOX = "h-40 w-40 sm:h-48 sm:w-48 md:h-56 md:w-56 lg:h-64 lg:w-64";

interface Props {
  mode: "debate" | "banter";
  rankTitle: string;
  size?: IconSize;
  className?: string;
}

export default function RankIcon({ mode, rankTitle, size = "md", className = "" }: Props) {
  const [failed, setFailed] = useState(false);

  const px = SIZE_PX[size];
  const pad = PAD_CLASS[size];
  const round = ROUND_CLASS[size];
  const isHero = size === "hero";
  const fallback = mode === "debate" ? "⚖️" : "🔥";
  const fileMap = mode === "debate" ? DEBATE_FILE : BANTER_FILE;
  const fileName = fileMap[rankTitle];

  // Dark container wraps the image to provide context/contrast for the
  // (now transparent-background) rank artwork.
  const containerClass = `inline-flex shrink-0 items-center justify-center bg-slate-800 ${round} ${pad} ${isHero ? HERO_BOX : ""} ${className}`;

  if (failed || !fileName) {
    return (
      <span
        className={containerClass}
        style={{ fontSize: isHero ? 110 : px * 0.68, lineHeight: 1 }}
        aria-label={`${rankTitle} 境界圖示`}
      >
        {fallback}
      </span>
    );
  }

  const folder = mode === "debate" ? "debate-ranks" : "banter-ranks";

  return (
    <span className={containerClass} aria-label={`${rankTitle} 境界圖示`}>
      <Image
        src={`/icons/${folder}/transparent/${fileName}.png`}
        alt={`${rankTitle} 境界圖示`}
        width={px}
        height={px}
        quality={isHero ? 92 : 75}
        className={`shrink-0 object-contain brightness-110 contrast-110 saturate-125 ${
          isHero
            ? "h-full w-full drop-shadow-[0_6px_16px_rgba(0,0,0,0.5)]"
            : "drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]"
        }`}
        onError={() => setFailed(true)}
      />
    </span>
  );
}
