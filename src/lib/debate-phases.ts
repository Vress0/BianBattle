// Formal 1v1 debate flow: six timed phases, alternating pro/con.
// The server (advance-phase API + activation trigger) is the source of truth
// for phase state; the client only renders countdowns from phase_deadline_at.

export type DebateSide = "pro" | "con";

export interface DebatePhase {
  key: string;
  label: string;
  side: DebateSide;
  durationSeconds: number;
}

export const DEBATE_PHASES: DebatePhase[] = [
  { key: "pro_opening",  label: "正方立論", side: "pro", durationSeconds: 60 },
  { key: "con_opening",  label: "反方立論", side: "con", durationSeconds: 60 },
  { key: "pro_rebuttal", label: "正方反駁", side: "pro", durationSeconds: 45 },
  { key: "con_rebuttal", label: "反方反駁", side: "con", durationSeconds: 45 },
  { key: "pro_closing",  label: "正方結辯", side: "pro", durationSeconds: 45 },
  { key: "con_closing",  label: "反方結辯", side: "con", durationSeconds: 45 },
];

export const DEBATE_PHASE_COUNT = DEBATE_PHASES.length;

/** Sentinel phase value stored on matches once all phases complete. */
export const PHASE_FINISHED = "finished";

/** Message/phase label lookup — includes historical values so old rows render. */
export const DEBATE_PHASE_LABELS: Record<string, string> = Object.fromEntries(
  DEBATE_PHASES.map((p) => [p.key, p.label])
);

export function getPhaseByIndex(index: number): DebatePhase | null {
  return DEBATE_PHASES[index] ?? null;
}

export function getPhaseLabel(key: string | null): string | null {
  if (!key) return null;
  return DEBATE_PHASE_LABELS[key] ?? null;
}
