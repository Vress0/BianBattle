import Image from "next/image";
import Link from "next/link";
import MatchPreview from "@/components/home/MatchPreview";

const TRUST_CHIPS = ["⚖️ AI 裁判", "🎙️ 語音輸入", "⚡ 即時攻防", "🏆 境界排位"];

export default function HeroSection() {
  return (
    <section className="relative overflow-hidden">
      {/* Backdrop: debate-blue vs banter-amber split, grid pattern fading from center */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -left-40 -top-40 h-[28rem] w-[28rem] rounded-full bg-indigo-600/20 blur-3xl" />
        <div className="absolute -right-40 -top-32 h-[28rem] w-[28rem] rounded-full bg-amber-500/15 blur-3xl" />
        <div className="absolute left-1/2 top-1/2 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full bg-violet-600/10 blur-3xl" />
        <div className="absolute inset-0 bg-[linear-gradient(to_right,rgba(148,163,184,0.06)_1px,transparent_1px),linear-gradient(to_bottom,rgba(148,163,184,0.06)_1px,transparent_1px)] bg-[size:44px_44px] [mask-image:radial-gradient(ellipse_65%_65%_at_50%_35%,black,transparent)]" />
      </div>

      <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-6 pb-20 pt-14 md:pt-20 lg:grid-cols-[1.05fr_1fr] lg:gap-10">
        {/* Brand copy */}
        <div className="text-center lg:text-left">
          <div className="inline-flex items-center gap-2.5 rounded-full border border-slate-700/70 bg-slate-900/70 py-1.5 pl-2 pr-4 backdrop-blur">
            <Image
              src="/icons/bianbattle-icon.png"
              alt="BianBattle 吉娃娃吉祥物"
              width={28}
              height={28}
              className="rounded-full ring-1 ring-violet-500/50"
            />
            <span className="text-sm text-slate-300">真人線上辯論對戰平台</span>
          </div>

          <h1 className="mt-5 bg-gradient-to-r from-indigo-300 via-white to-amber-300 bg-clip-text text-6xl font-bold tracking-tight text-transparent md:text-7xl lg:text-8xl">
            BianBattle
          </h1>

          <p className="mt-4 text-xl font-semibold text-slate-200 md:text-2xl">
            真人開戰<span className="text-slate-600">，</span>
            <span className="text-violet-400">AI 裁決</span>
            <span className="text-slate-600">，</span>境界升階
          </p>

          <p className="mx-auto mt-5 max-w-xl leading-relaxed text-slate-400 lg:mx-0">
            建立房間、選擇立場、開始攻防。從正式辯論到嘴砲快打，用你的邏輯、反應與表達力打上排行榜。
          </p>

          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row lg:justify-start">
            <Link
              href="/rooms/debate"
              className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-7 py-3.5 text-center font-semibold text-white shadow-lg shadow-indigo-900/50 transition-all hover:brightness-110 hover:shadow-indigo-800/50 active:scale-95"
            >
              立即開戰 <span aria-hidden="true">›</span>
            </Link>
            <Link
              href="/ranked"
              className="rounded-xl border border-slate-700 bg-slate-900/60 px-7 py-3.5 text-center font-semibold text-slate-300 backdrop-blur transition-all hover:border-slate-500 hover:bg-slate-800 hover:text-white active:scale-95"
            >
              查看排位境界
            </Link>
          </div>

          <div className="mt-8 flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm text-slate-500 lg:justify-start">
            {TRUST_CHIPS.map((chip) => (
              <span key={chip}>{chip}</span>
            ))}
          </div>
        </div>

        {/* Mock live match */}
        <MatchPreview />
      </div>
    </section>
  );
}
