import RankedPageClient from "@/components/ranked/RankedPageClient";

export default function RankedPage() {
  return (
    <main className="min-h-screen bg-slate-950">
      <div className="mx-auto max-w-5xl px-4 py-12">
        <div className="mb-2 text-xs font-semibold uppercase tracking-widest text-yellow-400">
          RANKED
        </div>
        <h1 className="text-3xl font-bold text-white md:text-4xl">排位境界</h1>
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
