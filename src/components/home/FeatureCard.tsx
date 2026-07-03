interface FeatureCardProps {
  icon: string;
  title: string;
  desc: string;
}

export default function FeatureCard({ icon, title, desc }: FeatureCardProps) {
  return (
    <div className="group rounded-2xl border border-slate-800 bg-slate-900/70 p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-600 hover:bg-slate-900 hover:shadow-lg hover:shadow-slate-950/60">
      <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-700/60 bg-slate-800/80 text-xl transition-colors group-hover:border-slate-600">
        {icon}
      </div>
      <p className="mt-4 font-semibold text-white">{title}</p>
      <p className="mt-1.5 text-sm leading-relaxed text-slate-400">{desc}</p>
    </div>
  );
}
