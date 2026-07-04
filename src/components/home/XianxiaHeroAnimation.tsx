"use client";

import { useEffect, useRef } from "react";

interface XianxiaHeroAnimationProps {
  isQuickHovering?: boolean;
  isSearching?: boolean;
}

const TALISMANS = [
  { text: "論點", className: "xianxia-video-talisman xianxia-video-talisman-left xianxia-video-talisman-one" },
  { text: "反駁", className: "xianxia-video-talisman xianxia-video-talisman-right xianxia-video-talisman-two" },
  { text: "追問", className: "xianxia-video-talisman xianxia-video-talisman-left xianxia-video-talisman-three" },
  { text: "破綻", className: "xianxia-video-talisman xianxia-video-talisman-right xianxia-video-talisman-four" },
];

export default function XianxiaHeroAnimation({
  isQuickHovering = false,
  isSearching = false,
}: XianxiaHeroAnimationProps) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (!videoRef.current) {
      return;
    }

    videoRef.current.playbackRate = isSearching ? 1.35 : 1;
  }, [isSearching]);

  return (
    <div
      className={[
        "xianxia-stage xianxia-video-stage relative mx-auto aspect-[16/9] w-full max-w-[42rem] overflow-hidden rounded-2xl border border-amber-100/10 bg-[#030711] shadow-2xl shadow-black/50",
        isQuickHovering ? "is-quick-hovering" : "",
        isSearching ? "is-searching" : "",
      ].join(" ")}
      aria-label="月下雲海法壇，修仙者以劍氣與法陣交鋒"
    >
      <video
        ref={videoRef}
        className="xianxia-video"
        autoPlay
        loop
        muted
        playsInline
        preload="metadata"
        poster="/xianxia/hero-duel-poster.png"
      >
        <source src="/xianxia/hero-duel.mp4" type="video/mp4" />
      </video>

      <div aria-hidden className="xianxia-video-vignette" />
      <div aria-hidden className="xianxia-video-moonwash" />
      <div aria-hidden className="xianxia-video-array-pulse" />
      <div aria-hidden className="xianxia-video-clash xianxia-video-clash-one" />
      <div aria-hidden className="xianxia-video-clash xianxia-video-clash-two" />
      <div aria-hidden className="xianxia-video-sword-streak xianxia-video-sword-streak-left" />
      <div aria-hidden className="xianxia-video-sword-streak xianxia-video-sword-streak-right" />

      {TALISMANS.map((item) => (
        <div key={item.text} className={item.className} aria-hidden>
          <span>{item.text}</span>
        </div>
      ))}

      <div className="pointer-events-none absolute inset-x-0 bottom-5 z-10 flex justify-center px-6">
        <div className="xianxia-status rounded-full border border-amber-100/20 bg-[#030711]/70 px-4 py-1.5 text-xs font-medium tracking-[0.22em] text-amber-100/75 backdrop-blur">
          {isSearching ? "正在尋找道友..." : "雲海論道台"}
        </div>
      </div>
    </div>
  );
}
