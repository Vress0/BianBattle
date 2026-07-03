// Mock AI judge scorecard — pure UI, no AI API wiring.
const SCORES = [
  { label: "邏輯完整度", value: 82, bar: "bg-gradient-to-r from-indigo-500 to-violet-400" },
  { label: "反駁有效性", value: 76, bar: "bg-gradient-to-r from-violet-500 to-fuchsia-400" },
  { label: "表達清晰度", value: 88, bar: "bg-gradient-to-r from-cyan-500 to-sky-400" },
];

const AI_ROLES = ["AI 主持", "AI 裁判", "賽後分析", "訓練建議"];

export default function AiJudgePreview() {
  return (
    <div className="grid items-center gap-10 lg:grid-cols-2">
      {/* Copy */}
      <div>
        <p className="text-xs font-semibold uppercase tracking-widest text-violet-400">AI COACH</p>
        <h2 className="mt-2 text-2xl font-bold leading-snug text-white md:text-3xl">
          AI 不替你吵，但會幫你看懂勝負
        </h2>
        <p className="mt-4 leading-relaxed text-slate-400">
          BianBattle 的 AI 可擔任主持、裁判與賽後教練，協助整理論點、指出漏洞、分析攻防節奏，讓每一場對戰都能變成訓練。
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          {AI_ROLES.map((role) => (
            <span
              key={role}
              className="rounded-full border border-violet-800/60 bg-violet-950/30 px-3.5 py-1.5 text-sm font-medium text-violet-300"
            >
              {role}
            </span>
          ))}
        </div>
      </div>

      {/* Mock judge panel */}
      <div className="relative">
        <div aria-hidden className="pointer-events-none absolute -inset-4">
          <div className="absolute right-4 top-0 h-32 w-32 rounded-full bg-violet-600/20 blur-3xl" />
        </div>
        <div className="relative rounded-3xl border border-slate-700/70 bg-slate-900/80 p-6 shadow-2xl shadow-violet-950/30 backdrop-blur">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-800 text-lg">⚖️</span>
              <p className="font-bold text-white">AI Judge</p>
            </div>
            <span className="rounded-full border border-violet-700/60 bg-violet-950/40 px-2.5 py-1 text-[11px] font-semibold text-violet-300">
              賽後分析
            </span>
          </div>

          <div className="mt-5 space-y-4">
            {SCORES.map((s) => (
              <div key={s.label}>
                <div className="mb-1.5 flex items-center justify-between text-sm">
                  <span className="text-slate-300">{s.label}</span>
                  <span className="font-mono font-semibold text-white">{s.value}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                  <div className={`h-full rounded-full ${s.bar}`} style={{ width: `${s.value}%` }} />
                </div>
              </div>
            ))}
          </div>

          <div className="mt-5 rounded-xl border-l-2 border-yellow-500/70 bg-slate-800/60 px-4 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-yellow-400">建議</p>
            <p className="mt-1 text-sm leading-relaxed text-slate-300">
              你的例證不足，但反應速度很好。
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
