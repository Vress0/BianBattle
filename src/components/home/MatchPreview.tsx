// Decorative mock of a live ranked match — pure UI, no data wiring.
export default function MatchPreview() {
  return (
    <div className="relative">
      {/* Glow orbs behind the card */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -left-8 top-8 h-40 w-40 rounded-full bg-indigo-600/25 blur-3xl" />
        <div className="absolute -right-8 bottom-8 h-40 w-40 rounded-full bg-amber-500/20 blur-3xl" />
      </div>

      <div className="relative rounded-3xl border border-slate-700/70 bg-slate-900/80 p-5 shadow-2xl shadow-indigo-950/40 backdrop-blur transition-transform duration-300 sm:p-6 lg:rotate-1 lg:hover:rotate-0">
        {/* VS medallion */}
        <div className="absolute -top-4 left-1/2 -translate-x-1/2 rounded-full bg-gradient-to-r from-indigo-500 via-violet-500 to-amber-500 px-4 py-1 text-xs font-black tracking-widest text-white shadow-lg shadow-violet-900/50">
          VS
        </div>

        {/* Status bar */}
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-red-800/60 bg-red-950/40 px-2.5 py-1 font-semibold text-red-400">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-500" />
              LIVE
            </span>
            <span className="text-slate-500">排位 1v1・回合 2/3・反駁</span>
          </div>
          <span className="rounded-md border border-slate-700 bg-slate-800/80 px-2 py-1 font-mono text-slate-300">
            ⏱ 00:47
          </span>
        </div>

        {/* Topic */}
        <div className="mt-4 rounded-xl border border-slate-700/60 bg-slate-800/50 px-4 py-3">
          <p className="text-[11px] font-semibold uppercase tracking-widest text-slate-500">辯論主題</p>
          <p className="mt-1 text-sm font-semibold text-white sm:text-base">AI 是否應該擁有投票權？</p>
        </div>

        {/* Pro side (left) */}
        <div className="mt-4 flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 text-sm font-bold text-white">
            V
          </span>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-white">Vress0</span>
              <span className="rounded-full bg-indigo-500/20 px-2 py-0.5 font-medium text-indigo-300">正方</span>
              <span className="font-mono text-slate-500">1,234 MMR</span>
            </p>
            <p className="mt-1.5 rounded-2xl rounded-tl-sm border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-2.5 text-sm leading-relaxed text-slate-200">
              AI 可協助擴展民主參與，但不應直接取代人類意志。
            </p>
          </div>
        </div>

        {/* Con side (right) */}
        <div className="mt-4 flex items-start justify-end gap-3">
          <div className="min-w-0 text-right">
            <p className="flex flex-wrap items-center justify-end gap-2 text-xs">
              <span className="font-mono text-slate-500">1,198 MMR</span>
              <span className="rounded-full bg-amber-500/20 px-2 py-0.5 font-medium text-amber-300">反方</span>
              <span className="font-semibold text-white">TestPlayer</span>
            </p>
            <p className="mt-1.5 rounded-2xl rounded-tr-sm border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-left text-sm leading-relaxed text-slate-200">
              投票權必須建立在責任能力上，AI 無法承擔政治後果。
            </p>
          </div>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-amber-500 to-orange-600 text-sm font-bold text-slate-950">
            T
          </span>
        </div>

        {/* Typing indicator */}
        <div className="mt-3 flex items-center justify-end gap-2 pr-12 text-xs text-slate-500">
          <span>TestPlayer 正在輸入</span>
          <span className="flex items-center gap-1">
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-amber-400 [animation-delay:-0.3s]" />
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-amber-400 [animation-delay:-0.15s]" />
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-amber-400" />
          </span>
        </div>

        {/* AI judge footer */}
        <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-slate-700/60 bg-slate-800/50 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-700/80 text-base">⚖️</span>
            <div>
              <p className="text-xs font-semibold text-white">AI 裁判</p>
              <p className="text-xs text-slate-400">雙方正在交鋒中⋯⋯</p>
            </div>
          </div>
          <span className="animate-pulse rounded-full border border-violet-700/60 bg-violet-950/40 px-2.5 py-1 text-[11px] font-semibold text-violet-300">
            評分中
          </span>
        </div>
      </div>
    </div>
  );
}
