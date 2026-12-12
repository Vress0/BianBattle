// Debate format registry + per-match phase configuration.
//
// A *phase definition* (PHASE_DEFS) fixes who may speak and how the floor
// moves; a *format* is an ordered list of phase keys with default durations.
// Each match stores its own `phase_config` (format key + phase list with
// durations and the opening turn side), built and validated ONLY on the
// server. Matches without a config (legacy rows, quick-match RPC) use the
// original six-phase "classic" flow, so existing behaviour is unchanged.
//
// Adding a new format = add an entry to DEBATE_FORMATS (and new phase keys to
// PHASE_DEFS if needed). The engine, messages API and UI read everything from
// here.

export type DebateSide = "pro" | "con";
export type PhaseKind = "prep" | "opening" | "cross_exam" | "rebuttal" | "closing";

export interface PhaseDef {
  key: string;
  label: string;
  kind: PhaseKind;
  /**
   * Side holding the floor when the phase starts. null = nobody speaks (prep).
   * For cross-examination this is the questioner.
   */
  leadSide: DebateSide | null;
  /** Cross-examination: the floor alternates questioner ↔ answerer per message. */
  alternating: boolean;
  minSeconds: number;
  maxSeconds: number;
  /** Short role hint shown in the room / given to the AI opponent. */
  hint: string;
}

const SPEECH_MIN = 30;
const SPEECH_MAX = 600;

export const PHASE_DEFS: Record<string, PhaseDef> = {
  prep: {
    key: "prep", label: "賽前準備", kind: "prep", leadSide: null, alternating: false,
    minSeconds: 0, maxSeconds: 300, hint: "雙方整理論點，此階段不開放發言",
  },
  pro_opening: {
    key: "pro_opening", label: "正方立論", kind: "opening", leadSide: "pro", alternating: false,
    minSeconds: SPEECH_MIN, maxSeconds: SPEECH_MAX, hint: "正方提出定義、主張與論證",
  },
  con_opening: {
    key: "con_opening", label: "反方立論", kind: "opening", leadSide: "con", alternating: false,
    minSeconds: SPEECH_MIN, maxSeconds: SPEECH_MAX, hint: "反方提出定義、主張與論證",
  },
  con_cross_pro: {
    key: "con_cross_pro", label: "反方質詢正方", kind: "cross_exam", leadSide: "con", alternating: true,
    minSeconds: SPEECH_MIN, maxSeconds: SPEECH_MAX, hint: "反方提問、正方作答，一問一答輪流",
  },
  pro_cross_con: {
    key: "pro_cross_con", label: "正方質詢反方", kind: "cross_exam", leadSide: "pro", alternating: true,
    minSeconds: SPEECH_MIN, maxSeconds: SPEECH_MAX, hint: "正方提問、反方作答，一問一答輪流",
  },
  pro_rebuttal: {
    key: "pro_rebuttal", label: "正方反駁", kind: "rebuttal", leadSide: "pro", alternating: false,
    minSeconds: SPEECH_MIN, maxSeconds: SPEECH_MAX, hint: "正方回應反方論點與質詢",
  },
  con_rebuttal: {
    key: "con_rebuttal", label: "反方反駁", kind: "rebuttal", leadSide: "con", alternating: false,
    minSeconds: SPEECH_MIN, maxSeconds: SPEECH_MAX, hint: "反方回應正方論點與質詢",
  },
  pro_closing: {
    key: "pro_closing", label: "正方結辯", kind: "closing", leadSide: "pro", alternating: false,
    minSeconds: SPEECH_MIN, maxSeconds: SPEECH_MAX, hint: "正方統整攻防、說明為何勝出",
  },
  con_closing: {
    key: "con_closing", label: "反方結辯", kind: "closing", leadSide: "con", alternating: false,
    minSeconds: SPEECH_MIN, maxSeconds: SPEECH_MAX, hint: "反方統整攻防、說明為何勝出",
  },
};

export interface DebateFormat {
  key: string;
  label: string;
  description: string;
  phases: { key: string; defaultSeconds: number }[];
}

