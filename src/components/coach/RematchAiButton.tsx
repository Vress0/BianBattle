"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { AiDifficulty } from "@/lib/ai/opponent/difficulty";
import type { BanterRounds } from "@/lib/ai/banter/banter-rules";

/**
 * 同題再戰：start a new AI practice match with the same topic, side and level
 * (人機嘴砲 also keeps its round count).
 */
export default function RematchAiButton(props: {
  topic: string;
  proPosition: string | null;
  conPosition: string | null;
  side: "pro" | "con";
  difficulty: AiDifficulty;
  mode?: "debate" | "banter";
  rounds?: BanterRounds;
}) {
  const mode = props.mode ?? "debate";
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/matches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          opponent: "ai",
          topic: props.topic,
          pro_position: props.proPosition,
          con_position: props.conPosition,
          side: props.side,
          difficulty: props.difficulty,
          rounds: mode === "banter" ? props.rounds : undefined,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!res.ok || !json.id) {
        setError(json.error ?? "建立失敗，請稍後再試");
        setLoading(false);
        return;
      }
      router.push(`/matches/${json.id}`);
    } catch {
      setError("網路連線失敗，請稍後再試");
      setLoading(false);
    }
  }

  return (
    <span className="inline-flex flex-col">
      <button
        type="button"
        onClick={() => void start()}
        disabled={loading}
        className="rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2 text-sm font-semibold text-white transition-all hover:brightness-110 disabled:opacity-60"
      >
        {loading ? "開局中…" : mode === "banter" ? "同題再嘴天機劍靈" : "同題再戰天機劍靈"}
      </button>
      {error && (
        <span className="mt-1 text-xs text-rose-300" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
