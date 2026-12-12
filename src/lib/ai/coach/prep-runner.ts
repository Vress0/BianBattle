// 備戰推演 runner. SERVER-ONLY.

import "server-only";
import { Type, type Schema } from "@google/genai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { JudgeError } from "@/lib/ai/judge-errors";
import type { ResolvedAiProvider } from "@/lib/ai/judge-provider";
import { runStructuredCall } from "@/lib/ai/structured-call";
import {
  buildPrepUserPrompt,
  mockPrep,
  PREP_SYSTEM_PROMPT,
  validatePrepResult,
  type PrepRequest,
  type PrepResult,
} from "@/lib/ai/coach/prep";

const S = { type: Type.STRING } as const;
const prepSchema: Schema = {
  type: Type.OBJECT,
  required: [
    "topic_analysis", "key_terms", "pro_views", "con_views", "framework",
    "rebuttal_directions", "cross_exam_questions", "practice_drills", "evidence_to_find",
  ],
  properties: {
    topic_analysis: S,
    key_terms: {
      type: Type.ARRAY,
      items: { type: Type.OBJECT, required: ["term", "definition", "why_it_matters"], properties: { term: S, definition: S, why_it_matters: S } },
    },
    pro_views: { type: Type.ARRAY, items: S },
    con_views: { type: Type.ARRAY, items: S },
    framework: {
      type: Type.OBJECT,
      required: ["thesis", "criterion", "arguments"],
      properties: {
        thesis: S,
        criterion: S,
        arguments: {
          type: Type.ARRAY,
          items: { type: Type.OBJECT, required: ["claim", "reasoning", "example_hint"], properties: { claim: S, reasoning: S, example_hint: S } },
        },
      },
    },
    rebuttal_directions: {
      type: Type.ARRAY,
      items: { type: Type.OBJECT, required: ["opponent_claim", "response"], properties: { opponent_claim: S, response: S } },
    },
    cross_exam_questions: { type: Type.ARRAY, items: S },
    practice_drills: { type: Type.ARRAY, items: S },
    evidence_to_find: { type: Type.ARRAY, items: S },
  },
};

export async function runPrep(
  req: PrepRequest,
  provider: Extract<ResolvedAiProvider, { ok: true }>
): Promise<{ result: PrepResult; provider: "gemini" | "openai" | "mock"; model: string }> {
  if (provider.provider === "mock") {
    const v = validatePrepResult(mockPrep(req));
    if (!v.ok) throw new JudgeError("invalid_output", `mock prep: ${v.error}`);
    return { result: v.value, provider: "mock", model: provider.model };
  }
  const out = await runStructuredCall({
    provider: provider.provider,
    apiKey: provider.apiKey,
    baseUrl: provider.baseUrl,
    model: provider.model,
    system: PREP_SYSTEM_PROMPT,
    contents: buildPrepUserPrompt(req),
    schema: prepSchema,
    validate: validatePrepResult,
    temperature: 0.5,
    maxOutputTokens: 6144,
    timeoutMs: 45_000,
    maxAttempts: 2,
  });
  return { result: out.value, provider: provider.provider, model: provider.model };
}

/**
 * Fairness gate: true when the user is seated in a live match against a
 * human. The prep tool must not become real-time ghost-writing.
 */
export async function isInLiveHumanMatch(admin: SupabaseClient, userId: string): Promise<boolean | null> {
  const { data: seats, error } = await admin
    .from("match_players")
    .select("match_id, match:matches!match_id!inner(status)")
    .eq("user_id", userId)
    .in("match.status", ["active", "waiting"]);
  if (error) return null;
  const ids = (seats ?? []).map((s) => s.match_id as string);
  if (ids.length === 0) return false;
  const { data: live, error: liveErr } = await admin.from("matches").select("*").in("id", ids.slice(0, 50));
  if (liveErr) return null;
  return (live ?? []).some((m) => m.status === "active" && m.has_ai !== true);
}
