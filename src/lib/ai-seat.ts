// AI seat helpers shared by server and client code.
// An AI seat is a match_players row with participant_type='ai' and
// user_id NULL (migration 20261110000300). Rows read before that migration
// have no participant_type column; they are always human.

import { DIFFICULTY_PROFILES, difficultyFromAiProfile } from "@/lib/ai/opponent/difficulty";

export const AI_OPPONENT_NAME = "天機劍靈";
export const AI_OPPONENT_LABEL = "天機劍靈（AI）";

/** "天機劍靈（AI・專家）" — label including the seat's difficulty. */
export function aiOpponentLabelFor(aiProfile: unknown): string {
  const level = DIFFICULTY_PROFILES[difficultyFromAiProfile(aiProfile)].label;
  return `${AI_OPPONENT_NAME}（AI・${level}）`;
}

export function isAiPlayerRow(row: { participant_type?: unknown; user_id?: unknown } | null | undefined): boolean {
  if (!row) return false;
  return row.participant_type === "ai" || row.user_id === null;
}

export function isAiMessageRow(row: { author_type?: unknown; user_id?: unknown } | null | undefined): boolean {
  if (!row) return false;
  return row.author_type === "ai" || row.user_id === null;
}

/** Provider recorded on an AI message, for labelling MOCK output in the UI. */
export function aiMessageProvider(row: { ai_meta?: unknown }): string | null {
  const meta = row.ai_meta as { provider?: unknown } | null | undefined;
  return typeof meta?.provider === "string" ? meta.provider : null;
}
