// OpenAI-compatible (ChatGPT API) JSON transport — same contract as the Gemini transport
// (GeminiGenerate), so the judge, opponent, coach and prep runners work with
// either provider unchanged. SERVER-ONLY.
//
// - Works with api.openai.com or any OpenAI-compatible gateway
//   (OPENAI_BASE_URL, e.g. a university API gateway).
// - Plain fetch to the Chat Completions endpoint with Structured Outputs
//   (response_format json_schema, strict). No SDK, no SDK-side retries: every
//   attempt is counted — and billed — exactly once by our retry helper.
// - Schemas are written once in Gemini's Schema dialect and converted here.
//   Length / range limits (maxItems, minimum, maximum) are moved into the
//   field description instead of hard schema keywords; our own validators
//   still enforce them strictly and retry on violation.
// - Injectable fetch for tests; no network in unit tests.

import "server-only";
import type { Schema } from "@google/genai";
import type { GeminiGenerate, GeminiGenerateResponse } from "@/lib/ai/gemini-client";

export const OPENAI_DEFAULT_BASE_URL = "https://api.openai.com/v1";
export const OPENAI_CHAT_COMPLETIONS_URL = `${OPENAI_DEFAULT_BASE_URL}/chat/completions`;

type JsonSchema = Record<string, unknown>;

/**
 * Converts a Gemini response Schema into an OpenAI strict-mode JSON Schema:
 * every object gets additionalProperties:false and lists ALL its properties as
 * required; properties that were optional in Gemini become nullable instead.
 */
export function toOpenAiJsonSchema(schema: Schema): JsonSchema {
  const type = String(schema.type ?? "").toLowerCase();
  const out: JsonSchema = {};
  const notes: string[] = [];
  if (schema.description) notes.push(schema.description);

  switch (type) {
    case "object": {
      const props = schema.properties ?? {};
      const required = new Set(schema.required ?? []);
      const keys = orderedKeys(props, schema.propertyOrdering);
      const properties: Record<string, JsonSchema> = {};
      for (const k of keys) {
        const child = toOpenAiJsonSchema(props[k]);
        properties[k] = required.has(k) ? child : nullable(child);
      }
      out.type = "object";
      out.properties = properties;
      out.required = keys;
      out.additionalProperties = false;
      break;
    }
    case "array": {
      out.type = "array";
      out.items = schema.items ? toOpenAiJsonSchema(schema.items) : { type: "string" };
      if (schema.maxItems !== undefined) notes.push(`最多 ${schema.maxItems} 項`);
      if (schema.minItems !== undefined) notes.push(`至少 ${schema.minItems} 項`);
      break;
    }
    case "integer":
    case "number": {
      out.type = type;
      if (schema.minimum !== undefined && schema.maximum !== undefined) {
        notes.push(`範圍 ${schema.minimum}–${schema.maximum}`);
      } else if (schema.minimum !== undefined) {
        notes.push(`不小於 ${schema.minimum}`);
      } else if (schema.maximum !== undefined) {
        notes.push(`不大於 ${schema.maximum}`);
      }
      break;
    }
    case "boolean":
      out.type = "boolean";
      break;
    case "string":
    default: {
      out.type = "string";
      if (schema.enum && schema.enum.length > 0) out.enum = [...schema.enum];
      break;
    }
  }

  if (notes.length > 0) out.description = notes.join("；");
  return out;
}

function orderedKeys(props: Record<string, Schema>, ordering: string[] | undefined): string[] {
  const all = Object.keys(props);
  if (!ordering) return all;
  const first = ordering.filter((k) => k in props);
  return [...first, ...all.filter((k) => !first.includes(k))];
}

function nullable(s: JsonSchema): JsonSchema {
  return { anyOf: [s, { type: "null" }] };
}

/**
 * Reasoning models (o-series, gpt-5 and later) reject a custom temperature
 * and count hidden reasoning tokens against max_completion_tokens.
 */
export function isOpenAiReasoningModel(model: string): boolean {
  return /^(o\d|gpt-([5-9]|\d{2,}))/i.test(model.trim());
}

const REASONING_MIN_COMPLETION_TOKENS = 16_000;

interface ChatCompletionBody {
  choices?: {
    finish_reason?: string | null;
    message?: { content?: string | null; refusal?: string | null };
  }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
}

/** HTTP failure carrying only the status (never the response body). */
export class OpenAiHttpError extends Error {
  constructor(public readonly status: number) {
    super(`OpenAI HTTP ${status}`);
    this.name = "OpenAiHttpError";
  }
}

export interface OpenAiTransportOptions {
  /** OpenAI-compatible base URL ending in /v1. Default: api.openai.com. */
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

export function createOpenAiGenerate(apiKey: string, options: OpenAiTransportOptions = {}): GeminiGenerate {
  const url = `${(options.baseUrl ?? OPENAI_DEFAULT_BASE_URL).replace(/\/+$/, "")}/chat/completions`;
  const fetchImpl = options.fetchImpl ?? fetch;
  return async ({ model, systemInstruction, contents, signal, responseSchema, temperature, maxOutputTokens, reasoningEffort }) => {
    const reasoning = isOpenAiReasoningModel(model);
    const body: Record<string, unknown> = {
      model,
      messages: [
        { role: "system", content: systemInstruction },
        { role: "user", content: contents },
      ],
      max_completion_tokens: reasoning
        ? Math.max(maxOutputTokens ?? 8192, REASONING_MIN_COMPLETION_TOKENS)
        : maxOutputTokens ?? 8192,
    };
    if (reasoning) {
      body.reasoning_effort = reasoningEffort ?? "low";
    } else {
      body.temperature = temperature ?? 0.2;
      body.top_p = 0.9;
    }
    body.response_format = responseSchema
      ? {
          type: "json_schema",
          json_schema: { name: "bianbattle_output", strict: true, schema: toOpenAiJsonSchema(responseSchema) },
        }
      : { type: "json_object" };

    const res = await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) {
      // Body may echo request details — drop it; the status is enough to classify.
      await res.body?.cancel().catch(() => undefined);
      throw new OpenAiHttpError(res.status);
    }
    return mapOpenAiResponse((await res.json()) as ChatCompletionBody);
  };
}

/** Maps a Chat Completions body onto the shared response shape. */
export function mapOpenAiResponse(json: ChatCompletionBody): GeminiGenerateResponse {
  const choice = json.choices?.[0];
  const refusal = choice?.message?.refusal ?? null;
  const finish = choice?.finish_reason ?? null;
  let finishReason: string | null = finish;
  if (finish === "length") finishReason = "MAX_TOKENS";
  if (finish === "content_filter") finishReason = "SAFETY";
  return {
    text: choice?.message?.content ?? undefined,
    finishReason,
    blockReason: refusal ? "REFUSAL" : null,
    usage: {
      promptTokens: json.usage?.prompt_tokens ?? null,
      outputTokens: json.usage?.completion_tokens ?? null,
      totalTokens: json.usage?.total_tokens ?? null,
    },
  };
}
