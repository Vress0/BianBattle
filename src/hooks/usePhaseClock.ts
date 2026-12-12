"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const PHASE_TICK_MS = 250;
const PHASE_ADVANCE_POLL_MS = 2500;
const MIN_ADVANCE_GAP_MS = 1500;

/**
 * Debate phase countdown from the SERVER deadline. When it crosses zero the
 * hook asks the server to advance (POST advance-phase); the server decides,
 * from DB state + server time, whether anything changes. A slower backstop
 * poll covers clients that slept through the expiry.
 *
 * `onChanged` runs when the server reports that the phase moved (e.g.
 * router.refresh). All timers are cleared on unmount / deadline change.
 */
export function usePhaseClock(opts: {
  matchId: string;
  enabled: boolean;
  deadlineAt: string | null;
  onChanged: () => void;
}): { secondsLeft: number | null; isAdvancing: boolean } {
  const { matchId, enabled, deadlineAt, onChanged } = opts;
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [isAdvancing, setIsAdvancing] = useState(false);
  const inFlight = useRef(false);
  const lastAt = useRef(0);

  const advance = useCallback(async () => {
    if (inFlight.current) return;
    if (Date.now() - lastAt.current < MIN_ADVANCE_GAP_MS) return;
    inFlight.current = true;
    lastAt.current = Date.now();
    setIsAdvancing(true);
    try {
      const res = await fetch(`/api/matches/${matchId}/advance-phase`, { method: "POST" });
      if (res.ok) {
        const data = (await res.json()) as { changed?: boolean };
        if (data.changed) onChanged();
      }
    } catch {
      // network hiccup — the backstop poll retries
    } finally {
      inFlight.current = false;
      setIsAdvancing(false);
    }
  }, [matchId, onChanged]);

  // 250 ms countdown; fires one immediate advance at zero.
  useEffect(() => {
    if (!enabled || !deadlineAt) return;
    const deadlineMs = new Date(deadlineAt).getTime();
    let fired = false;
    const id = setInterval(() => {
      const left = Math.ceil((deadlineMs - Date.now()) / 1000);
      setSecondsLeft(left > 0 ? left : 0);
      if (left <= 0 && !fired) {
        fired = true;
        void advance();
      }
    }, PHASE_TICK_MS);
    return () => clearInterval(id);
  }, [enabled, deadlineAt, advance]);

  // Backstop poll after expiry.
  useEffect(() => {
    if (!enabled || !deadlineAt) return;
    const deadlineMs = new Date(deadlineAt).getTime();
    const id = setInterval(() => {
      if (Date.now() >= deadlineMs) void advance();
    }, PHASE_ADVANCE_POLL_MS);
    return () => clearInterval(id);
  }, [enabled, deadlineAt, advance]);

  return { secondsLeft, isAdvancing };
}
