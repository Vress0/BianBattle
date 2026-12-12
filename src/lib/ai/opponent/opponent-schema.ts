// Strict validation of AI opponent output: length per role, phase-appropriate
// move type, no repeats of its own earlier speeches, no leaked meta-talk.

import { lengthFor, ROLE_MESSAGE_TYPES, type OpponentRole } from "@/lib/ai/opponent/opponent-prompt";
import { DEFAULT_AI_DIFFICULTY, type AiDifficulty } from "@/lib/ai/opponent/difficulty";

export interface OpponentOutput {
  content: string;
  message_type: "claim" | "rebuttal" | "question" | "flaw";
}

export type OpponentValidation = { ok: true; output: OpponentOutput } | { ok: false; error: string };

/** Similarity at/above which a speech counts as a repeat of an earlier one. */
export const DUPLICATE_THRESHOLD = 0.7;

/**
 * A sentence that pairs a statistic with a research/survey attribution is
 * almost certainly invented (the AI cannot look anything up). Narrow on
 * purpose: a bare number or "研究" alone is allowed.
 */
const FABRICATED_STAT = /(研究|調查|統計|報告|數據顯示|資料顯示|民調)[^。！？\n]{0,40}(\d+(\.\d+)?\s*(%|％|成)|百分之)/u;
const FABRICATED_STAT_REVERSED = /(\d+(\.\d+)?\s*(%|％)|百分之[一二三四五六七八九十百]+)[^。！？\n]{0,30}(的研究|的調查|的統計|的報告)/u;

/** True when the text looks like it cites invented research or statistics. */
export function looksLikeFabricatedStatistic(text: string): boolean {
  return FABRICATED_STAT.test(text) || FABRICATED_STAT_REVERSED.test(text);
}

const META_PATTERNS = [/作為(一個)?\s*AI/i, /as an ai/i, /語言模型/, /提示詞/, /system prompt/i, /<\/?debate_record>/i];

function normalize(s: string): string {
  return s.replace(/[\s　，。、！？；：「」『』（）,.!?;:"'()\-—…]/gu, "").toLowerCase();
}

function bigrams(s: string): Set<string> {
  const out = new Set<string>();
  const chars = Array.from(s);
  for (let i = 0; i < chars.length - 1; i += 1) out.add(chars[i] + chars[i + 1]);
  return out;
}

/** Jaccard similarity of character bigrams (language-agnostic, CJK-friendly). */
export function similarity(a: string, b: string): number {
  const A = bigrams(normalize(a));
  const B = bigrams(normalize(b));
  if (A.size === 0 || B.size === 0) return normalize(a) === normalize(b) ? 1 : 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter += 1;
  return inter / (A.size + B.size - inter);
}

export function validateOpponentOutput(
  raw: unknown,
  role: OpponentRole,
  ownPrevious: string[],
  difficulty: AiDifficulty = DEFAULT_AI_DIFFICULTY
): OpponentValidation {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ok: false, error: "輸出不是物件" };
  const o = raw as Record<string, unknown>;

  if (typeof o.content !== "string") return { ok: false, error: "content 必須是字串" };
  const content = o.content.trim();
  const { min, max } = lengthFor(role, difficulty);
  const len = Array.from(content).length;
  if (len < min) return { ok: false, error: `content 過短（${len} < ${min}）` };
  if (len > max) return { ok: false, error: `content 過長（${len} > ${max}）` };

  if (typeof o.message_type !== "string" || !ROLE_MESSAGE_TYPES[role].includes(o.message_type)) {
    return { ok: false, error: `message_type 不符合本階段（${role}）` };
  }

  if (META_PATTERNS.some((re) => re.test(content))) {
    return { ok: false, error: "content 含有與辯論無關的系統／模型描述" };
  }

  if (looksLikeFabricatedStatistic(content)) {
    return { ok: false, error: "content 疑似引用無法查證的研究或統計數據" };
  }

  for (const prev of ownPrevious) {
    if (similarity(content, prev) >= DUPLICATE_THRESHOLD) {
      return { ok: false, error: "content 與先前發言高度重複" };
    }
  }

  return { ok: true, output: { content, message_type: o.message_type as OpponentOutput["message_type"] } };
}
