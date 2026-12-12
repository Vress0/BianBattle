// Picks the JSON transport for a resolved (non-mock) provider. SERVER-ONLY.

import "server-only";
import { createGeminiGenerate, type GeminiGenerate } from "@/lib/ai/gemini-client";
import { createOpenAiGenerate } from "@/lib/ai/openai-client";

export type RealProviderName = "gemini" | "openai";

export function createJsonGenerate(provider: { provider: RealProviderName; apiKey: string; baseUrl?: string }): GeminiGenerate {
  return provider.provider === "openai"
    ? createOpenAiGenerate(provider.apiKey, { baseUrl: provider.baseUrl })
    : createGeminiGenerate(provider.apiKey);
}
