"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { COACH_PRESET_QUESTIONS, MAX_COACH_QUESTION, normalizeSeqRefs, type CoachResponse } from "@/lib/ai/coach/coach";

interface CoachItem {
  id: string | null;
  question: string;
  response: CoachResponse;
  provider: string;
  model: string | null;
  created_at: string;
}

type LoadState = "loading" | "ready" | "error";

/** 天機教練 — per-player, transcript-grounded Q&A after a finished debate. */
export default function CoachPanel({ matchId }: { matchId: string }) {
  const [items, setItems] = useState<CoachItem[]>([]);
  const [load, setLoad] = useState<LoadState>("loading");
  const [available, setAvailable] = useState(true);
  const [unavailableReason, setUnavailableReason] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchHistory = useCallback(async () => {
    try {
      const res = await fetch(`/api/matches/${matchId}/coach`, { cache: "no-store" });
      const json = (await res.json().catch(() => ({}))) as {
        items?: CoachItem[];
        available?: boolean;
        unavailableReason?: string | null;
        error?: string;
      };
      if (!res.ok) {
        setLoad("error");
        setError(json.error ?? "讀取教練紀錄失敗");
        return;
      }
      setItems(json.items ?? []);
      setAvailable(json.available !== false);
      setUnavailableReason(json.unavailableReason ?? json.error ?? null);
      setLoad("ready");
    } catch {
      setLoad("error");
      setError("網路連線失敗，無法讀取教練紀錄");
    }
  }, [matchId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchHistory();
  }, [fetchHistory]);

  async function ask(q: string) {
    const text = q.trim();
    if (!text || asking) return;
    setAsking(true);
    setError(null);
    try {
      const res = await fetch(`/api/matches/${matchId}/coach`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: text }),
      });
      const json = (await res.json().catch(() => ({}))) as { item?: CoachItem; error?: string; warning?: string };
      if (!res.ok || !json.item) {
        setError(json.error ?? "天機教練暫時無法回應，請稍後再試");
      } else {
        setItems((prev) => [...prev, json.item as CoachItem]);
        setQuestion("");
        if (json.warning) setError(json.warning);
      }
    } catch {
      setError("網路連線失敗，請稍後再試");
    }
    setAsking(false);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void ask(question);
  }

  return (
    <div className="rounded-2xl border border-violet-300/15 bg-slate-950/60 p-4">
      <p className="text-xs leading-relaxed text-slate-400">
        天機教練只針對你本場的實際發言給建議，每個診斷都會附上可對照逐字稿的引用（#編號）。它不會改變天機判官的裁決。
      </p>

      {load === "loading" && <p className="mt-3 text-sm text-slate-500" role="status">讀取教練紀錄中…</p>}

      {load === "ready" && !available && (
        <p className="mt-3 rounded-lg border border-amber-300/20 bg-amber-500/10 px-3 py-2 text-sm text-amber-100" role="status">
          {unavailableReason ?? "天機教練目前無法使用"}
        </p>
      )}

      {load === "ready" && items.length === 0 && available && (
        <p className="mt-3 text-sm text-slate-500">還沒有提問。可以從下面的常見問題開始。</p>
      )}

      <ol className="mt-3 space-y-4" aria-live="polite">
        {items.map((item, i) => (
          <li key={item.id ?? `local-${i}`} className="rounded-xl border border-amber-100/10 bg-slate-900/60 p-3">
            <p className="text-sm font-semibold text-violet-100">
              問：{item.question}
              {item.provider === "mock" && (
                <span className="ml-2 rounded bg-red-600/80 px-1.5 py-0.5 text-[10px] font-bold text-white">MOCK</span>
              )}
            </p>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-100">{normalizeSeqRefs(item.response.answer)}</p>

            {item.response.evidence.length > 0 && (
              <div className="mt-3">
                <p className="text-xs font-semibold text-slate-400">依據（逐字引用）</p>
                <ul className="mt-1 space-y-1">
                  {item.response.evidence.map((e, j) => (
                    <li key={j} className="text-xs text-slate-300">
                      <span className="font-mono text-cyan-300">#{e.seq}</span>「{e.quote}」
                      {e.note && <span className="text-slate-500"> — {normalizeSeqRefs(e.note)}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {item.response.fallacies.length > 0 && (
              <div className="mt-3">
                <p className="text-xs font-semibold text-slate-400">邏輯漏洞</p>
                <ul className="mt-1 space-y-1">
                  {item.response.fallacies.map((f, j) => (
                    <li key={j} className="text-xs text-slate-300">
                      <span className="font-mono text-cyan-300">#{f.seq}</span>
                      <span className="ml-1 rounded bg-rose-500/15 px-1 text-rose-200">{f.type}</span> {normalizeSeqRefs(f.explanation)}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {item.response.improved_example && (
              <div className="mt-3 rounded-lg border border-emerald-300/15 bg-emerald-500/5 p-2">
                <p className="text-xs font-semibold text-emerald-200">
                  改寫示範（依 #{item.response.improved_example.based_on_seq}）
                </p>
                <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-slate-200">
                  {normalizeSeqRefs(item.response.improved_example.text)}
                </p>
              </div>
            )}

            <div className="mt-3">
              <p className="text-xs font-semibold text-slate-400">修行方向</p>
              <ul className="mt-1 list-inside list-disc space-y-0.5 text-xs text-slate-300">
                {item.response.drills.map((d, j) => (
                  <li key={j}>{normalizeSeqRefs(d)}</li>
                ))}
              </ul>
            </div>
          </li>
        ))}
      </ol>

      {available && load !== "loading" && (
        <form onSubmit={onSubmit} className="mt-4">
          <div className="flex flex-wrap gap-1.5">
            {COACH_PRESET_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={asking}
                onClick={() => void ask(q)}
                className="rounded-full border border-violet-300/20 px-2.5 py-1 text-xs text-violet-100 transition-colors hover:bg-violet-500/10 disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>
          <label htmlFor={`coach-q-${matchId}`} className="sr-only">
            問天機教練
          </label>
          <div className="mt-2 flex gap-2">
            <input
              id={`coach-q-${matchId}`}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              maxLength={MAX_COACH_QUESTION}
              placeholder="例如：第 3 則發言應該怎麼改？"
              className="min-w-0 flex-1 rounded-lg border border-amber-100/10 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-600 focus:border-violet-300/40 focus:outline-none"
            />
            <button
              type="submit"
              disabled={asking || !question.trim()}
              className="shrink-0 rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-violet-500 disabled:opacity-50"
            >
              {asking ? "推演中…" : "請教"}
            </button>
          </div>
        </form>
      )}

      {error && (
        <p className="mt-2 text-sm text-rose-300" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
