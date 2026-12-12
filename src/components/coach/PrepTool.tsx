"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { DEBATE_TOPICS } from "@/lib/debate-topics";
import { MAX_PREP_TOPIC, type PrepResult } from "@/lib/ai/coach/prep";

export default function PrepTool({ initialTopic = "" }: { initialTopic?: string }) {
  const [topic, setTopic] = useState(initialTopic);
  const [side, setSide] = useState<"pro" | "con">("pro");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ result: PrepResult; provider: string } | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!topic.trim() || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/practice/prep", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic: topic.trim(), side }),
      });
      const json = (await res.json().catch(() => ({}))) as { result?: PrepResult; provider?: string; error?: string };
      if (!res.ok || !json.result) setError(json.error ?? "備戰推演失敗，請稍後再試");
      else setResult({ result: json.result, provider: json.provider ?? "gemini" });
    } catch {
      setError("網路連線失敗，請稍後再試");
    }
    setLoading(false);
  }

  const r = result?.result;
  const card = "rounded-2xl border border-amber-100/10 bg-slate-900/60 p-4";
  const h = "text-sm font-semibold text-amber-50";

  return (
    <div>
      <form onSubmit={onSubmit} className={`${card} space-y-3`}>
        <div>
          <label htmlFor="prep-topic" className="mb-1 block text-xs text-slate-400">辯題</label>
          <input
            id="prep-topic"
            list="prep-topic-suggestions"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            maxLength={MAX_PREP_TOPIC}
            placeholder="例如：學校是否應禁止學生在課堂使用手機？"
            className="w-full rounded-lg border border-amber-100/10 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-600 focus:border-violet-300/40 focus:outline-none"
          />
          <datalist id="prep-topic-suggestions">
            {DEBATE_TOPICS.map((t) => (
              <option key={t.title} value={t.title} />
            ))}
          </datalist>
        </div>
        <fieldset>
          <legend className="mb-1 text-xs text-slate-400">準備的持方</legend>
          <div className="flex gap-2" role="radiogroup">
            {(["pro", "con"] as const).map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={side === s}
                onClick={() => setSide(s)}
                className={`rounded-md border px-3 py-1.5 text-xs font-semibold ${
                  side === s
                    ? s === "pro"
                      ? "border-cyan-300/50 bg-cyan-500/15 text-cyan-100"
                      : "border-amber-300/50 bg-amber-500/15 text-amber-100"
                    : "border-amber-100/10 text-slate-400 hover:text-amber-50"
                }`}
              >
                {s === "pro" ? "正方" : "反方"}
              </button>
            ))}
          </div>
        </fieldset>
        <button
          type="submit"
          disabled={loading || !topic.trim()}
          className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
        >
          {loading ? "推演中（約 10–30 秒）…" : "開始推演"}
        </button>
        {error && <p className="text-sm text-rose-300" role="alert">{error}</p>}
      </form>

      {r && (
        <div className="mt-6 space-y-4" aria-live="polite">
          {result?.provider === "mock" && (
            <p className="rounded-lg bg-red-600/80 px-3 py-2 text-xs font-bold text-white">MOCK 測試模式：以下內容不是 AI 生成</p>
          )}
          <section className={card}>
            <h2 className={h}>辯題分析</h2>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-200">{r.topic_analysis}</p>
          </section>
          <section className={card}>
            <h2 className={h}>核心名詞</h2>
            <dl className="mt-2 space-y-2">
              {r.key_terms.map((k) => (
                <div key={k.term}>
                  <dt className="text-sm font-semibold text-violet-100">{k.term}</dt>
                  <dd className="text-sm text-slate-300">{k.definition}<span className="block text-xs text-slate-500">影響：{k.why_it_matters}</span></dd>
                </div>
              ))}
            </dl>
          </section>
          <section className={`${card} grid gap-4 md:grid-cols-2`}>
            <div>
              <h2 className="text-sm font-semibold text-cyan-100">正方觀點</h2>
              <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-slate-300">{r.pro_views.map((v) => <li key={v}>{v}</li>)}</ul>
            </div>
            <div>
              <h2 className="text-sm font-semibold text-amber-100">反方觀點</h2>
              <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-slate-300">{r.con_views.map((v) => <li key={v}>{v}</li>)}</ul>
            </div>
          </section>
          <section className={card}>
            <h2 className={h}>我方論證架構（{side === "pro" ? "正方" : "反方"}）</h2>
            <p className="mt-2 text-sm text-slate-200"><span className="text-slate-500">主旨：</span>{r.framework.thesis}</p>
            <p className="mt-1 text-sm text-slate-200"><span className="text-slate-500">判準：</span>{r.framework.criterion}</p>
            <ol className="mt-2 list-inside list-decimal space-y-2 text-sm text-slate-300">
              {r.framework.arguments.map((a) => (
                <li key={a.claim}>
                  <span className="font-semibold text-slate-100">{a.claim}</span>
                  <span className="block pl-5 text-slate-400">{a.reasoning}</span>
                  <span className="block pl-5 text-xs text-slate-500">例子方向：{a.example_hint}</span>
                </li>
              ))}
            </ol>
          </section>
          <section className={card}>
            <h2 className={h}>反駁方向</h2>
            <ul className="mt-2 space-y-2 text-sm">
              {r.rebuttal_directions.map((d) => (
                <li key={d.opponent_claim}>
                  <span className="text-rose-200">對方：{d.opponent_claim}</span>
                  <span className="block text-slate-300">→ {d.response}</span>
                </li>
              ))}
            </ul>
          </section>
          <section className={`${card} grid gap-4 md:grid-cols-2`}>
            <div>
              <h2 className={h}>質詢問題</h2>
              <ol className="mt-2 list-inside list-decimal space-y-1 text-sm text-slate-300">{r.cross_exam_questions.map((q) => <li key={q}>{q}</li>)}</ol>
            </div>
            <div>
              <h2 className={h}>論述練習</h2>
              <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-slate-300">{r.practice_drills.map((d) => <li key={d}>{d}</li>)}</ul>
            </div>
          </section>
          <section className={card}>
            <h2 className={h}>需要自行查證的資料</h2>
            <p className="mt-1 text-xs text-slate-500">天機推演無法上網，以下只是查證方向，不是來源。</p>
            <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-slate-300">{r.evidence_to_find.map((d) => <li key={d}>{d}</li>)}</ul>
          </section>
          <p className="text-sm text-slate-400">
            準備好了？到<Link href="/rooms/debate" className="mx-1 text-violet-200 underline">辯論大廳</Link>選「與 AI 對練」實戰演練。
          </p>
        </div>
      )}
    </div>
  );
}
