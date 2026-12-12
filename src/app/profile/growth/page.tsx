import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { computeGrowth, type GroupStats } from "@/lib/growth";
import { GROWTH_MATCH_LIMIT, loadGrowthEntries } from "@/lib/growth-loader";
import { getDebateRankFromMmr } from "@/lib/rank";

export const dynamic = "force-dynamic";
export const metadata = { title: "修行紀錄｜BianBattle" };

const card = "rounded-2xl border border-amber-100/10 bg-slate-900/60 p-4";

function fmt(n: number | null, suffix = "") {
  return n === null ? "—" : `${n}${suffix}`;
}

function GroupCard({ title, hint, g }: { title: string; hint: string; g: GroupStats }) {
  return (
    <div className={card}>
      <p className="text-sm font-semibold text-amber-50">{title}</p>
      <p className="text-[11px] text-slate-500">{hint}</p>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
        <div><dt className="text-[11px] text-slate-500">場數</dt><dd className="text-lg font-bold text-white">{g.matches}</dd></div>
        <div><dt className="text-[11px] text-slate-500">勝率</dt><dd className="text-lg font-bold text-white">{fmt(g.winRate, "%")}</dd></div>
        <div><dt className="text-[11px] text-slate-500">平均評分</dt><dd className="text-lg font-bold text-white">{fmt(g.avgScore)}</dd></div>
      </dl>
      <p className="mt-2 text-[11px] text-slate-500">
        {g.wins} 勝 {g.losses} 負 {g.draws} 平 · 有天機裁決 {g.judged} 場
      </p>
    </div>
  );
}

