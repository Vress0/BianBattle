"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";

// 天機裁決面板 — post-match verdict UI. Real-provider verdicts stay inside
// BianBattle's worldbuilding; mock verdicts remain marked as dev-mode.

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
  autoOpen?: boolean;
  autoTrigger?: boolean;
}

const ACTION_SEALS: { key: keyof Omit<ActionSide, "comment">; glyph: string; label: string }[] = [
  { key: "claim", glyph: "論", label: "論點" },
  { key: "rebuttal", glyph: "駁", label: "反駁" },
  { key: "question", glyph: "問", label: "追問" },
  { key: "flaw", glyph: "破", label: "破綻" },
];

const JUDGE_POLL_MS = 2000;
const FORBIDDEN_PUBLIC_TERMS = /gemini-2\.5-flash|gemini|google|model_name|provider/gi;
const HAS_FORBIDDEN_PUBLIC_TERMS = /gemini-2\.5-flash|gemini|google|model_name|provider/i;

function publicJudgeText(text: string | null | undefined): string | null {
  if (!text) return null;
  return text.replace(FORBIDDEN_PUBLIC_TERMS, "天機判官");
}

function publicJudgeError(text: string | null | undefined): string | null {
  if (!text) return null;
  if (HAS_FORBIDDEN_PUBLIC_TERMS.test(text)) {
    return "天機判官暫時失靈，請稍後重試。";
  }
  return text.slice(0, 160);
}