export const DEBATE_FORMATS: Record<string, DebateFormat> = {
  standard: {
    key: "standard",
    label: "正式賽制",
    description: "準備 → 立論 → 質詢 → 反駁 → 結辯，完整攻防流程（約 18 分鐘）",
    phases: [
      { key: "prep", defaultSeconds: 60 },
      { key: "pro_opening", defaultSeconds: 180 },
      { key: "con_cross_pro", defaultSeconds: 120 },
      { key: "con_opening", defaultSeconds: 180 },
      { key: "pro_cross_con", defaultSeconds: 120 },
      { key: "con_rebuttal", defaultSeconds: 120 },
      { key: "pro_rebuttal", defaultSeconds: 120 },
      { key: "con_closing", defaultSeconds: 90 },
      { key: "pro_closing", defaultSeconds: 90 },
    ],
  },
  practice: {
    key: "practice",
    label: "練習短制",
    description: "同正式流程但時間較短，適合課堂練習與展示（約 9 分鐘）",
    phases: [
      { key: "pro_opening", defaultSeconds: 90 },
      { key: "con_cross_pro", defaultSeconds: 60 },
      { key: "con_opening", defaultSeconds: 90 },
      { key: "pro_cross_con", defaultSeconds: 60 },
      { key: "con_rebuttal", defaultSeconds: 60 },
      { key: "pro_rebuttal", defaultSeconds: 60 },
      { key: "con_closing", defaultSeconds: 60 },
      { key: "pro_closing", defaultSeconds: 60 },
    ],
  },
  classic: {
    key: "classic",
    label: "經典六段",
    description: "立論 → 反駁 → 結辯，無質詢（約 5 分鐘，與快速配對相同）",
    phases: [
      { key: "pro_opening", defaultSeconds: 60 },
      { key: "con_opening", defaultSeconds: 60 },
      { key: "pro_rebuttal", defaultSeconds: 45 },
      { key: "con_rebuttal", defaultSeconds: 45 },
      { key: "pro_closing", defaultSeconds: 45 },
      { key: "con_closing", defaultSeconds: 45 },
    ],
  },
};

export const DEFAULT_FORMAT_KEY = "standard";
/** Format used when a match has no phase_config (legacy / quick match). */
export const LEGACY_FORMAT_KEY = "classic";
export const MAX_TOTAL_SECONDS = 60 * 60;

/** Sentinel phase value stored on matches once all phases complete. */
export const PHASE_FINISHED = "finished";

// ─── Stored config ────────────────────────────────────────────────────────────

export interface PhaseConfigEntry {
  key: string;
  durationSeconds: number;
  /** Floor holder at phase start — read by the DB activation trigger. */
  turnSide: DebateSide | null;
}

export interface PhaseConfig {
  version: 1;
  format: string;
  phases: PhaseConfigEntry[];
}

export interface ResolvedPhase extends PhaseDef {
  durationSeconds: number;
}

export type BuildPhaseConfigResult = { ok: true; config: PhaseConfig } | { ok: false; error: string };

/**
 * Builds a validated phase_config from a format and optional per-phase
 * duration overrides (seconds). Rejects — never clamps — invalid input so the
 * user sees what was wrong. A prep phase set to 0 seconds is dropped.
 */
export function buildPhaseConfig(
  formatKey: string,
  overrides: Record<string, unknown> = {}
): BuildPhaseConfigResult {
  const format = DEBATE_FORMATS[formatKey];
  if (!format) return { ok: false, error: "未知的賽制" };

  for (const key of Object.keys(overrides)) {
    if (!format.phases.some((p) => p.key === key)) {
      return { ok: false, error: `賽制「${format.label}」沒有階段 ${key}` };
    }
  }

  const phases: PhaseConfigEntry[] = [];
  for (const { key, defaultSeconds } of format.phases) {
    const def = PHASE_DEFS[key];
    const raw = overrides[key];
    let seconds = defaultSeconds;
    if (raw !== undefined) {
      if (typeof raw !== "number" || !Number.isInteger(raw)) {
        return { ok: false, error: `「${def.label}」時間必須是整數秒` };
      }
      if (raw < def.minSeconds || raw > def.maxSeconds) {
        return { ok: false, error: `「${def.label}」時間需介於 ${def.minSeconds}–${def.maxSeconds} 秒` };
      }
      seconds = raw;
    }
    if (def.kind === "prep" && seconds === 0) continue;
    phases.push({ key, durationSeconds: seconds, turnSide: def.leadSide });
  }

  const total = phases.reduce((s, p) => s + p.durationSeconds, 0);
  if (total > MAX_TOTAL_SECONDS) {
    return { ok: false, error: `總時長不可超過 ${MAX_TOTAL_SECONDS / 60} 分鐘` };
  }
  if (!phases.some((p) => PHASE_DEFS[p.key].kind !== "prep")) {
    return { ok: false, error: "賽制至少需要一個發言階段" };
  }
  return { ok: true, config: { version: 1, format: format.key, phases } };
}

function legacyPhases(): ResolvedPhase[] {
  return DEBATE_FORMATS[LEGACY_FORMAT_KEY].phases.map((p) => ({
    ...PHASE_DEFS[p.key],
    durationSeconds: p.defaultSeconds,
  }));
}

/**
 * Phases of a match. Defensive: any malformed stored config falls back to
 * the legacy classic flow (which is what the DB trigger also does).
 */
