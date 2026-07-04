"use client";

import { useState } from "react";

// 全站修士頭像 — plain <img> (Supabase Storage host isn't in next/image
// remotePatterns), graceful fallback to the nickname's first character
// (「修」 when nameless), side-tinted ring glow for pro/con contexts.

interface UserAvatarProps {
  avatarUrl?: string | null;
  nickname?: string | null;
  size?: "xs" | "sm" | "md" | "lg" | "xl" | "2xl";
  side?: "pro" | "con" | null;
  /** Ring pulses — e.g. the side currently speaking in the duel HUD */
  pulse?: boolean;
  className?: string;
}

const SIZE_CLASS: Record<NonNullable<UserAvatarProps["size"]>, string> = {
  xs: "h-5 w-5 text-[10px]",
  sm: "h-7 w-7 text-xs",
  md: "h-10 w-10 text-sm",
  lg: "h-14 w-14 text-lg",
  xl: "h-20 w-20 text-2xl",
  "2xl": "h-28 w-28 text-3xl",
};

function ringClass(side: "pro" | "con" | null | undefined): string {
  if (side === "pro") return "ring-cyan-300/50 shadow-[0_0_12px_-3px_rgba(56,189,248,0.55)]";
  if (side === "con") return "ring-amber-300/50 shadow-[0_0_12px_-3px_rgba(251,146,60,0.55)]";
  return "ring-amber-100/25";
}

export default function UserAvatar({
  avatarUrl,
  nickname,
  size = "md",
  side = null,
  pulse = false,
  className = "",
}: UserAvatarProps) {
  const [broken, setBroken] = useState(false);

  const sizeCls = SIZE_CLASS[size];
  const ring = ringClass(side);
  const fallbackChar = (nickname?.trim()?.charAt(0) || "修").toUpperCase();
  const showImage = !!avatarUrl && avatarUrl.trim() !== "" && !broken;

  const shell = `relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full ring-1 ${ring} ${
    pulse ? "animate-pulse" : ""
  } ${sizeCls} ${className}`;

  if (showImage) {
    return (
      <span className={shell}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={avatarUrl!}
          alt={`${nickname ?? "修士"}的頭像`}
          loading="lazy"
          onError={() => setBroken(true)}
          className="h-full w-full object-cover"
        />
      </span>
    );
  }

  return (
    <span
      className={`${shell} bg-gradient-to-br ${
        side === "pro"
          ? "from-cyan-800 to-indigo-900 text-cyan-100"
          : side === "con"
            ? "from-amber-800 to-rose-900 text-amber-100"
            : "from-slate-700 to-slate-900 text-amber-100"
      } font-bold`}
      aria-label={`${nickname ?? "修士"}的頭像`}
    >
      {fallbackChar}
    </span>
  );
}
