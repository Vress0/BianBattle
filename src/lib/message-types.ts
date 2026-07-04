// 出招類型 (論/駁/問/破) — shared between the duel HUD, the messages API,
// and the AI judge. DB values are the English keys; UI shows the labels.

import type { DuelActionKey } from "@/components/match/DuelActionSeals";

export type ApiMessageType = "claim" | "rebuttal" | "question" | "flaw";

export const API_MESSAGE_TYPES: readonly ApiMessageType[] = [
  "claim",
  "rebuttal",
  "question",
  "flaw",
] as const;

export const MESSAGE_TYPE_LABELS: Record<ApiMessageType, string> = {
  claim: "論點",
  rebuttal: "反駁",
  question: "追問",
  flaw: "破綻",
};

/** Duel HUD seal key → DB message_type */
export const ACTION_TO_MESSAGE_TYPE: Record<DuelActionKey, ApiMessageType> = {
  argument: "claim",
  rebuttal: "rebuttal",
  question: "question",
  flaw: "flaw",
};

export function isApiMessageType(value: unknown): value is ApiMessageType {
  return typeof value === "string" && (API_MESSAGE_TYPES as readonly string[]).includes(value);
}

export function messageTypeLabel(value: string | null | undefined): string | null {
  if (!value || !isApiMessageType(value)) return null;
  return MESSAGE_TYPE_LABELS[value];
}
