"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

// 天機裁決面板 — post-match verdict UI. Mock verdicts are clearly badged as
// dev-mode; nothing here pretends to be a real AI judgement until a real
// provider ships.

interface ActionSide {
  claim: number;
  rebuttal: number;
  question: number;
  flaw: number;
  comment: string;
}

interface JudgementRow {
  status: "pending" | "judging" | "completed" | "failed" | "skipped";
  provider: string;
  model_name: string | null;
  winner_side: "pro" | "con" | "draw" | null;
  pro_score: number | null;
  con_score: number | null;
  summary: string | null;
  pro_feedback: string | null;
  con_feedback: string | null;
  key_reasoning: string | null;
  best_arguments: { pro: string[]; con: string[] } | null;
  weaknesses: { pro: string[]; con: string[] } | null;
  action_analysis: { pro: ActionSide; con: ActionSide } | null;
  error_message: string | null;
}

interface JudgementResponse {
  status: string;
  judgement: JudgementRow | null;
  canTrigger: boolean;
  skipReason: string | null;
}

interface AiJudgementPanelProps {
  matchId: string;
}

const ACTION_SEALS: { key: keyof Omit<ActionSide, "comment">; glyph: string; label: string }[] = [
  { key: "claim", glyph: "論", label: "論點" },
  { key: "rebuttal", glyph: "駁", label: "反駁" },
  { key: "question", glyph: "問", label: "追問" },
  { key: "flaw", glyph: "破", label: "破綻" },
];

