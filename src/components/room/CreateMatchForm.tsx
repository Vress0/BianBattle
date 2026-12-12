"use client";

import { useMemo, useState } from "react";
import {
  AI_DIFFICULTIES,
  DEFAULT_AI_DIFFICULTY,
  DIFFICULTY_PROFILES,
  type AiDifficulty,
} from "@/lib/ai/opponent/difficulty";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { BANTER_TOPICS, DEBATE_TOPICS } from "@/lib/debate-topics";
import {
  BANTER_ROUND_OPTIONS,
  BANTER_STYLES,
  DEFAULT_BANTER_ROUNDS,
  type BanterRounds,
} from "@/lib/ai/banter/banter-rules";
import {
  DEBATE_FORMATS,
  DEFAULT_FORMAT_KEY,
  PHASE_DEFS,
  totalSeconds,
} from "@/lib/debate-formats";

type Opponent = "human" | "ai";

interface CreateMatchFormProps {
  mode: "debate" | "banter";
  currentUserId: string | null;
  /** Controlled mode (lobby): parent owns open state; the trigger button is hidden. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Pre-select "practice vs AI" (debate: AI 一對一練習; banter: 人機嘴砲). */
  defaultOpponent?: Opponent;
}

const FORMAT_ORDER = ["standard", "practice", "classic"] as const;

const ROUND_LABELS: Record<BanterRounds, string> = { 5: "快打", 8: "標準", 12: "長戰" };

function fmt(sec: number) {
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
}

