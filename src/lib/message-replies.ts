// 回覆: a match message may point at an earlier line of the same match
// (match_messages.reply_to_id, migration 20261212000100_message_replies.sql).
// Used in banter, where both sides speak at the same time (邊發邊回) and a
// line needs to say which line it answers.
//
// Everything here degrades when the migration is missing: reads use
// select("*") (no reply_to_id → no quote), and inserts retry without the
// column instead of failing the message.

import type { SupabaseClient } from "@supabase/supabase-js";

/** Characters of the quoted line shown above a reply. */
export const REPLY_SNIPPET_CHARS = 40;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isMessageId(v: unknown): v is string {
  return typeof v === "string" && UUID_RE.test(v);
}

export function replySnippet(content: string, max = REPLY_SNIPPET_CHARS): string {
  const chars = Array.from(content.replace(/\s+/g, " ").trim());
  return chars.length > max ? `${chars.slice(0, max).join("")}…` : chars.join("");
}

/** reply_to_id from a select("*") row; null when absent or not migrated. */
export function replyToIdOf(row: Record<string, unknown>): string | null {
  return isMessageId(row.reply_to_id) ? row.reply_to_id : null;
}

/** PostgREST / Postgres error for "column reply_to_id does not exist". */
export function isMissingReplyColumn(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === "PGRST204" || error.code === "42703") return true;
  return typeof error.message === "string" && error.message.includes("reply_to_id");
}

/**
 * Insert a match message with an optional reply link. If the reply column is
 * not migrated yet, the message is still posted, without the link.
 */
export async function insertMatchMessage(
  admin: SupabaseClient,
  row: Record<string, unknown>,
  replyToId: string | null
): Promise<{ error: { code?: string; message?: string } | null; replyLinked: boolean }> {
  if (!replyToId) {
    const { error } = await admin.from("match_messages").insert(row);
    return { error, replyLinked: false };
  }
  const first = await admin.from("match_messages").insert({ ...row, reply_to_id: replyToId });
  if (!first.error) return { error: null, replyLinked: true };
  if (!isMissingReplyColumn(first.error)) return { error: first.error, replyLinked: false };
  const { error } = await admin.from("match_messages").insert(row);
  return { error, replyLinked: false };
}
