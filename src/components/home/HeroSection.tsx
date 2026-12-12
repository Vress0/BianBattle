"use client";

import type { MouseEvent } from "react";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import XianxiaHeroAnimation from "@/components/home/XianxiaHeroAnimation";
import { BrandWordmark } from "@/components/brand/BrandLogo";

const TRUST_CHIPS = ["⚖️ AI 裁判", "🎙️ 語音輸入", "⚡ 即時攻防", "🏆 境界排位"];

export default function HeroSection() {
  const router = useRouter();
  const [isQuickHovering, setIsQuickHovering] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const navigationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (navigationTimerRef.current) {
        clearTimeout(navigationTimerRef.current);
      }
    };
  }, []);

  function handleQuickMatchClick(event: MouseEvent<HTMLAnchorElement>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }

    event.preventDefault();

    if (isSearching) {
      return;
    }

    setIsSearching(true);
    navigationTimerRef.current = setTimeout(() => {
      router.push("/rooms/debate");
    }, 850);
  }

  return (
    <section className="xianxia-hero relative overflow-hidden">
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_68%_12%,rgba(250,244,204,0.11),transparent_25%),radial-gradient(ellipse_at_50%_70%,rgba(14,165,233,0.10),transparent_42%),linear-gradient(180deg,#07101f_0%,#040711_46%,#02040a_100%)]" />
        <div className="absolute inset-x-0 bottom-0 h-44 bg-[radial-gradient(ellipse_at_50%_100%,rgba(226,232,240,0.12),transparent_58%)] blur-2xl" />
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-amber-100/30 to-transparent" />
      </div>

      <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-6 pb-20 pt-14 md:pt-20 lg:grid-cols-[1.05fr_1fr] lg:gap-10">
        <div className="text-center lg:text-left">
          <div className="inline-flex items-center gap-2.5 rounded-full border border-cyan-200/20 bg-slate-950/55 py-1.5 pl-2 pr-4 backdrop-blur">
            <Image
              src="/icons/bianbattle-icon.png"
              alt="BianBattle 吉娃娃吉祥物"
              width={28}
              height={28}
              className="rounded-full ring-1 ring-cyan-200/50"
            />
            <span className="text-sm text-cyan-100/85">真人線上論道對戰平台</span>
          </div>

          <h1 className="mt-5 whitespace-nowrap text-5xl drop-shadow-[0_0_28px_rgba(232,196,104,0.25)] sm:text-6xl md:text-7xl">
            <BrandWordmark />
          </h1>

          <p className="mt-4 text-xl font-semibold text-slate-100 md:text-2xl">
            以言為劍<span className="text-slate-600">，</span>
            <span className="text-cyan-300">登壇論道</span>
            <span className="text-slate-600">，</span>AI 裁決
          </p>

          <p className="mx-auto mt-5 max-w-xl leading-relaxed text-slate-400 lg:mx-0">
            建立房間、選擇立場、開始攻防。從正式辯論到嘴砲快打，把論點化成劍氣，用邏輯、反應與表達力打上排行榜。
          </p>

          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row lg:justify-start">
            <Link
              href="/rooms/debate"
              aria-busy={isSearching}
              onClick={handleQuickMatchClick}
              onMouseEnter={() => setIsQuickHovering(true)}
              onMouseLeave={() => setIsQuickHovering(false)}
              onFocus={() => setIsQuickHovering(true)}
              onBlur={() => setIsQuickHovering(false)}
              className="xianxia-quick-cta group relative overflow-hidden rounded-xl border border-amber-100/30 bg-gradient-to-r from-[#173449] via-[#1f3658] to-[#6f4c1d] px-12 py-3.5 text-center font-semibold text-white shadow-lg shadow-black/40 transition-all hover:border-amber-100/60 hover:brightness-110 active:scale-95"
            >
              <span aria-hidden className="xianxia-cta-rune xianxia-cta-rune-left">令</span>
              <span aria-hidden className="xianxia-cta-rune xianxia-cta-rune-right">劍</span>
              <span aria-hidden className="absolute inset-y-0 -left-10 w-8 rotate-12 bg-amber-100/25 transition-transform duration-500 group-hover:translate-x-56" />
              <span className="relative">快速論道</span> <span aria-hidden="true" className="relative">›</span>
            </Link>
            <Link
              href="/rooms/banter"
              className="rounded-xl border border-amber-200/25 bg-slate-950/55 px-7 py-3.5 text-center font-semibold text-amber-100 backdrop-blur transition-all hover:border-amber-200/45 hover:bg-amber-950/20 hover:text-white active:scale-95"
            >
              嘴砲鬥法
            </Link>
          </div>

          <div className="mt-8 flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm text-slate-500 lg:justify-start">
            {TRUST_CHIPS.map((chip) => (
              <span key={chip}>{chip}</span>
            ))}
          </div>
        </div>

        <XianxiaHeroAnimation isQuickHovering={isQuickHovering} isSearching={isSearching} />
      </div>
    </section>
  );
}
