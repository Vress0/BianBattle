import Link from "next/link";

export default function HomeCTA() {
  return (
    <div className="relative overflow-hidden rounded-3xl border border-slate-800 bg-gradient-to-b from-slate-900 to-slate-950 px-6 py-14 text-center sm:py-16">
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -left-16 top-1/2 h-56 w-56 -translate-y-1/2 rounded-full bg-indigo-600/15 blur-3xl" />
        <div className="absolute -right-16 top-1/2 h-56 w-56 -translate-y-1/2 rounded-full bg-amber-500/15 blur-3xl" />
      </div>

      <div className="relative">
        <h2 className="text-3xl font-bold text-white md:text-4xl">準備好開戰了嗎？</h2>
        <p className="mx-auto mt-3 max-w-md text-slate-400">
          選一個立場，進入房間，讓你的觀點上場。
        </p>
        <div className="mx-auto mt-8 flex max-w-lg flex-col justify-center gap-3 sm:flex-row">
          <Link
            href="/rooms/debate"
            className="flex-1 rounded-xl bg-indigo-600 px-6 py-3 font-semibold text-white shadow-lg shadow-indigo-900/40 transition-all hover:bg-indigo-500 hover:shadow-indigo-800/40"
          >
            進入辯論房
          </Link>
          <Link
            href="/rooms/banter"
            className="flex-1 rounded-xl bg-amber-500 px-6 py-3 font-semibold text-slate-950 shadow-lg shadow-amber-900/40 transition-all hover:bg-amber-400 hover:shadow-amber-800/40"
          >
            進入嘴砲房
          </Link>
          <Link
            href="/ranked"
            className="flex-1 rounded-xl border border-slate-700 px-6 py-3 font-semibold text-slate-300 transition-all hover:border-slate-500 hover:bg-slate-800 hover:text-white"
          >
            查看排位
          </Link>
        </div>
      </div>
    </div>
  );
}
