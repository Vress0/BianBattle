// Transcript budgeting for 天機裁決.
//
// Old behaviour: the route fetched `ORDER BY created_at LIMIT 100`, and every
// message was cut to 600 chars — so in a long match the *closing* phases were
// silently dropped. This module instead receives the FULL transcript and
// shrinks it in three escalating, recorded steps:
//
//   1. Fits the budget → sent verbatim.
//   2. Otherwise → find the largest uniform per-message cap (≥ MIN_MESSAGE_CAP)
//      that fits; every message is kept, long ones are truncated.
//   3. Still too large → every message is capped at MIN_MESSAGE_CAP, and each
//      phase gets a fair share of the budget (water-filling). Within a phase
//      that still overflows, messages are kept alternately from the start and
//      the end, so the middle is what gets omitted. Every phase — including
//      the closing statements — is therefore always represented, and the last
//      message of every phase is always kept.
//
// The result carries `meta` describing exactly what was cut, which is passed
// to the judge (so it does not assume omitted content = silence) and stored
// with the verdict for auditing.

export interface TranscriptSourceRow {
  id?: string;
  side: string;
  content: string;
  phase: string | null;
  message_type: string | null;
  created_at: string;
}

export interface TranscriptMessage {
  /** 1-based position in the full, chronological transcript. */
  seq: number;
  side: "pro" | "con";
  phase: string | null;
  message_type: string | null;
  content: string;
  truncated: boolean;
  original_length: number;
}

export interface TranscriptOmission {
  phase: string | null;
  from_seq: number;
  to_seq: number;
  count: number;
}

export interface TranscriptMeta {
  complete: boolean;
  strategy: "full" | "truncated" | "truncated_and_omitted";
  total_messages: number;
  included_messages: number;
  truncated_messages: number;
  omitted_messages: number;
  per_message_char_cap: number;
  char_budget: number;
  estimated_chars: number;
  omissions: TranscriptOmission[];
}

export interface BudgetedTranscript {
  messages: TranscriptMessage[];
  meta: TranscriptMeta;
}

export interface TranscriptBudgetOptions {
  /** Total characters of message content (+ per-message overhead) allowed. */
  charBudget?: number;
  /** Floor for per-message truncation. */
  minMessageCap?: number;
  /** Ceiling for any single message (matches the messages API limit). */
  maxMessageChars?: number;
  /** Approximate JSON/field overhead per message, in characters. */
  perMessageOverhead?: number;
}

// ~60k CJK chars ≈ 60–80k tokens worst case: well inside Gemini Flash's
// context, and bounds per-verdict cost.
export const DEFAULT_TRANSCRIPT_CHAR_BUDGET = 60_000;
export const DEFAULT_MIN_MESSAGE_CAP = 300;
export const DEFAULT_MAX_MESSAGE_CHARS = 2_000;
export const DEFAULT_PER_MESSAGE_OVERHEAD = 80;

const TRUNCATION_MARK = "…［本則過長，已截斷］";

interface Normalized {
  seq: number;
  side: "pro" | "con";
  phase: string | null;
  message_type: string | null;
  content: string;
}

