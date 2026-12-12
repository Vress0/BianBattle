// Supabase adapters for the 人機嘴砲 turn service. SERVER-ONLY (service role).
// Requires migration 20261110000300_ai_participants.sql (AI seat + AI
// message columns); no new schema.

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isAiMessageRow, isAiPlayerRow } from "@/lib/ai-seat";
import { settleMatch } from "@/lib/match-settlement";
import { difficultyFromAiProfile } from "@/lib/ai/opponent/difficulty";
import { createSupabaseAiTurnStore } from "@/lib/ai/opponent/ai-turn-supabase";
import type { ReadyOpponentProvider } from "@/lib/ai/opponent/opponent-runner";
import { BANTER_PROMPT_VERSION, buildBanterContext } from "@/lib/ai/banter/banter-prompt";
import { runBanter } from "@/lib/ai/banter/banter-runner";
import {
  BANTER_COMPLETE_REASON,
  answeredFromAiMeta,
  banterRoundsFromAiProfile,
  tallyBanter,
  type BanterTurnState,
} from "@/lib/ai/banter/banter-rules";
import type { BanterTurnDeps } from "@/lib/ai/banter/banter-turn-service";

/** Banter matches are short; this bounds one read. */
const MAX_BANTER_ROWS = 1000;

type Row = Record<string, unknown>;

interface Snapshot {
  match: Row;
  rows: Row[];
  state: BanterTurnState;
}

async function loadSnapshot(admin: SupabaseClient, matchId: string): Promise<Snapshot | null> {
  const [{ data: match }, { data: players }, { data: rows, error: rowsErr }] = await Promise.all([
    admin.from("matches").select("*").eq("id", matchId).maybeSingle(),
    admin.from("match_players").select("*").eq("match_id", matchId),
    admin
      .from("match_messages")
      .select("*")
      .eq("match_id", matchId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(0, MAX_BANTER_ROWS - 1),
  ]);
  if (!match || rowsErr) return null;
  const ai = (players ?? []).find((p) => isAiPlayerRow(p));
  if (!ai || (ai.side !== "pro" && ai.side !== "con")) return null;
  const human = (players ?? []).find((p) => !isAiPlayerRow(p) && p.user_id);

  let humanTypingAt: string | null = null;
  if (human?.user_id) {
    const { data: typing } = await admin
      .from("match_typing_status")
      .select("is_typing, last_typed_at")
      .eq("match_id", matchId)
      .eq("user_id", human.user_id)
      .maybeSingle();
    if (typing?.is_typing && typeof typing.last_typed_at === "string") humanTypingAt = typing.last_typed_at;
  }

  const list = (rows ?? []) as Row[];
  const tally = tallyBanter(
    list.map((r) => {
      const fromAi = isAiMessageRow(r as { author_type?: unknown; user_id?: unknown });
      return {
        fromAi,
        createdAt: r.created_at as string,
        answeredHuman: fromAi ? answeredFromAiMeta(r.ai_meta) : null,
      };
    })
  );

  return {
    match: match as Row,
    rows: list,
    state: {
      matchId,
      status: match.status as string,
      mode: match.mode as string,
      aiSide: ai.side,
      difficulty: difficultyFromAiProfile(ai.ai_profile),
      rounds: banterRoundsFromAiProfile(ai.ai_profile),
      humanTypingAt,
      ...tally,
    },
  };
}

export function createBanterTurnDeps(
  admin: SupabaseClient,
  matchId: string,
  provider: ReadyOpponentProvider
): BanterTurnDeps {
  // The context is built from the same snapshot the decision was made on.
  let last: Snapshot | null = null;

  return {
    store: createSupabaseAiTurnStore(admin),
    provider: { provider: provider.provider, model: provider.model },

    async loadState() {
      last = await loadSnapshot(admin, matchId);
      return last?.state ?? null;
    },

    async buildContext(state, line) {
      const snap = last ?? (await loadSnapshot(admin, matchId));
      if (!snap) throw new Error("banter snapshot unavailable");
      return buildBanterContext({
        topic: (snap.match.topic as string | null) ?? (snap.match.title as string) ?? "",
        pro_position: (snap.match.pro_position as string | null) ?? null,
        con_position: (snap.match.con_position as string | null) ?? null,
        aiSide: state.aiSide,
        difficulty: state.difficulty,
        round: line.round,
        rounds: state.rounds,
        opening: line.opening,
        final: line.final,
        lines: snap.rows.map((r) => ({ side: r.side as string, content: (r.content as string) ?? "" })),
      });
    },

    generate: (ctx) => runBanter(ctx, provider),

    async postMessage(state, line, out) {
      const { error } = await admin.from("match_messages").insert({
        match_id: matchId,
        user_id: null,
        side: state.aiSide,
        content: out.content,
        round: 1,
        phase: null,
        message_type: out.message_type,
        author_type: "ai",
        ai_turn_key: line.turnKey,
        ai_meta: {
          provider: out.provider,
          model: out.model,
          attempts: out.attempts,
          latency_ms: out.latency_ms,
          usage: out.usage,
          prompt_version: BANTER_PROMPT_VERSION,
          banter_round: line.round,
          answered_human: line.answeredHuman,
        },
      });
      if (error) {
        if (error.code === "23505") return "duplicate";
        throw new Error("ai banter insert failed");
      }
      return "posted";
    },

    async finishMatch() {
      const nowIso = new Date().toISOString();
      const { data: updated } = await admin
        .from("matches")
        .update({
          status: "finished",
          ended_at: nowIso,
          ended_reason: BANTER_COMPLETE_REASON,
          current_turn_side: null,
          updated_at: nowIso,
        })
        .eq("id", matchId)
        .eq("status", "active")
        .is("ended_at", null)
        .select("id");
      if ((updated?.length ?? 0) > 0) {
        await admin.from("match_typing_status").delete().eq("match_id", matchId);
      }
      // AI practice: marked settled without touching wins/losses/MMR. Idempotent.
      await settleMatch(admin, matchId);
    },

    log: (msg, detail) => console.warn(msg, detail),
  };
}
