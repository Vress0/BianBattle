interface FeatureCardProps {
  icon: string;
  title: string;
  desc: string;
}

export default function FeatureCard({ icon, title, desc }: FeatureCardProps) {
  return (
    <div className="scroll-card scroll-card-hover group rounded-2xl p-5 hover:-translate-y-0.5">
      <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-amber-100/15 bg-slate-800/70 text-xl transition-colors group-hover:border-amber-100/30">
        {icon}
      </div>
      <p className="mt-4 font-semibold text-amber-50">{title}</p>
      <p className="mt-1.5 text-sm leading-relaxed text-slate-400">{desc}</p>
    </div>
  );
}
