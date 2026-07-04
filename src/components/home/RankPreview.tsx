import Link from "next/link";
import RankIcon from "@/components/brand/RankIcon";
import { ALL_DEBATE_RANKS, ALL_BANTER_RANKS } from "@/lib/rank";

interface RealmLineProps {
  mode: "debate" | "banter";
}

function RealmLine({ mode }: RealmLineProps) {
  const isDebate = mode === "debate";
  const ranks = isDebate ? ALL_DEBATE_RANKS : ALL_BANTER_RANKS;
  // Entry, midpoint, and peak of the realm ladder. The md/lg/xl trio is too
  // wide for a 375px viewport, so mobile gets a smaller sm/md/lg trio.
  const milestones = [
    { rank: ranks[0]!, size: "md" as const, mobileSize: "sm" as const, stage: 1 },
    { rank: ranks[4]!, size: "lg" as const, mobileSize: "md" as const, stage: 5 },
    { rank: ranks[7]!, size: "xl" as const, mobileSize: "lg" as const, stage: 8 },
  ];

  const border = isDebate ? "border-cyan-900/50 hover:border-cyan-600/50" : "border-amber-900/50 hover:border-rose-600/50";
  const glow = isDebate ? "hover:shadow-cyan-900/30" : "hover:shadow-rose-900/30";
  const accent = isDebate ? "text-cyan-300" : "text-amber-300";
  const linkColor = isDebate ? "text-cyan-300 hover:text-cyan-200" : "text-amber-300 hover:text-amber-200";

  return (
    <div
      className={`flex flex-col rounded-3xl border bg-gradient-to-b from-slate-900 to-slate-950 p-6 shadow-xl transition-all duration-200 hover:-translate-y-1 hover:shadow-2xl ${border} ${glow}`}
    >
      <p className={`text-xs font-semibold uppercase tracking-[0.25em] ${accent}`}>
        {isDebate ? "DEBATE REALM" : "BANTER REALM"}
      </p>
      <h3 className="serif-display mt-1 text-xl font-bold text-amber-50">{isDebate ? "論道境界" : "修嘴境界"}</h3>
      <p className="mt-1 text-sm text-slate-400">
        {isDebate ? "以邏輯與論證修行，步步登仙。" : "以反應與幽默修煉，渡劫飛升。"}
      </p>

      {/* Milestone icons: entry → mid → peak, ascending size */}
      <div className="mt-6 flex items-end justify-center gap-2 sm:gap-4">
        {milestones.map((m, i) => (
          <div key={m.rank.tier} className="flex items-end gap-2 sm:gap-4">
            {i > 0 && <span className="pb-8 text-lg text-slate-600 sm:pb-10">→</span>}
            <div className="flex flex-col items-center gap-2">
              <span className="sm:hidden">
                <RankIcon mode={mode} rankTitle={m.rank.title} size={m.mobileSize} />
              </span>
              <span className="hidden sm:inline">
                <RankIcon mode={mode} rankTitle={m.rank.title} size={m.size} />
              </span>
              <p className={`text-xs font-semibold sm:text-sm ${m.rank.textClass}`}>{m.rank.title}</p>
              <p className="text-[10px] text-slate-600">第 {m.stage} 境</p>
            </div>
          </div>
        ))}
      </div>

      {/* Full ladder path */}
      <p className="mt-5 text-center text-xs leading-relaxed text-slate-500">
        {ranks.map((r) => r.title).join("・")}
      </p>

      <Link
        href="/ranked"
        className={`mt-5 inline-flex items-center justify-center gap-1 text-sm font-semibold transition-colors ${linkColor}`}
      >
        查看完整境界 <span aria-hidden="true">›</span>
      </Link>
    </div>
  );
}

export default function RankPreview() {
  return (
    <div className="grid gap-5 md:grid-cols-2">
      <RealmLine mode="debate" />
      <RealmLine mode="banter" />
    </div>
  );
}
