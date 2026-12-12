// Persistence port for match_judgements, used by judge-service.
//
// Atomic claiming relies only on constraints that already exist (ai_judge.sql):
//   * UNIQUE (match_id, judge_type)  → only one INSERT of a fresh row can win.
//   * Conditional UPDATE … WHERE id = ? AND status = ? AND updated_at = ?
//     → Postgres row locking re-checks the WHERE after a concurrent update,
//       so of N concurrent claimers exactly one matches; `updated_at`, as
//       stored by the DB and returned to the winner, acts as the claim token.
// No schema change is required for this. (An optional hardening migration is
// drafted in supabase/drafts/.)

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export type JudgementStatus = "pending" | "judging" | "completed" | "failed" | "skipped";

export interface JudgementRecord {
  id: string;
  match_id: string;
  judge_type: string;
  status: JudgementStatus;
  updated_at: string;
  [key: string]: unknown;
}

export type InsertClaimResult = { ok: true; row: JudgementRecord } | { ok: false; conflict: true };

export interface JudgementStore {
  get(matchId: string): Promise<JudgementRecord | null>;
  /** INSERT a fresh row; reports a unique-violation as `conflict`. */
  insert(matchId: string, fields: Record<string, unknown>): Promise<InsertClaimResult>;
  /** UPDATE only if the row still has the expected status + updated_at. */
  updateIf(
    id: string,
    expected: { status: JudgementStatus; updated_at: string },
    fields: Record<string, unknown>
  ): Promise<JudgementRecord | null>;
}

export class JudgementStoreError extends Error {
  /** "schema_missing" = a column we wrote does not exist (migration not applied). */
  readonly code: "schema_missing" | "db_error";
  constructor(message: string, code: "schema_missing" | "db_error" = "db_error") {
    super(message);
    this.name = "JudgementStoreError";
    this.code = code;
  }
}

/** PostgREST / Postgres codes for "column does not exist". */
function isMissingColumn(code: string | undefined): boolean {
  return code === "PGRST204" || code === "42703";
}

const JUDGE_TYPE = "ai";

export function createSupabaseJudgementStore(admin: SupabaseClient): JudgementStore {
  return {
    async get(matchId) {
      const { data, error } = await admin
        .from("match_judgements")
        .select("*")
        .eq("match_id", matchId)
        .eq("judge_type", JUDGE_TYPE)
        .maybeSingle();
      if (error) throw new JudgementStoreError("讀取裁決紀錄失敗");
      return (data as JudgementRecord | null) ?? null;
    },

    async insert(matchId, fields) {
      const { data, error } = await admin
        .from("match_judgements")
        .insert({ match_id: matchId, judge_type: JUDGE_TYPE, ...fields })
        .select("*")
        .single();
      if (error) {
        if (error.code === "23505") return { ok: false, conflict: true };
        if (isMissingColumn(error.code)) throw new JudgementStoreError("裁決紀錄欄位不存在", "schema_missing");
        throw new JudgementStoreError("建立裁決紀錄失敗");
      }
      return { ok: true, row: data as JudgementRecord };
    },

    async updateIf(id, expected, fields) {
      const { data, error } = await admin
        .from("match_judgements")
        .update(fields)
        .eq("id", id)
        .eq("status", expected.status)
        .eq("updated_at", expected.updated_at)
        .select("*");
      if (error) {
        if (isMissingColumn(error.code)) throw new JudgementStoreError("裁決紀錄欄位不存在", "schema_missing");
        throw new JudgementStoreError("更新裁決紀錄失敗");
      }
      return ((data as JudgementRecord[] | null) ?? [])[0] ?? null;
    },
  };
}
