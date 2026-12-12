// Supabase adapters for the AI turn service. SERVER-ONLY (service role).
// Requires migration 20261110000300_ai_participants.sql.

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { advancePhase } from "@/lib/debate-engine";
import { resolveMatchPhases, type ResolvedPhase } from "@/lib/debate-formats";
import { isAiPlayerRow } from "@/lib/ai-seat";
import { buildBudgetedTranscript } from "@/lib/ai/judge-transcript";
import { fetchMatchTranscript } from "@/lib/ai/judge-loader";
import { buildOpponentContext } from "@/lib/ai/opponent/opponent-prompt";
import { difficultyFromAiProfile } from "@/lib/ai/opponent/difficulty";
import { runOpponent, type ReadyOpponentProvider } from "@/lib/ai/opponent/opponent-runner";
import type { AiTurnDeps, AiTurnRow, AiTurnState, AiTurnStore } from "@/lib/ai/opponent/ai-turn-service";

/** Opponent context budget (smaller than the judge's — sent every turn). */
const OPPONENT_TRANSCRIPT_BUDGET = 24_000;

export function createSupabaseAiTurnStore(admin: SupabaseClient): AiTurnStore {
  return {
    async get(matchId, turnKey) {
      const { data, error } = await admin
        .from("match_ai_turns")
        .select("*")
        .eq("match_id", matchId)
        .eq("turn_key", turnKey)
        .maybeSingle();
      if (error) throw new Error("ai turn read failed");
      return (data as AiTurnRow | null) ?? null;
    },
    async insert(matchId, turnKey, fields) {
      const { data, error } = await admin
        .from("match_ai_turns")
        .insert({ match_id: matchId, turn_key: turnKey, ...fields })
        .select("*")
        .single();
      if (error) {
        if (error.code === "23505") return { ok: false };
        throw new Error("ai turn insert failed");
      }
      return { ok: true, row: data as AiTurnRow };
    },
    async updateIf(matchId, turnKey, expected, fields) {
      const { data, error } = await admin
        .from("match_ai_turns")
        .update(fields)
        .eq("match_id", matchId)
        .eq("turn_key", turnKey)
        .eq("status", expected.status)
        .eq("updated_at", expected.updated_at)
        .select("*");
      if (error) throw new Error("ai turn update failed");
      return ((data as AiTurnRow[] | null) ?? [])[0] ?? null;
    },
  };
}

export async function loadAiTurnState(admin: SupabaseClient, matchId: string): Promise<AiTurnState | null> {
  const [{ data: match }, { data: players }] = await Promise.all([
    admin.from("matches").select("*").eq("id", matchId).maybeSingle(),
    admin.from("match_players").select("*").eq("match_id", matchId),
  ]);
  if (!match) return null;
  const ai = (players ?? []).find((p) => isAiPlayerRow(p));
  if (!ai || (ai.side !== "pro" && ai.side !== "con")) return null;

  const phaseIndex = (match.phase_index as number) ?? 0;
  const { count } = await admin
    .from("match_messages")
    .select("id", { count: "exact", head: true })
    .eq("match_id", matchId)
    .eq("round", phaseIndex + 1)
    .eq("side", ai.side)
    .eq("author_type", "ai");

  return {
    matchId,
    status: match.status as string,
    mode: match.mode as string,
    phaseIndex,
    currentPhase: (match.current_phase as string | null) ?? null,
    currentTurnSide: (match.current_turn_side as string | null) ?? null,
    phaseDeadlineAt: (match.phase_deadline_at as string | null) ?? null,
    phaseConfig: match.phase_config ?? null,
    aiSide: ai.side,
    difficulty: difficultyFromAiProfile(ai.ai_profile),
    aiMessagesInPhase: count ?? 0,
  };
}

export function createAiTurnDeps(
  admin: SupabaseClient,
  matchId: string,
  provider: ReadyOpponentProvider
): AiTurnDeps {
  return {
    store: createSupabaseAiTurnStore(admin),
    provider: { provider: provider.provider, model: provider.model },
    loadState: () => loadAiTurnState(admin, matchId),

    async buildContext(state, role, phase) {
      const [{ data: match }, rows] = await Promise.all([
        admin.from("matches").select("*").eq("id", matchId).single(),
        fetchMatchTranscript(admin, matchId),
      ]);
      const phases = resolveMatchPhases(state.phaseConfig);
      const ownPrevious = rows.filter((r) => r.side === state.aiSide).map((r) => r.content);
      const inPhase = rows.filter((r) => r.phase === phase.key);
      const latestOpp = [...inPhase].reverse().find((r) => r.side !== state.aiSide)?.content ?? null;
      return buildOpponentContext({
        topic: (match?.topic as string | null) ?? (match?.title as string) ?? "",
        pro_position: (match?.pro_position as string | null) ?? null,
        con_position: (match?.con_position as string | null) ?? null,
        aiSide: state.aiSide,
        role,
        difficulty: state.difficulty,
        phase,
        phases,
        transcript: buildBudgetedTranscript(rows, { charBudget: OPPONENT_TRANSCRIPT_BUDGET }),
        ownPrevious,
        latestOpponentMessage: latestOpp,
      });
    },

    generate: (ctx) => runOpponent(ctx, provider),

    async postMessage(state, turnKey, phase: ResolvedPhase, out) {
      const { error } = await admin.from("match_messages").insert({
        match_id: matchId,
        user_id: null,
        side: state.aiSide,
        content: out.content,
        round: state.phaseIndex + 1,
        phase: phase.key,
        message_type: out.message_type,
        author_type: "ai",
        ai_turn_key: turnKey,
        ai_meta: {
          provider: out.provider,
          model: out.model,
          attempts: out.attempts,
          latency_ms: out.latency_ms,
          usage: out.usage,
        },
      });
      if (error) {
        if (error.code === "23505") return "duplicate";
        throw new Error("ai message insert failed");
      }
      return "posted";
    },

    async passFloor(state, to) {
      await admin
        .from("matches")
        .update({ current_turn_side: to, updated_at: new Date().toISOString() })
        .eq("id", matchId)
        .eq("status", "active")
        .eq("phase_index", state.phaseIndex)
        .eq("current_turn_side", state.aiSide);
    },

    async yieldPhase(state) {
      await advancePhase(admin, matchId, { reason: "yield", expectedIndex: state.phaseIndex });
    },

    log: (msg, detail) => console.warn(msg, detail),
  };
}