export function resolveMatchPhases(phaseConfig: unknown): ResolvedPhase[] {
  if (!phaseConfig || typeof phaseConfig !== "object") return legacyPhases();
  const phases = (phaseConfig as { phases?: unknown }).phases;
  if (!Array.isArray(phases) || phases.length === 0) return legacyPhases();

  const out: ResolvedPhase[] = [];
  for (const entry of phases) {
    const key = (entry as { key?: unknown })?.key;
    const secs = (entry as { durationSeconds?: unknown })?.durationSeconds;
    const def = typeof key === "string" ? PHASE_DEFS[key] : undefined;
    if (!def || typeof secs !== "number" || !Number.isInteger(secs) || secs < 1 || secs > 3600) {
      return legacyPhases();
    }
    out.push({ ...def, durationSeconds: secs });
  }
  return out;
}

export function formatKeyOf(phaseConfig: unknown): string {
  const f = (phaseConfig as { format?: unknown } | null)?.format;
  return typeof f === "string" && DEBATE_FORMATS[f] ? f : LEGACY_FORMAT_KEY;
}

// ─── Floor rules (pure) ───────────────────────────────────────────────────────

export function opposite(side: DebateSide): DebateSide {
  return side === "pro" ? "con" : "pro";
}

/** May `side` post right now? (Turn ownership is still checked against the DB.) */
export function canSpeakInPhase(phase: PhaseDef, currentTurnSide: string | null, side: DebateSide): boolean {
  if (phase.kind === "prep") return false;
  return currentTurnSide === side;
}

/** Floor holder after `sender` posts. Alternating phases hand the floor over. */
export function turnSideAfterMessage(phase: PhaseDef, sender: DebateSide): DebateSide {
  return phase.alternating ? opposite(sender) : sender;
}

/**
 * May `side` end the current phase early ("結束本階段")?
 * - single-speaker phase: only the speaker, while holding the floor
 * - cross-examination: only the questioner (whenever they hold the floor)
 * - prep: only when the opponent is an AI (two humans must wait it out)
 */
export function canYieldPhase(
  phase: PhaseDef,
  currentTurnSide: string | null,
  side: DebateSide,
  opts: { opponentIsAi: boolean }
): boolean {
  if (phase.kind === "prep") return opts.opponentIsAi;
  if (phase.leadSide !== side) return false;
  return currentTurnSide === side;
}

export function phaseLabel(key: string | null | undefined): string | null {
  if (!key) return null;
  return PHASE_DEFS[key]?.label ?? null;
}

export function totalSeconds(phases: { durationSeconds: number }[]): number {
  return phases.reduce((s, p) => s + p.durationSeconds, 0);
}

export interface YieldAction {
  /** Button text. */
  label: string;
  /** Second-click confirmation text (ending a phase early cannot be undone). */
  confirmLabel: string;
  /** What happens next, for the tooltip / screen readers. */
  description: string;
  /** True when pressing it hands the floor to the opponent. */
  handsToOpponent: boolean;
}

/**
 * Describes the "I'm done" action for the player holding the floor. Pure — the
 * server still decides with canYieldPhase. Returns null for prep (handled by
 * its own "準備完成" button) or an unknown phase.
 */
export function describeYieldAction(
  phases: Pick<PhaseDef, "label" | "kind" | "leadSide" | "alternating">[],
  phaseIndex: number,
  side: DebateSide
): YieldAction | null {
  const phase = phases[phaseIndex];
  if (!phase || phase.kind === "prep") return null;
  const next = phases[phaseIndex + 1] ?? null;
  const nextText = next ? `進入「${next.label}」` : "辯論結束並交由天機判官裁決";

  if (!next) {
    return {
      label: "發言完畢・結束辯論",
      confirmLabel: "確定結束？再按一次",
      description: `結束「${phase.label}」，${nextText}。`,
      handsToOpponent: false,
    };
  }
  if (phase.alternating) {
    return {
      label: "結束質詢",
      confirmLabel: "確定結束質詢？再按一次",
      description: `提前結束「${phase.label}」，${nextText}。`,
      handsToOpponent: next.leadSide !== null && next.leadSide !== side,
    };
  }
  if (next.leadSide !== null && next.leadSide !== side) {
    return {
      label: "講完了，換對手發言",
      confirmLabel: "確定交棒？再按一次",
      description: `提前結束「${phase.label}」，${nextText}，由對手發言。`,
      handsToOpponent: true,
    };
  }
  return {
    label: "發言完畢・下一階段",
    confirmLabel: "確定進入下一階段？再按一次",
    description: `提前結束「${phase.label}」，${nextText}。`,
    handsToOpponent: false,
  };
}
