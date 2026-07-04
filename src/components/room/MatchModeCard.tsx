import type { MatchMode } from "@/types";

interface MatchModeCardProps {
  mode: MatchMode;
  playerCount: number;
  description: string;
  isSelected?: boolean;
  accentColor?: "indigo" | "amber";
}

export default function MatchModeCard({
  mode,
  playerCount,
  description,
  isSelected = false,
  accentColor = "indigo",
}: MatchModeCardProps) {
  const selectedClass =
    accentColor === "indigo"
      ? "border-cyan-300/45 bg-cyan-300/10"
      : "border-amber-500 bg-amber-950/40";
  const iconBg =
    accentColor === "indigo" ? "bg-cyan-950/50" : "bg-amber-900/50";
  const iconText =
    accentColor === "indigo" ? "text-cyan-300" : "text-amber-300";

  return (
    <div
      className={`rounded-2xl border p-5 transition-colors ${
        isSelected ? selectedClass : "border-amber-100/12 bg-[#0a1020]/85 hover:border-amber-100/25"
      }`}
    >
      <div className="flex items-center gap-3">
        <div className={`rounded-xl p-3 ${iconBg}`}>
          <span className={`text-2xl font-bold ${iconText}`}>{mode}</span>
        </div>
        <div>
          <p className="font-bold text-white">{playerCount * 2} 位玩家</p>
          <p className="text-sm text-slate-400">{playerCount} vs {playerCount}</p>
        </div>
      </div>
      <p className="mt-3 text-sm text-slate-400">{description}</p>
    </div>
  );
}