export default function AiJudgementPanel({ matchId }: AiJudgementPanelProps) {
  const router = useRouter();
  const [data, setData] = useState<JudgementResponse | null>(null);
  const [unauthorized, setUnauthorized] = useState(false);
  const [busy, setBusy] = useState(false);
  const refreshedRef = useRef(false);

  const fetchJudgement = useCallback(async () => {
    try {
      const res = await fetch(`/api/matches/${matchId}/judgement`);
      if (res.status === 401) {
        setUnauthorized(true);
        return;
      }
      if (!res.ok) return;
      const json = (await res.json()) as JudgementResponse;
      setData(json);
      if (json.judgement?.status === "completed" && !refreshedRef.current) {
        refreshedRef.current = true;
      }
    } catch {
      // transient — next poll retries
    }
  }, [matchId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchJudgement();
  }, [fetchJudgement]);

  // Poll while 推演中
  const judging = data?.judgement?.status === "judging";
  useEffect(() => {
    if (!judging) return;
    const id = setInterval(fetchJudgement, 3000);
    return () => clearInterval(id);
  }, [judging, fetchJudgement]);

  async function triggerJudge() {
    setBusy(true);
    try {
      const res = await fetch(`/api/matches/${matchId}/judge`, { method: "POST" });
      const json = (await res.json().catch(() => ({}))) as { judgement?: JudgementRow; error?: string };
      if (res.ok && json.judgement) {
        setData((prev) => (prev ? { ...prev, status: json.judgement!.status, judgement: json.judgement! } : prev));
        if (json.judgement.status === "completed") router.refresh();
      } else if (json.error) {
        setData((prev) =>
          prev
            ? { ...prev, judgement: { ...(prev.judgement ?? emptyRow()), status: "failed", error_message: json.error! } as JudgementRow }
            : prev
        );
      }
    } catch {
      // leave state as-is
    }
    setBusy(false);
  }

  if (unauthorized) {
    return (
      <div className="scroll-card mt-3 rounded-2xl p-4 text-center text-sm text-slate-500">
        登入後可查看天機裁決。
      </div>
    );
  }
  if (!data) return null;

  const j = data.judgement;

  return (
    <div className="scroll-card mt-3 rounded-2xl p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-[0.3em] text-amber-200/80">
          天機閣・AI JUDGE
        </p>
        {j?.status === "completed" && j.provider === "mock" && (
          <span className="talisman-badge rounded-full px-2.5 py-0.5 text-[10px] font-semibold">
            開發模式裁決・非正式 AI 判斷
          </span>
        )}
      </div>

      {/* ── no judgement yet ── */}
      {(!j || j.status === "pending") && (
        <div className="mt-4 text-center">
          {data.skipReason ? (
            <p className="text-sm text-slate-400">{data.skipReason}</p>
          ) : (
            <>
              <p className="serif-display text-lg font-bold text-amber-50">天機尚未裁決</p>
              {data.canTrigger ? (
                <button
                  onClick={triggerJudge}
                  disabled={busy}
                  className="mt-3 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 px-6 py-2.5 text-sm font-semibold text-white transition-all hover:brightness-110 disabled:opacity-50"
                >
                  {busy ? "呈交天機…" : "請天機裁決"}
                </button>
              ) : (
                <p className="mt-2 text-xs text-slate-500">僅對戰玩家可請天機裁決，觀戰道友可於裁決後查看判詞。</p>
              )}
            </>
          )}
        </div>
      )}

      {/* ── judging ── */}
      {j?.status === "judging" && (
        <div className="mt-4 flex flex-col items-center gap-3 py-4">
          <div className="relative h-14 w-14">
            <div className="absolute inset-0 rounded-full border border-amber-200/30" />
            <div className="duel-ring-spin absolute inset-1 rounded-full border border-dashed border-amber-200/40" />
            <span className="serif-display absolute inset-0 grid place-items-center text-xl text-amber-200">判</span>
          </div>
          <p className="flex items-center gap-2 text-sm text-slate-300">
            天機推演中
            <span className="flex gap-1">
              <span className="h-1 w-1 animate-bounce rounded-full bg-amber-200 [animation-delay:-0.3s]" />
              <span className="h-1 w-1 animate-bounce rounded-full bg-amber-200 [animation-delay:-0.15s]" />
              <span className="h-1 w-1 animate-bounce rounded-full bg-amber-200" />
            </span>
          </p>
        </div>
      )}

      {/* ── failed ── */}
      {j?.status === "failed" && (
        <div className="mt-4 text-center">
          <p className="serif-display text-lg font-bold text-rose-300">天機暫時失靈</p>
          {j.error_message && <p className="mt-1 text-xs text-slate-500">{j.error_message}</p>}
          {data.canTrigger && (
            <button
              onClick={triggerJudge}
              disabled={busy}
              className="cinnabar-seal mt-3 rounded-xl px-6 py-2.5 text-sm font-semibold transition-colors disabled:opacity-50"
            >
              {busy ? "呈交天機…" : "重新裁決"}
            </button>
          )}
        </div>
      )}

      {/* ── skipped ── */}
      {j?.status === "skipped" && (
        <p className="mt-4 text-center text-sm text-slate-400">{j.summary ?? "本場未列入裁決。"}</p>
      )}

      {/* ── completed ── */}
      {j?.status === "completed" && (
        <div className="mt-4 space-y-5">
          {/* Verdict seal + scores */}
          <div className="flex flex-col items-center gap-4 sm:flex-row sm:justify-center sm:gap-8">
            <div
              className={`serif-display flex h-16 w-16 -rotate-6 items-center justify-center rounded-xl border-2 bg-[#0a1020] text-3xl font-black ${
                j.winner_side === "pro"
                  ? "border-cyan-400/60 text-cyan-200 shadow-[0_0_22px_-6px_rgba(56,189,248,0.5)]"
                  : j.winner_side === "con"
                    ? "border-amber-400/60 text-amber-200 shadow-[0_0_22px_-6px_rgba(251,191,36,0.5)]"
                    : "border-slate-500/60 text-slate-300"
              }`}
            >
              {j.winner_side === "pro" ? "正" : j.winner_side === "con" ? "反" : "和"}
            </div>
            <div>
              <p className="serif-display text-center text-xl font-bold text-amber-50 sm:text-left">
                {j.winner_side === "pro" ? "正方勝" : j.winner_side === "con" ? "反方勝" : "平局"}
              </p>
              <div className="mt-2 w-full min-w-[220px] space-y-1.5 sm:w-64">
                <ScoreBar label="正方" score={j.pro_score ?? 0} cls="bg-gradient-to-r from-cyan-500 to-indigo-400" />
                <ScoreBar label="反方" score={j.con_score ?? 0} cls="bg-gradient-to-r from-amber-500 to-rose-500" />
              </div>
            </div>
          </div>

          {/* 判詞 */}
          {j.summary && (
            <div className="rounded-xl border border-amber-100/15 bg-[#0a1020] px-4 py-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.3em] text-amber-200/70">天機判詞</p>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-200">{j.summary}</p>
              {j.key_reasoning && <p className="mt-2 text-xs leading-relaxed text-slate-500">{j.key_reasoning}</p>}
            </div>
          )}

          {/* 朱筆批註 */}
          <div className="grid gap-3 sm:grid-cols-2">
            <Feedback side="pro" text={j.pro_feedback} best={j.best_arguments?.pro} weak={j.weaknesses?.pro} />
            <Feedback side="con" text={j.con_feedback} best={j.best_arguments?.con} weak={j.weaknesses?.con} />
          </div>

          {/* 論駁問破 四章 */}
          {j.action_analysis && (
            <div className="grid gap-3 sm:grid-cols-2">
              {(["pro", "con"] as const).map((side) => {
                const a = j.action_analysis![side];
                const accent = side === "pro" ? "text-cyan-300 border-cyan-800/50" : "text-amber-300 border-amber-800/50";
                return (
                  <div key={side} className={`rounded-xl border bg-[#0a1020] px-4 py-3 ${accent.split(" ")[1]}`}>
                    <p className={`text-xs font-semibold ${accent.split(" ")[0]}`}>
                      {side === "pro" ? "正方出招" : "反方出招"}
                    </p>
                    <div className="mt-2 flex items-center gap-3">
                      {ACTION_SEALS.map((s) => (
                        <div key={s.key} className="flex flex-col items-center gap-0.5">
                          <span className="serif-display grid h-8 w-8 place-items-center rounded-md border border-amber-100/20 bg-slate-900 text-sm text-amber-100/90">
                            {s.glyph}
                          </span>
                          <span className="font-mono text-[11px] text-slate-400">{a[s.key]}</span>
                        </div>
                      ))}
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-500">{a.comment}</p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ScoreBar({ label, score, cls }: { label: string; score: number; cls: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-8 shrink-0 text-xs text-slate-400">{label}</span>
      <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-800">
        <div className={`h-full rounded-full ${cls}`} style={{ width: `${Math.max(2, score)}%` }} />
      </div>
      <span className="w-8 shrink-0 text-right font-mono text-xs font-bold text-amber-50">{score}</span>
    </div>
  );
}

function Feedback({
  side,
  text,
  best,
  weak,
}: {
  side: "pro" | "con";
  text: string | null;
  best?: string[];
  weak?: string[];
}) {
  const border = side === "pro" ? "border-l-cyan-400/60" : "border-l-amber-400/60";
  return (
    <div className={`rounded-xl border border-slate-800 border-l-2 bg-[#0a1020] px-4 py-3 ${border}`}>
      <p className={`text-xs font-semibold ${side === "pro" ? "text-cyan-300" : "text-amber-300"}`}>
        {side === "pro" ? "正方批註" : "反方批註"}
      </p>
      {text && <p className="mt-1.5 text-sm leading-relaxed text-slate-300">{text}</p>}
      {best && best.length > 0 && (
        <p className="mt-2 text-xs text-slate-500">
          <span className="text-amber-200/70">佳句：</span>
          {best.join("／")}
        </p>
      )}
      {weak && weak.length > 0 && (
        <p className="mt-1 text-xs text-slate-500">
          <span className="text-rose-300/70">弱點：</span>
          {weak.join("；")}
        </p>
      )}
    </div>
  );
}

function emptyRow(): JudgementRow {
  return {
    status: "failed",
    provider: "mock",
    model_name: null,
    winner_side: null,
    pro_score: null,
    con_score: null,
    summary: null,
    pro_feedback: null,
    con_feedback: null,
    key_reasoning: null,
    best_arguments: null,
    weaknesses: null,
    action_analysis: null,
    error_message: null,
  };
}
