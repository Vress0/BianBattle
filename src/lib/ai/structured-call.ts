// One structured-JSON model call (Gemini or OpenAI) with timeout, bounded retry and strict
// validation — shared by the AI coach and the debate-prep tool. SERVER-ONLY.
// (The judge and the opponent keep their own tuned runners.)

import "server-only";
import type { Schema } from "@google/genai";
import { JudgeError } from "@/lib/ai/judge-errors";
import { withRetry, withTimeout, type Sleep } from "@/lib/ai/retry";
import { createJsonGenerate, type RealProviderName } from "@/lib/ai/transport";
import {
  classifyTransportError,
  parseJsonResponse,
  type GeminiGenerate,
  type GeminiUsage,
} from "@/lib/ai/gemini-client";

export interface StructuredCallOptions<T> {
  provider: RealProviderName;
  apiKey: string;
  baseUrl?: string;
  model: string;
  system: string;
  contents: string;
  schema: Schema;
  /** Return the typed value, or an error string → retried once as invalid_output. */
  validate: (raw: unknown) => { ok: true; value: T } | { ok: false; error: string };
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
  maxAttempts?: number;
  generate?: GeminiGenerate;
  sleep?: Sleep;
}

export interface StructuredCallResult<T> {
  value: T;
  attempts: number;
  usage: GeminiUsage | null;
  latencyMs: number;
}

export async function runStructuredCall<T>(opts: StructuredCallOptions<T>): Promise<StructuredCallResult<T>> {
  const started = Date.now();
  const generate = opts.generate ?? createJsonGenerate({ provider: opts.provider, apiKey: opts.apiKey, baseUrl: opts.baseUrl });
  const { value, attempts } = await withRetry(
    async () => {
      let response;
      try {
        response = await withTimeout(
          (signal) =>
            generate({
              model: opts.model,
              systemInstruction: opts.system,
              contents: opts.contents,
              signal,
              responseSchema: opts.schema,
              temperature: opts.temperature ?? 0.4,
              maxOutputTokens: opts.maxOutputTokens ?? 4096,
            }),
          opts.timeoutMs ?? 40_000
        );
      } catch (err) {
        throw classifyTransportError(err);
      }
      const v = opts.validate(parseJsonResponse(response));
      if (!v.ok) throw new JudgeError("invalid_output", v.error);
      return { value: v.value, usage: response.usage };
    },
    { maxAttempts: opts.maxAttempts ?? 2, baseDelayMs: 1_000, sleep: opts.sleep }
  );
  return { value: value.value, attempts, usage: value.usage, latencyMs: Date.now() - started };
}
