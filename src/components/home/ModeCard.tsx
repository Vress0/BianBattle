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

  const accentColor = isDebate ? "text-indigo-400" : "text-amber-400";
  const borderColor = isDebate
    ? "border-indigo-900/60 hover:border-indigo-600/60"
    : "border-amber-900/60 hover:border-amber-600/60";
  const gradientBg = isDebate
    ? "from-indigo-950/50 to-slate-900"
    : "from-amber-950/50 to-slate-900";
  const hoverGlow = isDebate
    ? "hover:shadow-2xl hover:shadow-indigo-900/40"
    : "hover:shadow-2xl hover:shadow-amber-900/40";
  const orb = isDebate ? "bg-indigo-600/20" : "bg-amber-500/15";
  const buttonClass = isDebate
    ? "bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-950/50"
    : "bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-lg shadow-amber-950/50";
  const tagClass = isDebate
    ? "border-indigo-800/60 bg-indigo-950/40 text-indigo-300"
    : "border-amber-800/60 bg-amber-950/40 text-amber-300";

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
        <div className={`mb-1 text-xs font-semibold uppercase tracking-widest ${accentColor}`}>
          {isDebate ? "DEBATE ROOM" : "BANTER ROOM"}
        </div>
        <h3 className="text-2xl font-bold text-white sm:text-3xl">{title}</h3>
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
