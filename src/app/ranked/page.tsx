import RankedPageClient from "@/components/ranked/RankedPageClient";

export default function RankedPage() {
  return (
    <main className="ink-mist-bg min-h-screen bg-slate-950">
      <div className="relative mx-auto max-w-5xl px-4 py-12">
        <div className="mb-2 text-xs font-semibold uppercase tracking-[0.3em] text-amber-200/85">
          境界榜・RANKED
        </div>
        <h1 className="serif-display text-3xl font-bold text-amber-50 md:text-4xl">排位境界</h1>
        <p className="mt-2 text-base text-slate-400">
          在論道與唇槍舌戰之間，修出你的最強境界。
        </p>
        <div className="mt-10">
          <RankedPageClient />
        </div>
      </div>
    </main>
  );
}