export function buildBudgetedTranscript(
  rows: TranscriptSourceRow[],
  options: TranscriptBudgetOptions = {}
): BudgetedTranscript {
  const charBudget = options.charBudget ?? DEFAULT_TRANSCRIPT_CHAR_BUDGET;
  const minCap = options.minMessageCap ?? DEFAULT_MIN_MESSAGE_CAP;
  const maxChars = options.maxMessageChars ?? DEFAULT_MAX_MESSAGE_CHARS;
  const overhead = options.perMessageOverhead ?? DEFAULT_PER_MESSAGE_OVERHEAD;

  // Only real debater messages; seq reflects the full chronological order.
  const all: Normalized[] = rows
    .filter((r) => r.side === "pro" || r.side === "con")
    .map((r, i) => ({
      seq: i + 1,
      side: r.side as "pro" | "con",
      phase: r.phase,
      message_type: r.message_type,
      content: r.content ?? "",
    }));

  const cost = (len: number, cap: number) => Math.min(len, cap) + overhead;
  const totalCost = (cap: number) => all.reduce((sum, m) => sum + cost(m.content.length, cap), 0);

  // Step 1: verbatim (bounded only by the API's own per-message max).
  if (totalCost(maxChars) <= charBudget) {
    return finish(all, maxChars, "full", charBudget, []);
  }

  // Step 2: largest uniform cap that keeps every message.
  if (totalCost(minCap) <= charBudget) {
    let lo = minCap;
    let hi = maxChars;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (totalCost(mid) <= charBudget) lo = mid;
      else hi = mid - 1;
    }
    return finish(all, lo, "truncated", charBudget, []);
  }

  // Step 3: per-phase fair share at the minimum cap, omit from phase middles.
  const groups = groupByPhase(all);
  const needs = groups.map((g) => g.reduce((s, m) => s + cost(m.content.length, minCap), 0));
  const alloc = waterFill(needs, charBudget);

  const kept: Normalized[] = [];
  const omissions: TranscriptOmission[] = [];
  groups.forEach((group, gi) => {
    const { keep, omitted } = selectFromEnds(group, alloc[gi], (m) => cost(m.content.length, minCap));
    kept.push(...keep);
    if (omitted.length > 0) {
      omissions.push({
        phase: group[0].phase,
        from_seq: omitted[0].seq,
        to_seq: omitted[omitted.length - 1].seq,
        count: omitted.length,
      });
    }
  });
  kept.sort((a, b) => a.seq - b.seq);

  return finish(kept, minCap, "truncated_and_omitted", charBudget, omissions, all.length);

  function finish(
    selected: Normalized[],
    cap: number,
    strategy: TranscriptMeta["strategy"],
    budget: number,
    omitted: TranscriptOmission[],
    totalMessages = all.length
  ): BudgetedTranscript {
    let truncatedCount = 0;
    let estimated = 0;
    const messages = selected.map((m) => {
      const truncated = m.content.length > cap;
      if (truncated) truncatedCount += 1;
      const content = truncated ? `${m.content.slice(0, cap)}${TRUNCATION_MARK}` : m.content;
      estimated += Math.min(m.content.length, cap) + overhead;
      return {
        seq: m.seq,
        side: m.side,
        phase: m.phase,
        message_type: m.message_type,
        content,
        truncated,
        original_length: m.content.length,
      };
    });
    const omittedCount = totalMessages - messages.length;
    return {
      messages,
      meta: {
        complete: truncatedCount === 0 && omittedCount === 0,
        strategy,
        total_messages: totalMessages,
        included_messages: messages.length,
        truncated_messages: truncatedCount,
        omitted_messages: omittedCount,
        per_message_char_cap: cap,
        char_budget: budget,
        estimated_chars: estimated,
        omissions: omitted,
      },
    };
  }
}

/** Groups consecutive-by-first-appearance messages by phase, keeping order. */
function groupByPhase(messages: Normalized[]): Normalized[][] {
  const order: (string | null)[] = [];
  const map = new Map<string | null, Normalized[]>();
  for (const m of messages) {
    if (!map.has(m.phase)) {
      map.set(m.phase, []);
      order.push(m.phase);
    }
    map.get(m.phase)!.push(m);
  }
  return order.map((p) => map.get(p)!);
}

/** Max-min fair allocation: small groups get all they need, the rest split the remainder. */
export function waterFill(needs: number[], budget: number): number[] {
  const alloc = new Array<number>(needs.length).fill(0);
  const order = needs.map((n, i) => ({ n, i })).sort((a, b) => a.n - b.n);
  let remaining = budget;
  order.forEach(({ n, i }, k) => {
    const share = Math.floor(remaining / (order.length - k));
    alloc[i] = Math.min(n, share);
    remaining -= alloc[i];
  });
  return alloc;
}

/**
 * Keeps messages alternately from the start and end of a phase until the
 * allocation runs out. The final message of the phase is always kept (it is
 * usually the conclusion of that speech), even if it exceeds the allocation.
 */
function selectFromEnds<T extends { seq: number }>(
  group: T[],
  allocation: number,
  costOf: (m: T) => number
): { keep: T[]; omitted: T[] } {
  if (group.length === 0) return { keep: [], omitted: [] };

  const keepIdx = new Set<number>();
  let used = 0;
  let head = 0;
  let tail = group.length - 1;

  // Always keep the last message of the phase.
  keepIdx.add(tail);
  used += costOf(group[tail]);
  tail -= 1;

  let takeHead = true;
  while (head <= tail) {
    const idx = takeHead ? head : tail;
    const c = costOf(group[idx]);
    if (used + c > allocation) {
      // Try the other end once before giving up.
      const altIdx = takeHead ? tail : head;
      const altCost = costOf(group[altIdx]);
      if (used + altCost > allocation) break;
      keepIdx.add(altIdx);
      used += altCost;
      if (takeHead) tail -= 1;
      else head += 1;
      continue;
    }
    keepIdx.add(idx);
    used += c;
    if (takeHead) head += 1;
    else tail -= 1;
    takeHead = !takeHead;
  }

  const keep: T[] = [];
  const omitted: T[] = [];
  group.forEach((m, i) => (keepIdx.has(i) ? keep : omitted).push(m));
  return { keep, omitted };
}
