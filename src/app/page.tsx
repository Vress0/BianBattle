import HeroSection from "@/components/home/HeroSection";
import ModeCard from "@/components/home/ModeCard";
import FeatureCard from "@/components/home/FeatureCard";
import RankPreview from "@/components/home/RankPreview";
import AiJudgePreview from "@/components/home/AiJudgePreview";
import HomeCTA from "@/components/home/HomeCTA";

const FEATURES = [
  { icon: "劍", title: "真人即時對戰", desc: "不是單機練習，而是和真人即時攻防。" },
  { icon: "判", title: "AI 裁判與分析", desc: "AI 協助整理觀點、判斷攻防、提供賽後回饋。" },
  { icon: "壇", title: "辯論房 / 嘴砲房雙模式", desc: "想正式論戰或輕鬆嘴砲，都有對應戰場。" },
  { icon: "境", title: "境界排位系統", desc: "用 MMR 升境界，從新手一路打到最高境界。" },
  { icon: "聲", title: "語音輸入", desc: "用說的也能快速輸入，攻防節奏更快。" },
  { icon: "榜", title: "戰績與排行榜", desc: "勝敗累積，證明你的嘴強與邏輯。" },
];

const BATTLE_MODES = [
  { name: "1v1 單挑", desc: "最純粹的正反對決。", players: 1, available: true },
  { name: "3v3 小隊戰", desc: "分工立論、反駁與總結，考驗團隊默契。", players: 3, available: false },
  { name: "5v5 大亂鬥", desc: "多人觀點交鋒，讓戰場更混亂也更精彩。", players: 5, available: false },
];

interface SectionHeaderProps {
  eyebrow: string;
  title: string;
  desc?: string;
}

function SectionHeader({ eyebrow, title, desc }: SectionHeaderProps) {
  return (
    <div className="mb-8 text-center">
      <p className="text-xs font-semibold uppercase tracking-[0.3em] text-amber-200/85">{eyebrow}</p>
      <h2 className="serif-display mt-2 text-2xl font-bold text-amber-50 md:text-3xl">{title}</h2>
      <div className="gold-divider mx-auto mt-3 w-16" />
      {desc && <p className="mx-auto mt-3 max-w-xl text-slate-400">{desc}</p>}
    </div>
  );
}

export default function Home() {
  return (
    <main className="ink-mist-bg min-h-screen bg-slate-950 text-white">
      <HeroSection />

      {/* ── Quick battle ──────────────────────────────────── */}
      <section className="mx-auto max-w-6xl px-6 pt-4">
        <SectionHeader
          eyebrow="QUICK MATCH"
          title="快速開戰"
          desc="兩種戰場，選你的主場。"
        />
        <div className="grid gap-5 md:grid-cols-2">
          <ModeCard
            type="debate"
            title="⚖️ 辯論房・論道堂"
            description="正式回合制論道，立論、反駁、攻防與總結，AI 主持與裁判全程參與，以邏輯與表達修行。"
            features={["回合制", "立論・反駁・總結", "AI 主持", "AI 裁判", "排位"]}
            href="/rooms/debate"
            buttonLabel="進入論道堂"
          />
          <ModeCard
            type="banter"
            title="🔥 嘴砲房・修嘴場"
            description="快速攻防、幽默反應、輕鬆開嘴。不用長篇大論，比的是臨場反應與語言壓制力。"
            features={["快速攻防", "幽默反應", "輕鬆對戰", "臨場反應", "排位"]}
            href="/rooms/banter"
            buttonLabel="進入修嘴場"
          />
        </div>
      </section>

      {/* ── Why BianBattle ────────────────────────────────── */}
      <section className="mx-auto max-w-6xl px-6 pt-24">
        <SectionHeader
          eyebrow="FEATURES"
          title="為什麼要用 BianBattle？"
          desc="從開房到賽後分析，整套對戰體驗都為「吵得更有水準」而設計。"
        />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <FeatureCard key={f.title} icon={f.icon} title={f.title} desc={f.desc} />
          ))}
        </div>
      </section>

      {/* ── Battle modes ──────────────────────────────────── */}
      <section className="mx-auto max-w-6xl px-6 pt-24">
        <SectionHeader
          eyebrow="MATCH MODES"
          title="對戰模式"
          desc="從單挑到團戰，規模自己選。"
        />
        <div className="grid gap-5 md:grid-cols-3">
          {BATTLE_MODES.map((m) => (
            <div
              key={m.name}
              className="scroll-card scroll-card-hover group relative rounded-3xl p-6 hover:-translate-y-1"
            >
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-xl font-bold text-white">{m.name}</h3>
                {m.available ? (
                  <span className="shrink-0 rounded-full border border-emerald-300/25 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
                    已開放
                  </span>
                ) : (
                  <span className="shrink-0 rounded-full border border-amber-100/12 bg-[#0a1020]/80 px-2.5 py-1 text-[11px] font-semibold text-slate-500">
                    即將開放
                  </span>
                )}
              </div>

              {/* Formation: N vs N dots */}
              <div className="mt-5 flex items-center gap-3">
                <span className="flex gap-1.5">
                  {Array.from({ length: m.players }).map((_, i) => (
                    <span key={i} className="h-3 w-3 rounded-full bg-sky-500 shadow-sm shadow-sky-500/50" />
                  ))}
                </span>
                <span className="text-xs font-black tracking-widest text-amber-200/50">對</span>
                <span className="flex gap-1.5">
                  {Array.from({ length: m.players }).map((_, i) => (
                    <span key={i} className="h-3 w-3 rounded-full bg-amber-500 shadow-sm shadow-amber-500/50" />
                  ))}
                </span>
              </div>

              <p className="mt-4 text-sm leading-relaxed text-slate-400">{m.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── Rank realm preview ────────────────────────────── */}
      <section className="mx-auto max-w-6xl px-6 pt-24">
        <SectionHeader
          eyebrow="RANKED"
          title="打上你的境界"
          desc="論道靠邏輯，修嘴靠反應。兩條境界，兩種強者。"
        />
        <RankPreview />
      </section>

      {/* ── AI judge ──────────────────────────────────────── */}
      <section className="mx-auto max-w-6xl px-6 pt-24">
        <AiJudgePreview />
      </section>

      {/* ── Final CTA ─────────────────────────────────────── */}
      <section className="mx-auto max-w-6xl px-6 py-24">
        <HomeCTA />
      </section>
    </main>
  );
}
