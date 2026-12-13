// Shared Gemini JSON transport for the judge and the AI opponent. SERVER-ONLY.
//
// - Structured output (responseSchema) only; callers validate strictly.
// - The SDK's own retry (default: 5 attempts) is disabled so every attempt is
//   counted — and billed — exactly once by our retry helper.
// - Injectable: tests pass a fake GeminiGenerate and never hit the network.

import "server-only";
import { ApiError, GoogleGenAI, type Schema } from "@google/genai";
import { JudgeError } from "@/lib/ai/judge-errors";

export interface GeminiGenerateRequest {
  model: string;
  systemInstruction: string;
  contents: string;
  signal: AbortSignal;
  responseSchema?: Schema;
  temperature?: number;
  maxOutputTokens?: number;
  /**
   * OpenAI reasoning models only (ignored elsewhere): how hard to think.
   * Default "low"; banter uses "none" so comebacks arrive in ~2 s.
   */
  reasoningEffort?: "none" | "low" | "medium";
}

export interface GeminiUsage {
  promptTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
}

export interface GeminiGenerateResponse {
  text: string | undefined;
  finishReason: string | null;
  blockReason: string | null;
  usage: GeminiUsage;
}

export type GeminiGenerate = (req: GeminiGenerateRequest) => Promise<GeminiGenerateResponse>;

export function createGeminiGenerate(apiKey: string): GeminiGenerate {
  const ai = new GoogleGenAI({ apiKey, httpOptions: { retryOptions: { attempts: 1 } } });
  return async ({ model, systemInstruction, contents, signal, responseSchema, temperature, maxOutputTokens }) => {
    const response = await ai.models.generateContent({
      model,
      contents,
      config: {
        systemInstruction,
        responseMimeType: "application/json",
        responseSchema,
        temperature: temperature ?? 0.2,
        topP: 0.9,
        maxOutputTokens: maxOutputTokens ?? 8192,
        abortSignal: signal,
        httpOptions: { retryOptions: { attempts: 1 } },
      },
    });
    const usage = response.usageMetadata;
    return {
      text: response.text,
      finishReason: response.candidates?.[0]?.finishReason ?? null,
      blockReason: response.promptFeedback?.blockReason ?? null,
      usage: {
        promptTokens: usage?.promptTokenCount ?? null,
        outputTokens: usage?.candidatesTokenCount ?? null,
        totalTokens: usage?.totalTokenCount ?? null,
      },
    };
  };
}

const SAFETY_FINISH = new Set(["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII"]);

/** Safety / empty / JSON checks shared by every caller. Returns parsed JSON. */
export function parseJsonResponse(response: GeminiGenerateResponse): unknown {
  if (response.blockReason) {
    throw new JudgeError("safety_blocked", `prompt blocked: ${response.blockReason}`);
  }
  const finish = response.finishReason;
  if (finish && SAFETY_FINISH.has(finish)) {
    throw new JudgeError("safety_blocked", `finishReason=${finish}`);
  }
  const text = response.text?.trim() ?? "";
  if (!text) {
    throw new JudgeError("empty_response", `finishReason=${finish ?? "unknown"}`);
  }
  try {
    return JSON.parse(stripCodeFence(text));
  } catch {
    throw new JudgeError("invalid_json", finish === "MAX_TOKENS" ? "output cut off by MAX_TOKENS" : "JSON.parse failed");
  }
}

/** Removes a ```json fence if present. Does not otherwise alter the text. */
function stripCodeFence(text: string): string {
  const m = text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return m ? m[1] : text;
}

export function classifyTransportError(err: unknown): JudgeError {
  if (err instanceof JudgeError) return err;
  if (err instanceof ApiError || hasNumericStatus(err)) {
    const status = (err as { status: number }).status;
    if (status === 429) return new JudgeError("rate_limited", `HTTP ${status}`);
    if (status === 408 || status >= 500) return new JudgeError("provider_error", `HTTP ${status}`);
    return new JudgeError("provider_rejected", `HTTP ${status}`);
  }
  if (err instanceof Error && err.name === "AbortError") {
    return new JudgeError("timeout", "request aborted");
  }
  // Network-level failures (DNS, reset, fetch failed) are transient. Only the
  // error class name is kept — messages may contain request details.
  return new JudgeError("provider_error", err instanceof Error ? err.name : "unknown");
}

function hasNumericStatus(err: unknown): boolean {
  return typeof err === "object" && err !== null && typeof (err as { status?: unknown }).status === "number";
}