export default async function GrowthPage() {
  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);
  if (!user) redirect("/auth/login?next=/profile/growth");

  const load = await loadGrowthEntries(createAdminClient(), user.id);
  const report = computeGrowth(load.entries);

  return (
    <main className="ink-mist-bg min-h-screen bg-slate-950">
      <div className="relative mx-auto max-w-5xl px-4 py-10">
        <div className="mb-2 text-xs font-semibold uppercase tracking-[0.3em] text-amber-200/85">修行紀錄・GROWTH</div>
        <h1 className="serif-display text-3xl font-bold text-amber-50">我的修行紀錄</h1>
        <p className="mt-2 text-sm text-slate-400">
          所有數據都來自你已結束的正式辯論與天機判官裁決。沒有裁決的場次只計入場數，不計入評分。
          {load.truncated && ` 僅統計最近 ${GROWTH_MATCH_LIMIT} 場。`}
        </p>
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          <Link href="/profile" className="rounded-lg border border-amber-100/15 px-3 py-1.5 text-slate-300 hover:text-amber-50">個人資料</Link>
          <Link href="/profile/history" className="rounded-lg border border-amber-100/15 px-3 py-1.5 text-slate-300 hover:text-amber-50">歷史戰績</Link>
          <Link href="/practice/prep" className="rounded-lg border border-violet-300/20 px-3 py-1.5 text-violet-100 hover:bg-violet-500/10">備戰推演</Link>
        </div>

        {load.error && (
          <p className="mt-6 rounded-lg border border-rose-300/20 bg-rose-500/10 px-3 py-2 text-sm text-rose-200" role="alert">
            {load.error}，請稍後重新整理。
          </p>
        )}

        {!load.error && report.totals.matches === 0 && (
          <div className={`${card} mt-6 text-center`}>
            <p className="text-sm text-slate-300">還沒有已結束的正式辯論。</p>
            <Link href="/rooms/debate" className="mt-3 inline-block rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white">
              到辯論大廳與 AI 對練
            </Link>
          </div>
        )}

        {report.totals.matches > 0 && (
          <>
            <section className="mt-6 grid gap-4 md:grid-cols-2">
              <GroupCard title="AI 練習" hint="與天機劍靈對練，不影響排位" g={report.ai} />
              <GroupCard title="真人對戰" hint={`其中排位賽 ${report.totals.ranked} 場`} g={report.human} />
            </section>

            <section className={`${card} mt-4`}>
              <h2 className="text-sm font-semibold text-amber-50">六項能力（平均得分率）</h2>
              {report.totals.judged === 0 ? (
                <p className="mt-2 text-sm text-slate-500">尚無天機裁決，完成一場正式辯論並請天機裁決後就會出現。</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {report.dimensions.map((d) => (
                    <li key={d.key}>
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-300">{d.label}<span className="ml-1 text-slate-600">（滿分 {d.max}）</span></span>
                        <span className="text-slate-400">
                          {fmt(d.avgPct, "%")}
                          {d.trend !== null && (
                            <span className={d.trend >= 0 ? "ml-2 text-emerald-300" : "ml-2 text-rose-300"}>
                              {d.trend >= 0 ? "▲" : "▼"} {Math.abs(d.trend)}
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-800" role="img" aria-label={`${d.label} ${fmt(d.avgPct, "%")}`}>
                        <div className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-violet-500" style={{ width: `${d.avgPct ?? 0}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-3 text-xs text-slate-500">
                最近 5 場平均 {fmt(report.scoreTrend.recentAvg)} 分；之前 5 場 {fmt(report.scoreTrend.previousAvg)} 分
                {report.scoreTrend.delta !== null && `（${report.scoreTrend.delta >= 0 ? "+" : ""}${report.scoreTrend.delta}）`}。
              </p>
            </section>

            <section className="mt-4 grid gap-4 md:grid-cols-2">
              <div className={card}>
                <h2 className="text-sm font-semibold text-amber-50">常見弱點</h2>
                {report.commonWeaknesses.length === 0 ? (
                  <p className="mt-2 text-sm text-slate-500">判詞中尚未出現可歸類的弱點。</p>
                ) : (
                  <ul className="mt-2 space-y-1 text-sm text-slate-300">
                    {report.commonWeaknesses.map((w) => (
                      <li key={w.label} className="flex justify-between"><span>{w.label}</span><span className="text-slate-500">{w.count} 場</span></li>
                    ))}
                  </ul>
                )}
              </div>
              <div className={card}>
                <h2 className="text-sm font-semibold text-amber-50">修行建議</h2>
                <p className="text-[11px] text-slate-500">依你的評分資料以固定規則產生</p>
                {report.recommendations.length === 0 ? (
                  <p className="mt-2 text-sm text-slate-500">累積天機裁決後會給出建議。</p>
                ) : (
                  <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-slate-300">
                    {report.recommendations.map((r) => <li key={r}>{r}</li>)}
                  </ul>
                )}
              </div>
            </section>

            <section className={`${card} mt-4`}>
              <h2 className="text-sm font-semibold text-amber-50">辯題分類表現</h2>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full min-w-[20rem] text-left text-sm">
                  <thead className="text-xs text-slate-500">
                    <tr><th className="py-1 font-normal">分類</th><th className="font-normal">場數</th><th className="font-normal">勝率</th><th className="font-normal">平均評分</th></tr>
                  </thead>
                  <tbody className="text-slate-300">
                    {report.byTopicTag.map((t) => (
                      <tr key={t.tag} className="border-t border-amber-100/5">
                        <td className="py-1">{t.tag}</td><td>{t.matches}</td><td>{fmt(t.winRate, "%")}</td><td>{fmt(t.avgScore)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className={`${card} mt-4`}>
              <h2 className="text-sm font-semibold text-amber-50">最近對戰</h2>
              <ul className="mt-2 divide-y divide-amber-100/5 text-sm">
                {report.recent.map((m) => (
                  <li key={m.matchId} className="flex items-center justify-between gap-2 py-1.5">
                    <Link href={`/matches/${m.matchId}/result`} className="min-w-0 truncate text-slate-200 hover:text-amber-50">
                      {m.topic ?? "（未命名辯題）"}
                    </Link>
                    <span className="shrink-0 text-xs text-slate-500">
                      {m.isAi ? "AI 練習" : "真人"} · {m.result === "win" ? "勝" : m.result === "loss" ? "負" : m.result === "draw" ? "平" : "未定"} · {m.score === null ? "無裁決" : `${m.score} 分`}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}

        <section className={`${card} mt-4`}>
          <h2 className="text-sm font-semibold text-amber-50">排位積分紀錄</h2>
          {load.ratingHistory === null ? (
            <p className="mt-2 text-sm text-slate-500">排位結算尚未啟用（資料庫 migration 未套用）。</p>
          ) : load.ratingHistory.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">尚無結算紀錄。只有快速匹配的排位賽會變動 MMR；AI 練習不影響排位。</p>
          ) : (
            <ul className="mt-2 divide-y divide-amber-100/5 text-sm">
              {load.ratingHistory.map((r) => (
                <li key={r.match_id} className="flex justify-between py-1.5">
                  <Link href={`/matches/${r.match_id}/result`} className="text-slate-200 hover:text-amber-50">
                    {r.mode === "banter" ? "修嘴" : "論道"} · {r.result === "win" ? "勝" : r.result === "loss" ? "負" : "平"}
                  </Link>
                  <span className="text-xs text-slate-400">
                    {r.rated ? (
                      <>
                        {r.mmr_before} → {r.mmr_after}
                        <span className={r.delta >= 0 ? "ml-2 text-emerald-300" : "ml-2 text-rose-300"}>{r.delta >= 0 ? `+${r.delta}` : r.delta}</span>
                        {r.mode !== "banter" && <span className="ml-2 text-slate-500">{getDebateRankFromMmr(r.mmr_after).fullName}</span>}
                      </>
                    ) : (
                      "非排位（僅記勝負）"
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
