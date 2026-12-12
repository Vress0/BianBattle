// 人機嘴砲 — rules shared by the server (AI turn service, match page) and the
// client (create form, match room). Pure: no I/O.
//
// Banter stays free-for-all like human banter: the player may type at any
// time. 天機劍靈 answers every "burst" of the player's lines with one short
// comeback. A round is one AI line; after the last round the AI delivers a
// closing line and the match ends (practice: no winner, no stats).

import type { DebateSide } from "@/lib/debate-formats";
import {
  DEFAULT_AI_DIFFICULTY,
  resolveDifficulty,
  type AiDifficulty,
} from "@/lib/ai/opponent/difficulty";

export const BANTER_ROUND_OPTIONS = [5, 8, 12] as const;
export type BanterRounds = (typeof BANTER_ROUND_OPTIONS)[number];
export const DEFAULT_BANTER_ROUNDS: BanterRounds = 8;

/**
 * ended_reason for a banter practice that ran all its rounds. The DB CHECK
 * (matches_ended_reason_check) only allows 'debate_finished' for "the match
 * ran its full course", so banter reuses it; `mode` tells them apart and
 * every label goes through endedReasonLabel(reason, mode).
 */
export const BANTER_COMPLETE_REASON = "debate_finished";

/**
 * Wait this long after the player's latest line, so two lines sent back to
 * back are answered together. 邊發邊回: the AI does NOT wait for the player
 * to stop typing — both sides can fire at the same time.
 */
export const BANTER_SETTLE_MS = 1_500;

/**
 * 人機嘴砲 closes itself after this long with no new line from either side
 * (no timer otherwise, so an abandoned practice would stay "active" forever).
 */
export const BANTER_IDLE_LIMIT_MS = 30 * 60 * 1000;
/** DB-allowed ended_reason for an idle close (winner_side stays null). */
export const BANTER_IDLE_REASON = "timeout";

/** Idle since the last line (or since the start, if nobody spoke yet)? */
export function banterIdleExpired(
  activity: { startedAt: string | null; lastMessageAt: string | null },
  now: Date,
  limitMs = BANTER_IDLE_LIMIT_MS
): boolean {
  const last = activity.lastMessageAt ?? activity.startedAt;
  if (!last) return false;
  const t = new Date(last).getTime();
  return Number.isFinite(t) && now.getTime() - t >= limitMs;
}

export function isBanterRounds(v: unknown): v is BanterRounds {
  return typeof v === "number" && (BANTER_ROUND_OPTIONS as readonly number[]).includes(v);
}

/** Rounds stored on the AI seat's ai_profile (missing / invalid → default). */
export function banterRoundsFromAiProfile(profile: unknown): BanterRounds {
  if (typeof profile !== "object" || profile === null) return DEFAULT_BANTER_ROUNDS;
  const v = (profile as { banter_rounds?: unknown }).banter_rounds;
  return isBanterRounds(v) ? v : DEFAULT_BANTER_ROUNDS;
}

// ─── Banter style per difficulty (same keys as the debate levels) ───────────

export interface BanterStyle {
  label: string;
  /** One-line description shown in the create-match form. */
  summary: string;
  /** Behaviour injected into the system prompt. */
  style: string;
  length: { min: number; max: number };
  temperature: number;
}

export const BANTER_STYLES: Record<AiDifficulty, BanterStyle> = {
  beginner: {
    label: "初學者",
    summary: "溫和吐槽、梗比較直白，偶爾會露出破綻讓你反打，適合熱身。",
    style:
      "你是剛學會鬥嘴的新手：語氣輕鬆友善，用簡單直白的比喻或誇飾吐槽，一次只打一個點。" +
      "偶爾留下一個明顯的破綻（例如邏輯跳太快或自相矛盾的小地方），讓對手有機會反擊。",
    length: { min: 6, max: 60 },
    temperature: 0.95,
  },
  advanced: {
    label: "進階者",
    summary: "見招拆招，會抓你的原話反轉、用雙關和比喻回嘴。",
    style:
      "你是反應很快的嘴砲好手：先精準接住對手剛說的那句話，再用反轉、雙關、誇飾或比喻把它打回去，" +
      "最後順勢把話題拉回自己的立場。",
    length: { min: 8, max: 90 },
    temperature: 0.9,
  },
  expert: {
    label: "專家",
    summary: "毒舌宗師：連環回馬槍、呼應前面的梗、挖坑讓你自己跳，但絕不越線。",
    style:
      "你是嘴砲宗師：一句話裡同時拆對手的邏輯和建立自己的梗，會呼應雙方前面說過的話（callback）、" +
      "抓語病與自相矛盾，必要時用一句反問把對手逼進死角。犀利但優雅，絕不人身攻擊。",
    length: { min: 10, max: 120 },
    temperature: 0.85,
  },
};

