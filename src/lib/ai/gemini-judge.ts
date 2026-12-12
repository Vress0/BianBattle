// Provider judge runner for 天機裁決 (debate, rubric v2) and 修嘴裁決 (banter,
// rubric banter-v1). Gemini or OpenAI transport. SERVER-ONLY.
//
// - Structured output (responseSchema built from the rubric) + strict
//   validation grounded in the transcript the model saw; no placeholder filling.
// - Per-attempt timeout; bounded retries only for transient failures.

import "server-only";
import { Type, type Schema } from "@google/genai";
import { JudgeError } from "@/lib/ai/judge-errors";
import { buildJudgeUserPrompt, JUDGE_SYSTEM_PROMPT, type JudgeInput } from "@/lib/ai/judge-prompt";
import {
  BANTER_RUBRIC,
  BANTER_RUBRIC_DIMENSIONS,
  DEBATE_RUBRIC,
  MAX_CITATIONS,
  MAX_CLASHES,
  MAX_LIST_ITEMS,
  RUBRIC,
  validateVerdict,
  type BanterDimensionKey,
  type DimensionKey,
  type JudgeResult,
  type JudgeRubric,
  type RubricDimension,
  type ValidationAudit,
  type ValidationContext,
} from "@/lib/ai/judge-schema";
import { withRetry, withTimeout, type Sleep } from "@/lib/ai/retry";
import { BANTER_JUDGE_SYSTEM_PROMPT, buildBanterJudgeUserPrompt } from "@/lib/ai/banter/banter-judge-prompt";
import {
  classifyTransportError,
  parseJsonResponse,
  type GeminiGenerate,
  type GeminiGenerateResponse,
  type GeminiUsage,
} from "@/lib/ai/gemini-client";

export { classifyTransportError };
export type { GeminiGenerate, GeminiGenerateResponse };

export const GEMINI_ATTEMPT_TIMEOUT_MS = 45_000;
export const GEMINI_MAX_ATTEMPTS = 2;
export const GEMINI_RETRY_BASE_DELAY_MS = 1_500;
const MAX_OUTPUT_TOKENS = 16_384; // 2.5 models count thinking tokens here too

const str: Schema = { type: Type.STRING };
const strList = (max: number): Schema => ({ type: Type.ARRAY, items: str, maxItems: String(max) });
const sidePair = (item: Schema): Schema => ({
  type: Type.OBJECT,
  required: ["pro", "con"],
  properties: { pro: item, con: item },
});

const sideScoresSchema = (dims: readonly RubricDimension[]): Schema => ({
  type: Type.OBJECT,
  required: dims.map((d) => d.key),
  propertyOrdering: dims.map((d) => d.key),
  properties: Object.fromEntries(
    dims.map((d) => [
      d.key,
      {
        type: Type.OBJECT,
        required: ["score", "reason"],
        properties: {
          score: { type: Type.INTEGER, minimum: 0, maximum: d.max },
          reason: str,
        },
      } satisfies Schema,
    ])
  ),
});

const actionSideSchema: Schema = {
  type: Type.OBJECT,
  required: ["claim", "rebuttal", "question", "flaw", "comment"],
  properties: {
    claim: { type: Type.INTEGER, minimum: 0 },
    rebuttal: { type: Type.INTEGER, minimum: 0 },
    question: { type: Type.INTEGER, minimum: 0 },
    flaw: { type: Type.INTEGER, minimum: 0 },
    comment: str,
  },
};

const JUDGE_FIELDS = [
  "winner_side",
  "dimension_scores",
  "summary",
  "key_reasoning",
  "key_clashes",
  "citations",
  "pro_feedback",
  "con_feedback",
  "improvements",
  "best_arguments",
  "weaknesses",
  "action_analysis",
];

/** Response schema for a rubric (the dimension block is the only difference). */
export function buildJudgeResponseSchema(dims: readonly RubricDimension[]): Schema {
  return {
    type: Type.OBJECT,
    required: JUDGE_FIELDS,
    propertyOrdering: JUDGE_FIELDS,
    properties: {
      winner_side: { type: Type.STRING, format: "enum", enum: ["pro", "con", "draw"] },
      dimension_scores: sidePair(sideScoresSchema(dims)),
      summary: str,
      key_reasoning: str,
      key_clashes: {
        type: Type.ARRAY,
        maxItems: String(MAX_CLASHES),
        items: {
          type: Type.OBJECT,
          required: ["issue", "pro_view", "con_view", "verdict", "analysis", "evidence_seqs"],
          properties: {
            issue: str,
            pro_view: str,
            con_view: str,
            verdict: { type: Type.STRING, format: "enum", enum: ["pro", "con", "even"] },
            analysis: str,
            evidence_seqs: { type: Type.ARRAY, items: { type: Type.INTEGER } },
          },
        },
      },
      citations: {
        type: Type.ARRAY,
        maxItems: String(MAX_CITATIONS),
        items: {
          type: Type.OBJECT,
          required: ["seq", "side", "quote", "usage"],
          properties: {
            seq: { type: Type.INTEGER },
            side: { type: Type.STRING, format: "enum", enum: ["pro", "con"] },
            quote: str,
            usage: str,
          },
        },
      },
      pro_feedback: str,
      con_feedback: str,
      improvements: sidePair(strList(MAX_LIST_ITEMS)),
      best_arguments: sidePair(strList(MAX_LIST_ITEMS)),
      weaknesses: sidePair(strList(MAX_LIST_ITEMS)),
      action_analysis: sidePair(actionSideSchema),
    },
  };
}

