"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const AI_TURN_POLL_MS = 3_000;

/**
 * While the AI holds the floor (debate) or owes a comeback (banter), the
 * human player's room asks the server to run the AI turn. The server decides everything and absorbs duplicate pokes
 * (turn claims); the client only shows progress and surfaces failures.
 *
 * Polling stops on failure (no infinite retry loop) until the user presses
 * retry, and resumes automatically when `resetKey` changes (new phase or a
 * new message).
 */
export function useAiTurnPoller(opts: {
  matchId: string;
  enabled: boolean;
  resetKey: string;
  onProgress: () => void;
  /** Poll interval; banter uses a shorter one so comebacks feel quick. */
  intervalMs?: number;
}): { thinking: boolean; error: string | null; retry: () => void; kick: () => void } {
  const { matchId, enabled, resetKey, onProgress, intervalMs = AI_TURN_POLL_MS } = opts;
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const poke = useCallback(
    async (retry: boolean) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setThinking(true);
      try {
        const res = await fetch(`/api/matches/${matchId}/ai-turn`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ retry }),
        });
        const json = (await res.json().catch(() => ({}))) as {
          result?: { state: string; message?: string };
          error?: string;
        };
        const state = json.result?.state;
        if (!res.ok) {
          setError(json.error ?? "AI 對手暫時無法回應");
        } else if (state === "failed") {
          setError(json.result?.message ?? "AI 對手發言失敗");
        } else {
          setError(null);
          if (state === "posted" || state === "yielded" || state === "discarded" || state === "finished") onProgress();
        }
      } catch {
        setError("AI 對手連線失敗，請稍後重試");
      } finally {
        inFlight.current = false;
        setThinking(false);
      }
    },
    [matchId, onProgress]
  );

  useEffect(() => {
    if (!enabled || error) return;
    const first = window.setTimeout(() => void poke(false), 300);
    const id = window.setInterval(() => void poke(false), intervalMs);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, [enabled, error, poke, resetKey, intervalMs]);

  // A new phase or a fresh message clears a stale error banner.
  const [prevKey, setPrevKey] = useState(resetKey);
  if (prevKey !== resetKey) {
    setPrevKey(resetKey);
    if (error) setError(null);
  }

  const retry = useCallback(() => {
    setError(null);
    void poke(true);
  }, [poke]);

  /** Poke now (e.g. right after the player sends a banter line: 秒回). */
  const kick = useCallback(() => {
    void poke(false);
  }, [poke]);

  return { thinking, error, retry, kick };
}
