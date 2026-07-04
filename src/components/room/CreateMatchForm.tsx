"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { PRESET_TOPICS } from "@/lib/constants";

interface CreateMatchFormProps {
  mode: "debate" | "banter";
  currentUserId: string | null;
  /** Controlled mode (lobby): parent owns open state; the trigger button is hidden. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export default function CreateMatchForm({
  mode,
  currentUserId,
  open: controlledOpen,
  onOpenChange,
}: CreateMatchFormProps) {
  const router = useRouter();
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen = (value: boolean) => {
    if (isControlled) onOpenChange?.(value);
    else setInternalOpen(value);
  };
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState("");
  const [proPosition, setProPosition] = useState("");
  const [conPosition, setConPosition] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isDebate = mode === "debate";
  const btnCls = isDebate
    ? "bg-gradient-to-r from-cyan-600 to-indigo-600 shadow-cyan-950/40 hover:brightness-110"
    : "bg-gradient-to-r from-amber-600 to-rose-700 shadow-rose-950/40 hover:brightness-110";
  const inputFocusCls = isDebate
    ? "focus:border-cyan-300/55 focus:ring-cyan-400/30"
    : "focus:border-amber-300/55 focus:ring-amber-400/30";
  const titlePlaceholder = isDebate
    ? "e.g. 正式辯論：AI 與司法"
    : "e.g. 貓咪 vs 狗狗誰更棒？";

  function handleRandomTopic() {
    const random = PRESET_TOPICS[Math.floor(Math.random() * PRESET_TOPICS.length)];
    setTopic(random);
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
    if (!title.trim()) return;
    setLoading(true);
    setError(null);
    const supabase = createClient();
    const { data, error: createErr } = await supabase
      .from("matches")
      .insert({
        title: title.trim(),
        topic: topic.trim() || null,
        pro_position: proPosition.trim() || null,
        con_position: conPosition.trim() || null,
        mode,
        format: "1v1",
        created_by: currentUserId,
      })
      .select("id")
      .single();

    if (createErr || !data) {
      setError("建立失敗，請稍後再試。");
      setLoading(false);
      return;
    }

    router.push(`/matches/${data.id}`);
  }

  return (
    <form
      onSubmit={handleCreate}
      className="scroll-card w-full rounded-xl p-4 sm:max-w-sm"
    >
      <p className="serif-display mb-3 text-sm font-semibold text-amber-50">立下戰帖・建立新房間</p>
      <div className="space-y-3">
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
            placeholder={titlePlaceholder}
            maxLength={60}
            className={`ink-input w-full rounded-lg px-3 py-2 text-sm outline-none focus:ring-1 ${inputFocusCls}`}
          />
        </div>
        <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="block text-xs text-slate-400" htmlFor="match-topic">
              辯題（選填）
            </label>
            <button
              type="button"
              onClick={handleRandomTopic}
              className="text-xs text-amber-200/75 underline-offset-2 hover:text-amber-100 hover:underline"
            >
              🎲 隨機辯題
            </button>
          </div>
          <input
            id="match-topic"
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="例如：AI 是否應該擁有投票權？"
            maxLength={120}
            className={`ink-input w-full rounded-lg px-3 py-2 text-sm outline-none focus:ring-1 ${inputFocusCls}`}
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="mb-1 block text-xs text-slate-400" htmlFor="match-pro-position">
              正方立場（選填）
            </label>
            <input
              id="match-pro-position"
              type="text"
              value={proPosition}
              onChange={(e) => setProPosition(e.target.value)}
              placeholder="例如：應該"
              maxLength={60}
              className={`ink-input w-full rounded-lg px-3 py-2 text-sm outline-none focus:ring-1 ${inputFocusCls}`}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400" htmlFor="match-con-position">
              反方立場（選填）
            </label>
            <input
              id="match-con-position"
              type="text"
              value={conPosition}
              onChange={(e) => setConPosition(e.target.value)}
              placeholder="例如：不應該"
              maxLength={60}
              className={`ink-input w-full rounded-lg px-3 py-2 text-sm outline-none focus:ring-1 ${inputFocusCls}`}
            />
          </div>
        </div>
        {error && <p className="text-xs text-red-400">{error}</p>}
        <div className="flex gap-2">
          <button
            type="submit"
            disabled={loading}
            className={`rounded-lg px-4 py-1.5 text-sm font-semibold text-white transition-all disabled:opacity-50 ${btnCls}`}
          >
            {loading ? "建立中…" : "建立房間"}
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