/** Debate (rubric v2) response schema. */
export const judgeResponseSchema: Schema = buildJudgeResponseSchema(RUBRIC);

/** What differs between verdict kinds: rubric, prompts and response schema. */
export interface JudgePromptSpec<K extends string = string> {
  rubric: JudgeRubric<K>;
  systemPrompt: string;
  buildUserPrompt: (input: JudgeInput) => string;
  responseSchema: Schema;
}

export const DEBATE_PROMPT_SPEC: JudgePromptSpec<DimensionKey> = {
  rubric: DEBATE_RUBRIC,
  systemPrompt: JUDGE_SYSTEM_PROMPT,
  buildUserPrompt: buildJudgeUserPrompt,
  responseSchema: judgeResponseSchema,
};

export const BANTER_PROMPT_SPEC: JudgePromptSpec<BanterDimensionKey> = {
  rubric: BANTER_RUBRIC,
  systemPrompt: BANTER_JUDGE_SYSTEM_PROMPT,
  buildUserPrompt: buildBanterJudgeUserPrompt,
  responseSchema: buildJudgeResponseSchema(BANTER_RUBRIC_DIMENSIONS),
};

/** 修嘴裁決 for banter matches, 天機裁決 for everything else. */
export function judgePromptSpecFor(mode: string | null | undefined): JudgePromptSpec {
  return mode === "banter" ? BANTER_PROMPT_SPEC : DEBATE_PROMPT_SPEC;
}

export interface GeminiJudgeOptions<K extends string = DimensionKey> {
  model: string;
  generate: GeminiGenerate;
  /** Verdict kind; defaults to the debate judge. */
  spec?: JudgePromptSpec<K>;
  timeoutMs?: number;
  maxAttempts?: number;
  baseDelayMs?: number;
  sleep?: Sleep;
}

export interface GeminiJudgeOutcome<K extends string = DimensionKey> {
  model: string;
  result: JudgeResult<K>;
  audit: ValidationAudit;
  attempts: number;
  usage: GeminiUsage;
  failedAttempts: { attempt: number; code: string; detail: string | null }[];
}

export function validationContextOf(input: JudgeInput): ValidationContext {
  return { messages: input.messages.map((m) => ({ seq: m.seq, side: m.side, content: m.content })) };
}

export async function runGeminiJudge<K extends string = DimensionKey>(
  input: JudgeInput,
  options: GeminiJudgeOptions<K>
): Promise<GeminiJudgeOutcome<K>> {
  const spec = (options.spec ?? DEBATE_PROMPT_SPEC) as JudgePromptSpec<K>;
  const contents = spec.buildUserPrompt(input);
  const ctx = validationContextOf(input);
  const failedAttempts: GeminiJudgeOutcome["failedAttempts"] = [];

  const { value, attempts } = await withRetry(
    async () => {
      let response: GeminiGenerateResponse;
      try {
        response = await withTimeout(
          (signal) =>
            options.generate({
              model: options.model,
              systemInstruction: spec.systemPrompt,
              contents,
              signal,
              responseSchema: spec.responseSchema,
              temperature: 0.1,
              maxOutputTokens: MAX_OUTPUT_TOKENS,
            }),
          options.timeoutMs ?? GEMINI_ATTEMPT_TIMEOUT_MS
        );
      } catch (err) {
        throw classifyTransportError(err);
      }
      const validated = validateVerdict(parseJsonResponse(response), ctx, spec.rubric);
      if (!validated.ok) throw new JudgeError("invalid_output", validated.error);
      return { result: validated.result, audit: validated.audit, usage: response.usage };
    },
    {
      maxAttempts: options.maxAttempts ?? GEMINI_MAX_ATTEMPTS,
      baseDelayMs: options.baseDelayMs ?? GEMINI_RETRY_BASE_DELAY_MS,
      sleep: options.sleep,
      onAttemptFailed: (e, attempt) => failedAttempts.push({ attempt, code: e.code, detail: e.detail }),
    }
  );

  return {
    model: options.model,
    result: value.result,
    audit: value.audit,
    usage: value.usage,
    attempts,
    failedAttempts,
  };
}
