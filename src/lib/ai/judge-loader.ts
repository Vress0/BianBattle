// Loads the full match transcript from Supabase and turns it into a budgeted
// JudgeInput; shapes judgement rows for browsers. SERVER-ONLY.

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { JudgeError } from "@/lib/ai/judge-errors";
import { buildJudgeInput, type JudgeInput } from "@/lib/ai/judge-prompt";
import { buildBudgetedTranscript, type TranscriptSourceRow } from "@/lib/ai/judge-transcript";
import { formatKeyOf, resolveMatchPhases } from "@/lib/debate-formats";

/** Supabase/PostgREST returns at most 1000 rows per request by default. */
const PAGE_SIZE = 1000;
/** Hard ceiling — far beyond any timed debate; protects against abuse. */
export const MAX_TRANSCRIPT_ROWS = 5000;

export interface JudgeMatchRow {
  id: string;
  title: string;
  topic: string | null;
  pro_position?: string | null;
  con_position?: string | null;
  mode: string;
  phase_config?: unknown;
}

type PageFetcher = (from: number, to: number) => Promise<TranscriptSourceRow[]>;

/**
 * Fetches every message (paged, deterministic order). Refuses — rather than
 * silently truncating — if the match exceeds MAX_TRANSCRIPT_ROWS.
 */
export async function fetchAllTranscriptRows(fetchPage: PageFetcher): Promise<TranscriptSourceRow[]> {
  const rows: TranscriptSourceRow[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const page = await fetchPage(from, from + PAGE_SIZE - 1);
    rows.push(...page);
    if (rows.length > MAX_TRANSCRIPT_ROWS) {
      throw new JudgeError("transcript_unavailable", `transcript exceeds ${MAX_TRANSCRIPT_ROWS} messages`);
    }
    if (page.length < PAGE_SIZE) return rows;
  }
}

export function fetchMatchTranscript(admin: SupabaseClient, matchId: string): Promise<TranscriptSourceRow[]> {
  return fetchAllTranscriptRows(async (from, to) => {
    const { data, error } = await admin
      .from("match_messages")
      .select("id, side, content, phase, message_type, created_at")
      .eq("match_id", matchId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to);
    if (error) throw new JudgeError("transcript_unavailable", "match_messages query failed");
    return (data ?? []) as TranscriptSourceRow[];
  });
}

/** Debaters are anonymised as 正方/反方 — no nicknames or ids reach the model. */
export async function loadJudgeInput(
  admin: SupabaseClient,
  match: JudgeMatchRow,
  endedReason: string | null
): Promise<JudgeInput> {
  const rows = await fetchMatchTranscript(admin, match.id);
  return buildJudgeInput(
    {
      id: match.id,
      title: match.title,
      topic: match.topic ?? null,
      pro_position: match.pro_position ?? null,
      con_position: match.con_position ?? null,
      mode: match.mode,
      ended_reason: endedReason,
    },
    // Banter has no debate phases (free-form lines); debate uses its format.
    match.mode === "banter"
      ? { key: "banter", phases: [] }
      : { key: formatKeyOf(match.phase_config), phases: resolveMatchPhases(match.phase_config) },
    buildBudgetedTranscript(rows)
  );
}

const V2_FIELDS = ["rubric_version", "dimension_scores", "key_clashes", "citations", "improvements"] as const;

/**
 * Browser-safe judgement: strips raw model output / attempt log / token usage,
 * fills v2 fields from raw_result.output when the v2 columns are not migrated
 * yet, and exposes a small audit summary (mock flag, transcript completeness,
 * multi-pass agreement).
 */
export function toPublicJudgement<T extends Record<string, unknown>>(row: T | null) {
  if (!row) return null;
  const { raw_result, ...rest } = row;
  const raw = (raw_result ?? null) as {
    output?: Record<string, unknown>;
    meta?: {
      is_mock?: boolean;
      transcript?: { complete?: boolean; omitted_messages?: number; truncated_messages?: number };
      consistency?: { passes_succeeded?: number; winner_agreement?: boolean | null; max_dimension_gap?: number | null };
    };
  } | null;

  const out: Record<string, unknown> = { ...rest };
  for (const f of V2_FIELDS) {
    if (out[f] === undefined || out[f] === null) out[f] = raw?.output?.[f] ?? null;
  }
  out.audit = raw?.meta
    ? {
        is_mock: raw.meta.is_mock ?? rest.provider === "mock",
        transcript_complete: raw.meta.transcript?.complete ?? null,
        omitted_messages: raw.meta.transcript?.omitted_messages ?? 0,
        truncated_messages: raw.meta.transcript?.truncated_messages ?? 0,
        passes: raw.meta.consistency?.passes_succeeded ?? 1,
        winner_agreement: raw.meta.consistency?.winner_agreement ?? null,
        max_dimension_gap: raw.meta.consistency?.max_dimension_gap ?? null,
      }
    : null;
  return out;
}