export function banterStyleFor(difficulty: unknown): BanterStyle {
  return BANTER_STYLES[resolveDifficulty(difficulty)] ?? BANTER_STYLES[DEFAULT_AI_DIFFICULTY];
}

// ─── Tally + turn decision ──────────────────────────────────────────────────

/** Minimal view of a match message for counting banter lines. */
export interface BanterMessageView {
  fromAi: boolean;
  createdAt: string;
  /** AI lines only: how many player lines existed when the line was written. */
  answeredHuman?: number | null;
}

export interface BanterTally {
  aiLines: number;
  humanLines: number;
  /** Player lines already answered by the AI's latest line. */
  answeredHumanLines: number;
  lastHumanAt: string | null;
}

/** Reads ai_meta.answered_human from an AI message row. */
export function answeredFromAiMeta(meta: unknown): number | null {
  if (typeof meta !== "object" || meta === null) return null;
  const v = (meta as { answered_human?: unknown }).answered_human;
  return typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null;
}

/** Messages in chronological order. */
export function tallyBanter(messages: BanterMessageView[]): BanterTally {
  let aiLines = 0;
  let humanLines = 0;
  let answeredHumanLines = 0;
  let lastHumanAt: string | null = null;
  for (const m of messages) {
    if (m.fromAi) {
      aiLines += 1;
      // Lines written before answered_human existed answered everything before them.
      answeredHumanLines = m.answeredHuman ?? humanLines;
    } else {
      humanLines += 1;
      lastHumanAt = m.createdAt;
    }
  }
  return { aiLines, humanLines, answeredHumanLines: Math.min(answeredHumanLines, humanLines), lastHumanAt };
}

/**
 * True when the AI owes a line: the player said something it has not
 * answered yet, or the chat is empty and the AI holds 正方 (正方先開口).
 */
export function banterAwaitsAi(t: BanterTally & { rounds: number; aiSide: DebateSide }): boolean {
  if (t.aiLines >= t.rounds) return false;
  if (t.humanLines > t.answeredHumanLines) return true;
  return t.humanLines === 0 && t.aiLines === 0 && t.aiSide === "pro";
}

export interface BanterTurnState extends BanterTally {
  matchId: string;
  status: string;
  mode: string;
  aiSide: DebateSide;
  difficulty: AiDifficulty;
  rounds: number;
}

export type BanterDecision =
  | { action: "idle"; reason: "not_active" | "not_banter" | "waiting_human" | "settling" }
  | { action: "finish" }
  | { action: "speak"; turnKey: string; round: number; opening: boolean; final: boolean };

export function decideBanterTurn(
  state: BanterTurnState,
  now: Date,
  opts: { settleMs?: number } = {}
): BanterDecision {
  if (state.status !== "active") return { action: "idle", reason: "not_active" };
  if (state.mode !== "banter") return { action: "idle", reason: "not_banter" };
  // All rounds spoken but the match is still open (e.g. the finish write
  // failed last time): close it now.
  if (state.aiLines >= state.rounds) return { action: "finish" };
  if (!banterAwaitsAi(state)) return { action: "idle", reason: "waiting_human" };

  if (state.humanLines > state.answeredHumanLines) {
    const settleMs = opts.settleMs ?? BANTER_SETTLE_MS;
    if (state.lastHumanAt && now.getTime() - new Date(state.lastHumanAt).getTime() < settleMs) {
      return { action: "idle", reason: "settling" };
    }
  }

  return {
    action: "speak",
    // One key per AI line: concurrent pokes for the same line share one claim.
    turnKey: `b${state.aiLines}`,
    round: state.aiLines + 1,
    opening: state.aiLines === 0 && state.humanLines === 0,
    final: state.aiLines + 1 >= state.rounds,
  };
}

/**
 * The player line 天機劍靈 is answering: the newest player line after its own
 * last line (it answers the whole burst; the quote points at the latest).
 * null for an opening line or when every player line is already answered.
 */
export function banterReplyTarget(lines: { id: string; fromAi: boolean }[]): string | null {
  const last = lines[lines.length - 1];
  return last && !last.fromAi ? last.id : null;
}