export default function AiJudgementPanel({
  matchId,
  autoOpen = false,
  autoTrigger = false,
}: AiJudgementPanelProps) {
  const router = useRouter();
  const [data, setData] = useState<JudgementResponse | null>(null);
  const [unauthorized, setUnauthorized] = useState(false);
  const [busy, setBusy] = useState(false);
  const [modalOpen, setModalOpen] = useState(autoOpen);
  const [portalReady, setPortalReady] = useState(false);
  const refreshedRef = useRef(false);
  const autoOpenedRef = useRef(autoOpen);
  const autoTriggeredRef = useRef(false);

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

  useEffect(() => {
    if (!autoOpen || autoOpenedRef.current) return;
    autoOpenedRef.current = true;
    setModalOpen(true);
  }, [autoOpen]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setPortalReady(true);
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    if (!modalOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setModalOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [modalOpen]);

  // Poll while 推演中
  const judging = data?.judgement?.status === "judging";
  useEffect(() => {
    if (!judging) return;
    const id = setInterval(fetchJudgement, JUDGE_POLL_MS);
    return () => clearInterval(id);
  }, [judging, fetchJudgement]);

  const triggerJudge = useCallback(async () => {
    setBusy(true);
    setData((prev) =>
      prev
        ? {
            ...prev,
            status: "judging",
            judgement: { ...(prev.judgement ?? emptyRow()), status: "judging", error_message: null },
          }
        : prev
    );
    try {
      const res = await fetch(`/api/matches/${matchId}/judge`, { method: "POST" });
      const json = (await res.json().catch(() => ({}))) as { judgement?: JudgementRow; error?: string };
      if (res.ok && json.judgement) {
        setData((prev) => (prev ? { ...prev, status: json.judgement!.status, judgement: json.judgement! } : prev));
        if (json.judgement.status === "completed") router.refresh();
      } else if (json.error) {
        setData((prev) =>
          prev
            ? {
                ...prev,
                status: "failed",
                judgement: {
                  ...(prev.judgement ?? emptyRow()),
                  status: "failed",
                  error_message: publicJudgeError(json.error) ?? "天機推演失敗，請稍後重試",
                } as JudgementRow,
              }
            : prev
        );
      }
    } catch {
      setData((prev) =>
        prev
          ? {
              ...prev,
              status: "failed",
              judgement: {
                ...(prev.judgement ?? emptyRow()),
                status: "failed",
                error_message: "天機推演失敗，請稍後重試",
              } as JudgementRow,
            }
          : prev
      );
    } finally {
      setBusy(false);
    }
  }, [matchId, router]);

  useEffect(() => {
    if (!autoTrigger || busy || !data || data.canTrigger !== true || data.skipReason) return;
    const status = data.judgement?.status;
    if (status && status !== "pending") return;
    if (autoTriggeredRef.current) return;
    autoTriggeredRef.current = true;
    const id = window.setTimeout(() => {
      void triggerJudge();
    }, 0);
    return () => window.clearTimeout(id);
  }, [autoTrigger, busy, data, triggerJudge]);

  const j = data?.judgement ?? null;

  const resultLabel =
    j?.winner_side === "pro" ? "正方勝" : j?.winner_side === "con" ? "反方勝" : j?.winner_side === "draw" ? "平局" : "待裁決";

  function renderCompactBar() {
    const safeSummary = publicJudgeText(j?.summary);
    const safeError = publicJudgeError(j?.error_message);

    if (unauthorized) {
      return (
        <div className="flex min-w-0 items-center justify-between gap-3">
          <p className="min-w-0 truncate text-sm text-slate-400">登入後可查看天機裁決。</p>
        </div>
      );
    }

    if (!data) {
      return (
        <div className="flex min-w-0 items-center gap-3">
          <span className="serif-display grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-amber-200/25 bg-[#0a1020] text-amber-200">
            判
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-amber-50">天機判官啟卷中…</p>
            <p className="mt-0.5 truncate text-xs text-slate-500">正在讀取裁決狀態</p>
          </div>
        </div>
      );
    }

    if (!j || j.status === "pending") {
      return (
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="serif-display text-sm font-bold text-amber-50">天機尚未裁決</p>
            <p className="mt-0.5 truncate text-xs text-slate-500">
              {data.skipReason ?? "戰局已收卷，可請天機判官落筆。"}
            </p>
          </div>
          {!data.skipReason && data.canTrigger && (
            <button
              type="button"
              onClick={triggerJudge}
              disabled={busy}
              className="shrink-0 rounded-lg bg-gradient-to-r from-cyan-600 to-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition-all hover:brightness-110 disabled:opacity-50"
            >
              {busy ? "呈交天機…" : "請天機裁決"}
            </button>
          )}
        </div>
      );
    }

    if (j.status === "judging") {
      return (
        <div className="flex min-w-0 items-center gap-3">
          <span className="serif-display grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-amber-200/25 bg-[#0a1020] text-amber-200">
            判
          </span>
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-sm font-semibold text-amber-50">
              天機推演中
              <span className="flex gap-1">
                <span className="h-1 w-1 animate-bounce rounded-full bg-amber-200 [animation-delay:-0.3s]" />
                <span className="h-1 w-1 animate-bounce rounded-full bg-amber-200 [animation-delay:-0.15s]" />
                <span className="h-1 w-1 animate-bounce rounded-full bg-amber-200" />
              </span>
            </p>
            <p className="mt-0.5 truncate text-xs text-slate-500">判官正在推演雙方攻防。</p>
          </div>
        </div>
      );
    }

    if (j.status === "failed") {
      return (
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="serif-display text-sm font-bold text-rose-300">天機暫時失靈</p>
            <p className="mt-0.5 truncate text-xs text-slate-500">{safeError ?? "請稍後重新裁決。"}</p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {data.canTrigger && (
              <button
                type="button"
                onClick={triggerJudge}
                disabled={busy}
                className="cinnabar-seal rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50"
              >
                {busy ? "呈交天機…" : "重新裁決"}
              </button>
            )}
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="rounded-lg border border-amber-100/15 px-3 py-1.5 text-xs font-semibold text-amber-100 transition-colors hover:border-amber-200/40 hover:bg-amber-100/5"
            >
              查看詳情
            </button>
          </div>
        </div>
      );
    }

    if (j.status === "skipped") {
      return (
        <div className="min-w-0">
          <p className="serif-display text-sm font-bold text-slate-300">本場未列入裁決</p>
          <p className="mt-0.5 truncate text-xs text-slate-500">{safeSummary ?? "天機判官未對此局落筆。"}</p>
        </div>
      );
    }

    return (
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="grid min-w-0 flex-1 gap-1 sm:grid-cols-[auto_auto_minmax(0,1fr)] sm:items-center sm:gap-x-4">
          <div className="min-w-0">
            <p className="serif-display truncate text-sm font-bold text-amber-50">天機裁決已落</p>
            {j.provider === "mock" && <p className="mt-0.5 text-[10px] text-slate-500">開發模式裁決</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              className={`serif-display font-bold ${
                j.winner_side === "pro" ? "text-cyan-200" : j.winner_side === "con" ? "text-amber-200" : "text-slate-200"
              }`}
            >
              {resultLabel}
            </span>
            <span className="text-slate-600">｜</span>
            <span className="text-cyan-200">正方 {j.pro_score ?? 0}</span>
            <span className="text-slate-600">｜</span>
            <span className="text-amber-200">反方 {j.con_score ?? 0}</span>
          </div>
          <p className="min-w-0 truncate text-xs text-slate-500 sm:pl-1">
            {safeSummary ?? "完整判詞已備妥。"}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="shrink-0 rounded-lg border border-cyan-300/25 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-100 transition-colors hover:border-cyan-200/50 hover:bg-cyan-400/15"
        >
          查看完整判詞
        </button>
      </div>
    );
  }

  function renderPanelContent(inModal = false) {
    if (unauthorized) {
      return <p className="text-center text-sm text-slate-500">登入後可查看天機裁決。</p>;
    }

    if (!data) {
      return (
        <div className="flex flex-col items-center gap-3 py-4 text-center">
          <div className="relative h-14 w-14">
            <div className="absolute inset-0 rounded-full border border-amber-200/30" />
            <div className="duel-ring-spin absolute inset-1 rounded-full border border-dashed border-amber-200/40" />
            <span className="serif-display absolute inset-0 grid place-items-center text-xl text-amber-200">判</span>
          </div>
          <p className="text-sm text-slate-300">天機判官啟卷中…</p>
        </div>
      );
    }

    const safeSummary = publicJudgeText(j?.summary);
    const safeReasoning = publicJudgeText(j?.key_reasoning);
    const safeError = publicJudgeError(j?.error_message);

    return (
      <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.3em] text-amber-200/80">
              天機閣・AI JUDGE
            </p>
            {inModal && <h2 className="serif-display mt-1 text-xl font-bold text-amber-50">天機判官</h2>}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {j?.status === "completed" && (
              j.provider === "mock" ? (
                <span className="talisman-badge rounded-full px-2.5 py-0.5 text-[10px] font-semibold">
                  開發模式裁決・非正式 AI 判斷
                </span>
              ) : (
                <span className="rounded-full border border-cyan-300/30 bg-cyan-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-cyan-100 shadow-[0_0_14px_-8px_rgba(34,211,238,0.8)]">
                  真實天機裁決
                </span>
              )
            )}
            {inModal && (
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="grid h-8 w-8 place-items-center rounded-full border border-slate-700 bg-slate-950/80 text-sm text-slate-400 transition-colors hover:border-amber-200/40 hover:text-amber-100"
                aria-label="關閉天機判官"
              >
                ✕
              </button>
            )}
          </div>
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
            {safeError && <p className="mt-1 break-words text-xs text-slate-500">{safeError}</p>}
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
          <p className="mt-4 break-words text-center text-sm text-slate-400">{safeSummary ?? "本場未列入裁決。"}</p>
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
              <div className="w-full max-w-xs sm:w-auto">
                <p className="serif-display text-center text-xl font-bold text-amber-50 sm:text-left">
                  {j.winner_side === "pro" ? "正方勝" : j.winner_side === "con" ? "反方勝" : "平局"}
                </p>
                <div className="mt-2 w-full min-w-0 space-y-1.5 sm:w-64">
                  <ScoreBar label="正方" score={j.pro_score ?? 0} cls="bg-gradient-to-r from-cyan-500 to-indigo-400" />
                  <ScoreBar label="反方" score={j.con_score ?? 0} cls="bg-gradient-to-r from-amber-500 to-rose-500" />
                </div>
              </div>
            </div>

            {/* 判詞 */}
            {safeSummary && (
              <div className="rounded-xl border border-amber-100/15 bg-[#0a1020] px-4 py-3">
                <p className="text-[10px] font-semibold uppercase tracking-[0.3em] text-amber-200/70">天機判詞</p>
                <p className="mt-1.5 break-words text-sm leading-relaxed text-slate-200">{safeSummary}</p>
                {safeReasoning && <p className="mt-2 break-words text-xs leading-relaxed text-slate-500">{safeReasoning}</p>}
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
                  const border = side === "pro" ? "border-cyan-800/50" : "border-amber-800/50";
                  const text = side === "pro" ? "text-cyan-300" : "text-amber-300";
                  return (
                    <div key={side} className={`rounded-xl border bg-[#0a1020] px-4 py-3 ${border}`}>
                      <p className={`text-xs font-semibold ${text}`}>
                        {side === "pro" ? "正方出招" : "反方出招"}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-3">
                        {ACTION_SEALS.map((s) => (
                          <div key={s.key} className="flex flex-col items-center gap-0.5">
                            <span className="serif-display grid h-8 w-8 place-items-center rounded-md border border-amber-100/20 bg-slate-900 text-sm text-amber-100/90">
                              {s.glyph}
                            </span>
                            <span className="font-mono text-[11px] text-slate-400">{a[s.key]}</span>
                          </div>
                        ))}
                      </div>
                      <p className="mt-2 break-words text-xs leading-relaxed text-slate-500">{publicJudgeText(a.comment)}</p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </>
    );
  }

  function renderCompactShell(children: ReactNode) {
    return (
      <div className="scroll-card mt-3 rounded-2xl px-3 py-3 break-words sm:px-4">
        {children}
      </div>
    );
  }

  function renderJudgementModal() {
    if (!portalReady || !modalOpen) return null;

    return createPortal(
      <div className="fixed inset-0 z-[100] overflow-hidden bg-black/70 backdrop-blur-sm">
        <div className="mx-auto flex h-dvh w-full max-w-6xl flex-col p-3 sm:p-4">
          <div className="flex shrink-0 items-center justify-between gap-3 rounded-t-2xl border border-amber-200/20 bg-[#07101f]/95 px-4 py-3 shadow-2xl shadow-black/50">
            <div className="min-w-0">
              <p className="serif-display truncate text-lg font-bold text-amber-50">完整天機判詞</p>
              <p className="mt-0.5 truncate text-xs text-slate-500">天機判官已落筆</p>
            </div>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="shrink-0 rounded-lg border border-amber-100/15 px-3 py-1.5 text-xs font-semibold text-amber-100 transition-colors hover:border-amber-200/40 hover:bg-amber-100/5"
            >
              關閉
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-b-2xl border-x border-b border-amber-200/20 bg-[#07101f]/95 p-4 break-words shadow-2xl shadow-black/50 sm:p-6">
            {renderPanelContent()}
          </div>
        </div>
      </div>,
      document.body
    );
  }

  return (
    <>
      {renderCompactShell(renderCompactBar())}
      {renderJudgementModal()}
    </>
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
  const safeText = publicJudgeText(text);
  const safeBest = best?.map((item) => publicJudgeText(item)).filter((item): item is string => Boolean(item));
  const safeWeak = weak?.map((item) => publicJudgeText(item)).filter((item): item is string => Boolean(item));
  return (
    <div className={`rounded-xl border border-slate-800 border-l-2 bg-[#0a1020] px-4 py-3 ${border}`}>
      <p className={`text-xs font-semibold ${side === "pro" ? "text-cyan-300" : "text-amber-300"}`}>
        {side === "pro" ? "正方批註" : "反方批註"}
      </p>
      {safeText && <p className="mt-1.5 break-words text-sm leading-relaxed text-slate-300">{safeText}</p>}
      {safeBest && safeBest.length > 0 && (
        <p className="mt-2 break-words text-xs text-slate-500">
          <span className="text-amber-200/70">佳句：</span>
          {safeBest.join("／")}
        </p>
      )}
      {safeWeak && safeWeak.length > 0 && (
        <p className="mt-1 break-words text-xs text-slate-500">
          <span className="text-rose-300/70">弱點：</span>
          {safeWeak.join("；")}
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
