import RankedPageClient, { type RankedPlayerState } from "@/components/ranked/RankedPageClient";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { DEFAULT_MMR } from "@/lib/rating";

export const dynamic = "force-dynamic";

async function loadMe(): Promise<RankedPlayerState> {
  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);
  if (!user) return { status: "anonymous" };
  const { data, error } = await supabase
    .from("profiles")
    .select("debate_mmr, banter_mmr, wins, losses")
    .eq("id", user.id)
    .maybeSingle();
  if (error) return { status: "error" };
  // A profile row without stats yet (new player) shows the documented defaults.
  return {
    status: "ok",
    player: {
      debateMmr: (data?.debate_mmr as number | null) ?? DEFAULT_MMR,
      banterMmr: (data?.banter_mmr as number | null) ?? DEFAULT_MMR,
      wins: (data?.wins as number | null) ?? 0,
      losses: (data?.losses as number | null) ?? 0,
    },
  };
}

export default async function RankedPage() {
  const me = await loadMe();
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
          <RankedPageClient me={me} />
        </div>
      </div>
    </main>
  );
}
