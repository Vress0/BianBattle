import Link from "next/link";
import type { RoomType } from "@/types";

interface ModeCardProps {
  type: RoomType;
  title: string;
  description: string;
  features: string[];
  href: string;
  buttonLabel: string;
}

export default function ModeCard({
  type,
  title,
  description,
  features,
  href,
  buttonLabel,
}: ModeCardProps) {
  const isDebate = type === "debate";

  // 論道 = 青玉劍氣 (cyan/jade), 修嘴 = 朱砂火符 (amber/cinnabar)
  const accentColor = isDebate ? "text-cyan-300" : "text-amber-300";
  const borderColor = isDebate
    ? "border-cyan-900/50 hover:border-cyan-500/40"
    : "border-amber-900/50 hover:border-rose-500/40";
  const gradientBg = isDebate
    ? "from-cyan-950/40 to-[#050b18]"
    : "from-amber-950/40 to-[#0d0710]";
  const hoverGlow = isDebate
    ? "hover:shadow-2xl hover:shadow-cyan-900/40"
    : "hover:shadow-2xl hover:shadow-rose-900/40";
  const orb = isDebate ? "bg-cyan-500/15" : "bg-amber-500/15";
  const buttonClass = isDebate
    ? "bg-gradient-to-r from-cyan-600 to-indigo-600 hover:brightness-110 text-white shadow-lg shadow-cyan-950/50"
    : "bg-gradient-to-r from-amber-600 to-rose-700 hover:brightness-110 text-amber-50 shadow-lg shadow-rose-950/50";
  const tagClass = isDebate
    ? "border-cyan-800/50 bg-cyan-950/40 text-cyan-200"
    : "border-amber-800/50 bg-amber-950/40 text-amber-200";

  return (
    <div
      className={`group relative flex flex-col overflow-hidden rounded-3xl border bg-gradient-to-br p-6 transition-all duration-300 hover:-translate-y-1 sm:p-7 ${borderColor} ${gradientBg} ${hoverGlow}`}
    >
      {/* Corner glow orb */}
      <div
        aria-hidden
        className={`pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full opacity-70 blur-3xl transition-all duration-300 group-hover:scale-125 group-hover:opacity-100 ${orb}`}
      />

      <div className="relative">
        <div className={`mb-1 text-xs font-semibold uppercase tracking-[0.25em] ${accentColor}`}>
          {isDebate ? "DEBATE・論道堂" : "BANTER・修嘴場"}
        </div>
        <h3 className="serif-display text-2xl font-bold text-amber-50 sm:text-3xl">{title}</h3>
        <p className="mt-3 leading-relaxed text-slate-400">{description}</p>

        <div className="mt-5 flex flex-wrap gap-2">
          {features.map((f) => (
            <span
              key={f}
              className={`rounded-full border px-3 py-1 text-xs font-medium ${tagClass}`}
            >
              {f}
            </span>
          ))}
        </div>
      </div>

      <Link
        href={href}
        className={`relative mt-7 inline-flex items-center justify-center gap-1 rounded-xl px-5 py-3 font-semibold transition-all active:scale-95 ${buttonClass}`}
      >
        {buttonLabel} <span aria-hidden="true">›</span>
      </Link>
    </div>
  );
}
