import Link from "next/link";

export default function HomeCTA() {
  return (
    <div className="scroll-card relative overflow-hidden rounded-3xl px-6 py-14 text-center sm:py-16">
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -left-16 top-1/2 h-56 w-56 -translate-y-1/2 rounded-full bg-cyan-600/12 blur-3xl" />
        <div className="absolute -right-16 top-1/2 h-56 w-56 -translate-y-1/2 rounded-full bg-amber-500/12 blur-3xl" />
      </div>

      <div className="relative">
        <p className="text-xs font-semibold uppercase tracking-[0.3em] text-amber-200/85">戰帖已備</p>
        <h2 className="serif-display mt-2 text-3xl font-bold text-amber-50 md:text-4xl">準備好登壇論道了嗎？</h2>
        <div className="gold-divider mx-auto mt-4 w-16" />
        <p className="mx-auto mt-4 max-w-md text-slate-400">
          選一個立場，進入房間，讓你的觀點上場。
        </p>
        <div className="mx-auto mt-8 flex max-w-lg flex-col justify-center gap-3 sm:flex-row">
          <Link
            href="/rooms/debate"
            className="flex-1 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 px-6 py-3 font-semibold text-white shadow-lg shadow-cyan-950/50 transition-all hover:brightness-110"
          >
            進入論道堂
          </Link>
          <Link
            href="/rooms/banter"
            className="flex-1 rounded-xl bg-gradient-to-r from-amber-600 to-rose-700 px-6 py-3 font-semibold text-amber-50 shadow-lg shadow-rose-950/50 transition-all hover:brightness-110"
          >
            進入修嘴場
          </Link>
          <Link
            href="/ranked"
            className="flex-1 rounded-xl border border-amber-100/20 px-6 py-3 font-semibold text-amber-100/90 transition-all hover:border-amber-100/40 hover:bg-amber-100/5 hover:text-amber-50"
          >
            查看境界榜
          </Link>
        </div>
      </div>
    </div>
  );
}