export default function CreateMatchForm({
  mode,
  currentUserId,
  open: controlledOpen,
  onOpenChange,
  defaultOpponent = "human",
}: CreateMatchFormProps) {
  const router = useRouter();
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen = (value: boolean) => {
    if (isControlled) onOpenChange?.(value);
    else setInternalOpen(value);
  };
  const isDebate = mode === "debate";

  const [opponent, setOpponent] = useState<Opponent>(defaultOpponent);
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState("");
  const [proPosition, setProPosition] = useState("");
  const [conPosition, setConPosition] = useState("");
  const [side, setSide] = useState<"pro" | "con" | "random">("pro");
  const [difficulty, setDifficulty] = useState<AiDifficulty>(DEFAULT_AI_DIFFICULTY);
  const [rounds, setRounds] = useState<BanterRounds>(DEFAULT_BANTER_ROUNDS);
  const [formatKey, setFormatKey] = useState<string>(DEFAULT_FORMAT_KEY);
  const [durations, setDurations] = useState<Record<string, number>>({});
  const [showTimes, setShowTimes] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isAi = opponent === "ai";
  const topicNoun = isDebate ? "辯題" : "題目";
  const format = DEBATE_FORMATS[formatKey];
  const phaseRows = useMemo(
    () =>
      format.phases.map((p) => ({
        def: PHASE_DEFS[p.key],
        seconds: durations[p.key] ?? p.defaultSeconds,
      })),
    [format, durations]
  );
  const total = totalSeconds(phaseRows.map((r) => ({ durationSeconds: r.def.kind === "prep" && r.seconds === 0 ? 0 : r.seconds })));

  const btnCls = isDebate
    ? "bg-gradient-to-r from-cyan-600 to-indigo-600 shadow-cyan-950/40 hover:brightness-110"
    : "bg-gradient-to-r from-amber-600 to-rose-700 shadow-rose-950/40 hover:brightness-110";
  const inputFocusCls = isDebate
    ? "focus:border-cyan-300/55 focus:ring-cyan-400/30"
    : "focus:border-amber-300/55 focus:ring-amber-400/30";
  const inputCls = `ink-input w-full rounded-lg px-3 py-2 text-sm outline-none focus:ring-1 ${inputFocusCls}`;

  function handleRandomTopic() {
    // Each mode draws only its own topics (the debate list also holds a few
    // light banter entries).
    const pool = isDebate
      ? DEBATE_TOPICS.filter((t) => t.mode === "debate").map((t) => t.title)
      : BANTER_TOPICS.map((t) => t.title);
    setTopic(pool[Math.floor(Math.random() * pool.length)] ?? "");
  }

  if (!currentUserId) {
    return (
      <Link
        href="/auth/login"
        className={`rounded-lg border px-4 py-1.5 text-sm font-medium transition-colors ${
          isDebate
            ? "border-cyan-300/30 text-cyan-200 hover:bg-cyan-300/10"
            : "border-amber-300/30 text-amber-200 hover:bg-amber-300/10"
        }`}
      >
        登入後建立房間
      </Link>
    );
  }

  if (!open) {
    if (isControlled) return null;
    return (
      <button
        onClick={() => setOpen(true)}
        className={`rounded-lg px-4 py-1.5 text-sm font-semibold text-white transition-all ${btnCls}`}
      >
        + 建立房間
      </button>
    );
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!isAi && !title.trim()) return;
    if (isAi && !topic.trim()) {
      setError(`請先輸入或隨機選擇${topicNoun}`);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/matches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          opponent: isAi ? "ai" : "human",
          title: title.trim() || null,
          topic: topic.trim() || null,
          pro_position: proPosition.trim() || null,
          con_position: conPosition.trim() || null,
          side: isAi ? side : undefined,
          difficulty: isAi ? difficulty : undefined,
          rounds: isAi && !isDebate ? rounds : undefined,
          format: isDebate ? formatKey : undefined,
          durations: isDebate ? durations : undefined,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!res.ok || !json.id) {
        setError(json.error ?? "建立失敗，請稍後再試。");
        setLoading(false);
        return;
      }
      router.push(`/matches/${json.id}`);
    } catch {
      setError("建立失敗，請稍後再試。");
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleCreate} className="scroll-card w-full rounded-xl p-4 sm:max-w-sm">
      <p className="serif-display mb-3 text-sm font-semibold text-amber-50">
        {isAi ? (isDebate ? "與天機劍靈論道・AI 練習" : "與天機劍靈鬥嘴・人機嘴砲") : "立下戰帖・建立新房間"}
      </p>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-1 rounded-lg border border-amber-100/10 bg-[#07101f]/70 p-1" role="radiogroup" aria-label="對手類型">
          {(["human", "ai"] as const).map((o) => (
            <button
              key={o}
              type="button"
              role="radio"
              aria-checked={opponent === o}
              onClick={() => setOpponent(o)}
              className={`rounded-md px-2 py-1.5 text-xs font-semibold transition-colors ${
                opponent === o
                  ? isDebate
                    ? "bg-cyan-500/20 text-cyan-100"
                    : "bg-amber-500/20 text-amber-100"
                  : "text-slate-400 hover:text-amber-50"
              }`}
            >
              {o === "human" ? (isDebate ? "真人對戰房" : "真人嘴砲房") : isDebate ? "AI 一對一練習" : "人機嘴砲"}
            </button>
          ))}
        </div>

        {!isAi && (
          <div>
            <label className="mb-1 block text-xs text-slate-400" htmlFor="match-title">
              房間名稱 *
            </label>
            <input
              id="match-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              placeholder={isDebate ? "e.g. 正式辯論：AI 與司法" : "e.g. 貓咪 vs 狗狗誰更棒？"}
              maxLength={60}
              className={inputCls}
            />
          </div>
        )}

        <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="block text-xs text-slate-400" htmlFor="match-topic">
              {topicNoun}{isAi ? " *" : "（選填）"}
            </label>
            <button
              type="button"
              onClick={handleRandomTopic}
              className="text-xs text-amber-200/75 underline-offset-2 hover:text-amber-100 hover:underline"
            >
              🎲 隨機{topicNoun}
            </button>
          </div>
          <input
            id="match-topic"
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder={isDebate ? "例如：AI 是否應該擁有投票權？" : "例如：披薩邊到底是不是披薩的一部分？"}
            maxLength={120}
            className={inputCls}
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="mb-1 block text-xs text-slate-400" htmlFor="match-pro-position">
              正方立場（選填）
            </label>
            <input id="match-pro-position" type="text" value={proPosition} onChange={(e) => setProPosition(e.target.value)} placeholder={isDebate ? "例如：應該" : "例如：算"} maxLength={60} className={inputCls} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400" htmlFor="match-con-position">
              反方立場（選填）
            </label>
            <input id="match-con-position" type="text" value={conPosition} onChange={(e) => setConPosition(e.target.value)} placeholder={isDebate ? "例如：不應該" : "例如：不算"} maxLength={60} className={inputCls} />
          </div>
        </div>

        {isAi && (
          <div>
            <p className="mb-1 text-xs text-slate-400">你的持方</p>
            <div className="grid grid-cols-3 gap-1">
              {(["pro", "con", "random"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSide(s)}
                  aria-pressed={side === s}
                  className={`rounded-md border px-2 py-1.5 text-xs font-semibold transition-colors ${
                    side === s
                      ? s === "pro"
                        ? "border-cyan-300/50 bg-cyan-500/15 text-cyan-100"
                        : s === "con"
                          ? "border-amber-300/50 bg-amber-500/15 text-amber-100"
                          : "border-slate-400/50 bg-slate-500/15 text-slate-100"
                      : "border-amber-100/10 text-slate-400 hover:text-amber-50"
                  }`}
                >
                  {s === "pro" ? "正方" : s === "con" ? "反方" : "隨機"}
                </button>
              ))}
            </div>
          </div>
        )}

        {isAi && (
          <fieldset>
            <legend className="mb-1 text-xs text-slate-400">AI 難度</legend>
            <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="AI 難度">
              {AI_DIFFICULTIES.map((d) => (
                <button
                  key={d}
                  type="button"
                  role="radio"
                  aria-checked={difficulty === d}
                  onClick={() => setDifficulty(d)}
                  className={`rounded-md border px-2 py-1.5 text-xs font-semibold transition-colors ${
                    difficulty === d
                      ? "border-violet-300/50 bg-violet-500/15 text-violet-100"
                      : "border-amber-100/10 text-slate-400 hover:text-amber-50"
                  }`}
                >
                  {DIFFICULTY_PROFILES[d].label}
                </button>
              ))}
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
              {isDebate ? DIFFICULTY_PROFILES[difficulty].summary : BANTER_STYLES[difficulty].summary}
            </p>
          </fieldset>
        )}

        {isAi && !isDebate && (
          <fieldset>
            <legend className="mb-1 text-xs text-slate-400">回合數</legend>
            <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="嘴砲回合數">
              {BANTER_ROUND_OPTIONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  role="radio"
                  aria-checked={rounds === r}
                  onClick={() => setRounds(r)}
                  className={`rounded-md border px-2 py-1.5 text-xs font-semibold transition-colors ${
                    rounds === r
                      ? "border-amber-300/50 bg-amber-500/15 text-amber-100"
                      : "border-amber-100/10 text-slate-400 hover:text-amber-50"
                  }`}
                >
                  {r} 回合・{ROUND_LABELS[r]}
                </button>
              ))}
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
              一回合＝劍靈回你一句；最後一回合由劍靈收尾。
            </p>
          </fieldset>
        )}

        {isDebate && (
          <div>
            <label className="mb-1 block text-xs text-slate-400" htmlFor="match-format">
              賽制
            </label>
            <select
              id="match-format"
              value={formatKey}
              onChange={(e) => {
                setFormatKey(e.target.value);
                setDurations({});
              }}
              className={inputCls}
            >
              {FORMAT_ORDER.map((k) => (
                <option key={k} value={k}>
                  {DEBATE_FORMATS[k].label}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
              {format.description}・目前總長 {fmt(total)}
            </p>
            <button
              type="button"
              onClick={() => setShowTimes((v) => !v)}
              className="mt-1 text-xs text-cyan-200/80 underline-offset-2 hover:underline"
              aria-expanded={showTimes}
            >
              {showTimes ? "收起各階段時間" : "自訂各階段時間"}
            </button>
            {showTimes && (
              <div className="mt-2 space-y-1.5 rounded-lg border border-amber-100/10 bg-[#07101f]/60 p-2">
                {phaseRows.map(({ def, seconds }) => (
                  <label key={def.key} className="flex items-center justify-between gap-2 text-xs text-slate-300">
                    <span className="min-w-0 truncate">{def.label}</span>
                    <span className="flex shrink-0 items-center gap-1">
                      <input
                        type="number"
                        inputMode="numeric"
                        min={def.minSeconds}
                        max={def.maxSeconds}
                        step={15}
                        value={seconds}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setDurations((prev) => ({ ...prev, [def.key]: Number.isFinite(v) ? Math.round(v) : 0 }));
                        }}
                        className="ink-input w-20 rounded-md px-2 py-1 text-right text-xs outline-none"
                        aria-label={`${def.label}秒數`}
                      />
                      <span className="text-slate-500">秒</span>
                    </span>
                  </label>
                ))}
                <p className="pt-1 text-[10px] text-slate-500">
                  發言階段 30–600 秒；準備階段可設 0 秒略過。伺服器會再次驗證。
                </p>
              </div>
            )}
          </div>
        )}

        {isAi && isDebate && (
          <p className="rounded-lg border border-cyan-300/15 bg-cyan-500/5 px-3 py-2 text-[11px] leading-relaxed text-cyan-100/80">
            AI 練習不計入戰績。賽後由天機判官依六項標準評分並提供改善建議。
          </p>
        )}
        {isAi && !isDebate && (
          <p className="rounded-lg border border-amber-300/15 bg-amber-500/5 px-3 py-2 text-[11px] leading-relaxed text-amber-100/80">
            人機嘴砲不計入戰績。天機劍靈只吐槽說法、不做人身攻擊；你也請守住嘴砲安全規則。
          </p>
        )}

        {error && <p className="text-xs text-red-400">{error}</p>}
        <div className="flex gap-2">
          <button
            type="submit"
            disabled={loading}
            className={`rounded-lg px-4 py-1.5 text-sm font-semibold text-white transition-all disabled:opacity-50 ${btnCls}`}
          >
            {loading ? "建立中…" : isAi ? (isDebate ? "開始 AI 對戰" : "開始人機嘴砲") : "建立房間"}
          </button>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              setError(null);
            }}
            className="rounded-lg border border-amber-100/10 px-3 py-1.5 text-sm text-slate-400 transition-colors hover:bg-amber-100/[0.04] hover:text-amber-50"
          >
            取消
          </button>
        </div>
      </div>
    </form>
  );
}
