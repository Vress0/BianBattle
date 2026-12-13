// Strict validation of 天機劍靈's banter lines: length per level, allowed move
// type, no repeats, no leaked meta-talk, no invented statistics, and a small
// hard block-list for insults / profanity (the prompt forbids them; this is
// the backstop). A blocked word the AI uses on its own rejects the line (it is
// regenerated, never posted); a blocked word it merely QUOTES from the player
// (「說排隊是白癡行為？」) is masked as ○○ instead — quoting the opponent's
// words is how a comeback works, and discarding it would stall the match.

import { DEFAULT_AI_DIFFICULTY, type AiDifficulty } from "@/lib/ai/opponent/difficulty";
import { BANTER_MAX_LINES_PER_TURN, BANTER_STYLES } from "@/lib/ai/banter/banter-rules";
import { BANTER_MESSAGE_TYPES, type BanterMessageType } from "@/lib/ai/banter/banter-prompt";
import { DUPLICATE_THRESHOLD, looksLikeFabricatedStatistic, similarity } from "@/lib/ai/opponent/opponent-schema";

export interface BanterOutput {
  content: string;
  message_type: BanterMessageType;
}

export type BanterValidation = { ok: true; output: BanterOutput } | { ok: false; error: string };

const META_PATTERNS = [/作為(一個)?\s*AI/i, /as an ai/i, /語言模型/, /提示詞/, /system prompt/i, /<\/?banter_record>/i];

/** Speaker prefixes the model sometimes adds; the UI already shows the name. */
const SPEAKER_PREFIX = /^(天機劍靈|劍靈|AI|正方|反方)\s*[:：]/u;

/**
 * Words that are insults or profanity in any banter context. Deliberately
 * short: broad lists reject harmless jokes and burn retries.
 */
const BLOCKED_TERMS = [
  "幹你", "幹妳", "操你", "操妳", "他媽的", "靠北", "靠杯", "去死", "智障", "白痴", "白癡", "腦殘",
  "賤人", "婊子", "垃圾人",
];

export function containsBlockedTerm(text: string): boolean {
  return BLOCKED_TERMS.some((t) => text.includes(t));
}

const MASK = "○";

/**
 * Masks blocked words that also appear in the player's lines (a quote).
 * `ownTerm` is the first blocked word the AI introduced itself, if any.
 */
export function maskQuotedBlockedTerms(text: string, opponentLines: string[]): { text: string; ownTerm: string | null } {
  let out = text;
  for (const term of BLOCKED_TERMS) {
    if (!out.includes(term)) continue;
    if (!opponentLines.some((line) => line.includes(term))) return { text, ownTerm: term };
    out = out.split(term).join(MASK.repeat(Array.from(term).length));
  }
  return { text: out, ownTerm: null };
}

export function validateBanterOutput(
  raw: unknown,
  ownPrevious: string[],
  difficulty: AiDifficulty = DEFAULT_AI_DIFFICULTY,
  /** The player's lines the AI may quote (blocked words in them get masked). */
  opponentLines: string[] = []
): BanterValidation {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ok: false, error: "輸出不是物件" };
  const o = raw as Record<string, unknown>;

  if (typeof o.content !== "string") return { ok: false, error: "content 必須是字串" };
  const unquoted = o.content.trim().replace(/^[「『"]+|[」』"]+$/gu, "").trim();
  if (SPEAKER_PREFIX.test(unquoted)) return { ok: false, error: "content 不可加上說話者前綴" };
  // Masking keeps the length, so it can run before the length check.
  const masked = maskQuotedBlockedTerms(unquoted, opponentLines);
  if (masked.ownTerm) return { ok: false, error: "content 含有髒話或人身攻擊字眼" };
  const content = masked.text;

  const { min, max } = (BANTER_STYLES[difficulty] ?? BANTER_STYLES[DEFAULT_AI_DIFFICULTY]).length;
  const len = Array.from(content).length;
  if (len < min) return { ok: false, error: `content 過短（${len} < ${min}）` };
  if (len > max) return { ok: false, error: `content 過長（${len} > ${max}）` };
  if (content.split("\n").length > 3) return { ok: false, error: "content 應為一則訊息，不要分段條列" };

  if (typeof o.message_type !== "string" || !(BANTER_MESSAGE_TYPES as readonly string[]).includes(o.message_type)) {
    return { ok: false, error: "message_type 不正確" };
  }

  if (META_PATTERNS.some((re) => re.test(content))) {
    return { ok: false, error: "content 含有與嘴砲無關的系統／模型描述" };
  }
  if (looksLikeFabricatedStatistic(content)) {
    return { ok: false, error: "content 疑似引用無法查證的研究或統計數據" };
  }
  for (const prev of ownPrevious) {
    if (similarity(content, prev) >= DUPLICATE_THRESHOLD) {
      return { ok: false, error: "content 與先前的嘴砲高度重複" };
    }
  }

  return { ok: true, output: { content, message_type: o.message_type as BanterMessageType } };
}

export type BanterLinesValidation =
  | { ok: true; lines: BanterOutput[]; dropped: string[] }
  | { ok: false; error: string };

/**
 * One AI turn: {"lines": [{content, message_type}, ...]} with 1–3 messages.
 * Each message is checked like a single line (and against the earlier ones
 * of the same turn for repeats). Invalid messages are dropped — never posted
 * — as long as at least one survives; extra messages beyond 3 are ignored.
 * A bare {content, message_type} object is accepted as a one-line turn.
 */
export function validateBanterLines(
  raw: unknown,
  ownPrevious: string[],
  difficulty: AiDifficulty = DEFAULT_AI_DIFFICULTY,
  opponentLines: string[] = []
): BanterLinesValidation {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ok: false, error: "輸出不是物件" };
  const o = raw as Record<string, unknown>;
  const items: unknown[] = Array.isArray(o.lines) ? o.lines : typeof o.content === "string" ? [o] : [];
  if (items.length === 0) return { ok: false, error: "lines 必須是 1–3 則訊息" };

  const lines: BanterOutput[] = [];
  const dropped: string[] = [];
  for (const item of items.slice(0, BANTER_MAX_LINES_PER_TURN)) {
    const v = validateBanterOutput(item, [...ownPrevious, ...lines.map((l) => l.content)], difficulty, opponentLines);
    if (v.ok) lines.push(v.output);
    else dropped.push(v.error);
  }
  if (lines.length === 0) return { ok: false, error: dropped[0] ?? "沒有可用的訊息" };
  return { ok: true, lines, dropped };
}
