// 天機教練 runner: builds the grounded coach input from the database and
// calls the model (or the explicit, labelled mock). SERVER-ONLY.

import "server-only";
import { Type, type Schema } from "@google/genai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { JudgeError } from "@/lib/ai/judge-errors";
import { fetchMatchTranscript, toPublicJudgement } from "@/lib/ai/judge-loader";
import { buildBudgetedTranscript } from "@/lib/ai/judge-transcript";
import { RUBRIC } from "@/lib/ai/judge-schema";
import { phaseLabel } from "@/lib/debate-formats";
import { isAiPlayerRow } from "@/lib/ai-seat";
import type { ResolvedAiProvider } from "@/lib/ai/judge-provider";
import { runStructuredCall } from "@/lib/ai/structured-call";
import {
  buildCoachUserPrompt,
  COACH_SYSTEM_PROMPT,
  mockCoach,
  validateCoachResponse,
  type CoachInput,
  type CoachResponse,
} from "@/lib/ai/coach/coach";

/** Coach context budget (chars of transcript). */
const COACH_TRANSCRIPT_BUDGET = 30_000;

export type CoachContextResult =
  | { ok: true; input: Omit<CoachInput, "question" | "previous_questions"> }
  | { ok: false; status: number; error: string };

type Dim = { score: number; reason: string };

export async function loadCoachContext(
  admin: SupabaseClient,
  matchId: string,
  userId: string
): Promise<CoachContextResult> {
  const [{ data: match }, { data: players }, { data: judgement }] = await Promise.all([
    admin.from("matches").select("*").eq("id", matchId).maybeSingle(),
    admin.from("match_players").select("*").eq("match_id", matchId),
    admin.from("match_judgements").select("*").eq("match_id", matchId).eq("judge_type", "ai").maybeSingle(),
  ]);
  if (!match) return { ok: false, status: 404, error: "找不到這場對戰" };
  const me = (players ?? []).find((p) => p.user_id === userId);
  if (!me || (me.side !== "pro" && me.side !== "con")) {
    return { ok: false, status: 403, error: "只有本場玩家可以請天機教練分析" };
  }
  if (match.status !== "finished") return { ok: false, status: 409, error: "戰局結束後才能請天機教練分析" };
  if (match.mode !== "debate") return { ok: false, status: 409, error: "天機教練目前只支援正式辯論" };

  let rows;
  try {
    rows = await fetchMatchTranscript(admin, matchId);
  } catch {
    return { ok: false, status: 503, error: "無法讀取本場逐字稿，請稍後再試" };
  }
  if (!rows.some((r) => r.side === me.side)) {
    return { ok: false, status: 409, error: "你在本場沒有發言紀錄，天機教練無從分析" };
  }

  const mySide = me.side as "pro" | "con";
  const oppSide = mySide === "pro" ? "con" : "pro";
  const transcript = buildBudgetedTranscript(rows, { charBudget: COACH_TRANSCRIPT_BUDGET });

  let verdict: CoachInput["verdict"] = null;
  const pub = judgement && judgement.status === "completed" ? toPublicJudgement(judgement) : null;
  const dims = pub?.dimension_scores as { pro?: Record<string, Dim>; con?: Record<string, Dim> } | null | undefined;
  if (pub && dims?.pro && dims?.con) {
    const rawOut = ((judgement?.raw_result as { output?: Record<string, unknown> } | null)?.output ?? {}) as {
      weaknesses?: { pro?: string[]; con?: string[] };
    };
    const describe = (side: "pro" | "con") =>
      Object.fromEntries(
        RUBRIC.map((d) => [
          d.key,
          { label: d.label, max: d.max, score: dims[side]?.[d.key]?.score ?? 0, reason: dims[side]?.[d.key]?.reason ?? "" },
        ])
      );
    const improvements = pub.improvements as { pro?: string[]; con?: string[] } | null;
    verdict = {
      my_total: (pub[`${mySide}_score`] as number | null) ?? 0,
      opponent_total: (pub[`${oppSide}_score`] as number | null) ?? 0,
      my_dimensions: describe(mySide),
      opponent_dimensions: describe(oppSide),
      key_clashes: (pub.key_clashes as unknown[] | null) ?? [],
      my_weaknesses: rawOut.weaknesses?.[mySide] ?? [],
      my_improvements: improvements?.[mySide] ?? [],
      summary: (pub.summary as string | null) ?? "",
    };
  }

  const position =
    (mySide === "pro" ? match.pro_position : match.con_position) ??
    (mySide === "pro" ? "支持辯題成立" : "反對辯題成立");

  return {
    ok: true,
    input: {
      topic: (match.topic as string | null) ?? (match.title as string),
      my_side: mySide,
      my_position: position as string,
      opponent_is_ai: (players ?? []).some((p) => p.side === oppSide && isAiPlayerRow(p)),
      outcome: {
        winner_side: (match.winner_side as "pro" | "con" | null) ?? (judgement?.winner_side as "draw" | null) ?? null,
        ended_reason: (match.ended_reason as string | null) ?? null,
      },
      verdict,
      transcript: transcript.messages.map((m) => ({
        seq: m.seq,
        side: m.side,
        speaker: m.side === mySide ? "你" : "對手",
        phase_label: phaseLabel(m.phase),
        content: m.content,
      })),
      transcript_complete: transcript.meta.complete,
    },
  };
}

const coachSchema: Schema = {
  type: Type.OBJECT,
  required: ["answer", "evidence", "fallacies", "drills"],
  propertyOrdering: ["answer", "evidence", "fallacies", "improved_example", "drills"],
  properties: {
    answer: { type: Type.STRING },
    evidence: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        required: ["seq", "quote", "note"],
        properties: { seq: { type: Type.INTEGER }, quote: { type: Type.STRING }, note: { type: Type.STRING } },
      },
    },
    fallacies: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        required: ["seq", "type", "explanation"],
        properties: { seq: { type: Type.INTEGER }, type: { type: Type.STRING }, explanation: { type: Type.STRING } },
      },
    },
    improved_example: {
      type: Type.OBJECT,
      required: ["based_on_seq", "text"],
      properties: { based_on_seq: { type: Type.INTEGER }, text: { type: Type.STRING } },
    },
    drills: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
};

export interface CoachOutcome {
  response: CoachResponse;
  provider: "gemini" | "openai" | "mock";
  model: string;
  meta: Record<string, unknown>;
}

export async function runCoach(input: CoachInput, provider: Extract<ResolvedAiProvider, { ok: true }>): Promise<CoachOutcome> {
  if (provider.provider === "mock") {
    const v = validateCoachResponse(mockCoach(input), input);
    if (!v.ok) throw new JudgeError("invalid_output", `mock coach: ${v.error}`);
    return { response: v.value, provider: "mock", model: provider.model, meta: { is_mock: true } };
  }
  const out = await runStructuredCall({
    provider: provider.provider,
    apiKey: provider.apiKey,
    baseUrl: provider.baseUrl,
    model: provider.model,
    system: COACH_SYSTEM_PROMPT,
    contents: buildCoachUserPrompt(input),
    schema: coachSchema,
    validate: (raw) => validateCoachResponse(raw, input),
    temperature: 0.4,
    maxOutputTokens: 4096,
    timeoutMs: 40_000,
    maxAttempts: 2,
  });
  return {
    response: out.value,
    provider: provider.provider,
    model: provider.model,
    meta: { attempts: out.attempts, latency_ms: out.latencyMs, usage: out.usage },
  };
}
