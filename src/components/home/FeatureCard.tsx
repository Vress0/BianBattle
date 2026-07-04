interface FeatureCardProps {
  icon: string;
  title: string;
  desc: string;
}

export default function FeatureCard({ icon, title, desc }: FeatureCardProps) {
  return (
    <div className="scroll-card scroll-card-hover group rounded-2xl p-5 hover:-translate-y-0.5">
      <div className="serif-display flex h-11 w-11 items-center justify-center rounded-xl border border-amber-100/20 bg-[#0a1020]/85 text-lg font-bold text-amber-100 shadow-inner shadow-amber-500/5 transition-colors group-hover:border-amber-100/35">
        {icon}
      </div>
      <p className="mt-4 font-semibold text-amber-50">{title}</p>
      <p className="mt-1.5 text-sm leading-relaxed text-slate-400">{desc}</p>
    </div>
  );
}
