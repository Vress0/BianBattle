// Compatibility layer over debate-formats.ts.
//
// The server (advance-phase / yield / messages API + activation trigger) is
// the source of truth for phase state; the client only renders countdowns
// from phase_deadline_at. Per-match phases come from `phase_config`; matches
// without one use the classic six-phase flow exposed here as DEBATE_PHASES.

import {
  DEBATE_FORMATS,
  LEGACY_FORMAT_KEY,
  PHASE_DEFS,
  PHASE_FINISHED,
  phaseLabel,
  type DebateSide,
} from "@/lib/debate-formats";

export type { DebateSide };
export { PHASE_FINISHED };

export interface DebatePhase {
  key: string;
  label: string;
  side: DebateSide;
  durationSeconds: number;
}

/** Classic flow (legacy matches / quick match). */
export const DEBATE_PHASES: DebatePhase[] = DEBATE_FORMATS[LEGACY_FORMAT_KEY].phases.map((p) => ({
  key: p.key,
  label: PHASE_DEFS[p.key].label,
  side: PHASE_DEFS[p.key].leadSide ?? "pro",
  durationSeconds: p.defaultSeconds,
}));

export const DEBATE_PHASE_COUNT = DEBATE_PHASES.length;

/** Label lookup across every known phase key, so all historical rows render. */
export const DEBATE_PHASE_LABELS: Record<string, string> = Object.fromEntries(
  Object.values(PHASE_DEFS).map((p) => [p.key, p.label])
);

export function getPhaseByIndex(index: number): DebatePhase | null {
  return DEBATE_PHASES[index] ?? null;
}

export function getPhaseLabel(key: string | null): string | null {
  return phaseLabel(key);
}
