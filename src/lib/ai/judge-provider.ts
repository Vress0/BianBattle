// Provider resolution for the AI judge and the AI opponent. SERVER-ONLY.
//
// Judge:
//   AI_JUDGE_PROVIDER = gemini | openai | mock   (required — there is NO default)
//   AI_JUDGE_MODEL    = optional model override
//   AI_JUDGE_PASSES   = 1 | 2 (default 1). 2 = two independent judgements,
//                       averaged, with an agreement check (≈2× cost).
// Opponent:
//   AI_OPPONENT_PROVIDER = gemini | mock (defaults to AI_JUDGE_PROVIDER's value)
//   AI_OPPONENT_MODEL    = optional model override
// Shared:
//   GEMINI_API_KEY    = required for gemini
//   OPENAI_API_KEY    = required for openai (an OpenAI API key, not a ChatGPT subscription)
//   OPENAI_BASE_URL   = optional OpenAI-compatible gateway (https, ends in /v1).
//                       With a custom gateway every AI_*_MODEL must be set
//                       explicitly — the gateway's model names are its own.
//   AI_JUDGE_ALLOW_MOCK_IN_PRODUCTION = "true" to permit mock when NODE_ENV=production
//
// Rule: mock runs ONLY when explicitly requested. Missing provider, missing
// key or an unknown provider resolves to an error — never to a silent mock.

import "server-only";
import { JudgeError } from "@/lib/ai/judge-errors";

export const DEFAULT_GEMINI_JUDGE_MODEL = "gemini-2.5-flash";
export const DEFAULT_GEMINI_OPPONENT_MODEL = "gemini-2.5-flash";
export const DEFAULT_OPENAI_MODEL = "gpt-5-mini";
export const MOCK_JUDGE_MODEL = "mock-judge";
export const MOCK_OPPONENT_MODEL = "mock-opponent";

export type JudgeProviderName = "gemini" | "openai" | "mock";

export type ResolvedAiProvider =
  | { ok: true; provider: "gemini" | "openai"; model: string; apiKey: string; baseUrl?: string; passes: 1 | 2 }
  | { ok: true; provider: "mock"; model: string; passes: 1 | 2 }
  | { ok: false; provider: string; model: string | null; error: JudgeError };

export type ResolvedJudgeProvider = ResolvedAiProvider;

type Env = Record<string, string | undefined>;

function resolve(
  env: Env,
  requestedRaw: string | undefined,
  modelOverride: string | undefined,
  defaults: { gemini: string; mock: string; modelVar: string },
  passes: 1 | 2
): ResolvedAiProvider {
  const requested = (requestedRaw ?? "").trim().toLowerCase();

  if (!requested) {
    return {
      ok: false,
      provider: "unconfigured",
      model: null,
      error: new JudgeError("not_configured", "AI provider is not set"),
    };
  }

  if (requested === "mock") {
    if (env.NODE_ENV === "production" && env.AI_JUDGE_ALLOW_MOCK_IN_PRODUCTION !== "true") {
      return {
        ok: false,
        provider: "mock",
        model: defaults.mock,
        error: new JudgeError("mock_disabled", "mock requested in production without AI_JUDGE_ALLOW_MOCK_IN_PRODUCTION=true"),
      };
    }
    return { ok: true, provider: "mock", model: defaults.mock, passes };
  }

  if (requested === "gemini") {
    const model = modelOverride?.trim() || defaults.gemini;
    if (looksLikeOtherVendorModel(model, "gemini")) {
      return { ok: false, provider: "gemini", model, error: new JudgeError("not_configured", `model ${model.slice(0, 40)} is not a Gemini model`) };
    }
    const apiKey = env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      return { ok: false, provider: "gemini", model, error: new JudgeError("not_configured", "GEMINI_API_KEY is not set") };
    }
    return { ok: true, provider: "gemini", model, apiKey, passes };
  }

  if (requested === "openai") {
    const base = resolveOpenAiBaseUrl(env.OPENAI_BASE_URL);
    if (!base.ok) {
      return { ok: false, provider: "openai", model: null, error: new JudgeError("not_configured", base.error) };
    }
    if (base.url && !modelOverride?.trim()) {
      return {
        ok: false,
        provider: "openai",
        model: null,
        error: new JudgeError("not_configured", `${defaults.modelVar} must be set when OPENAI_BASE_URL is used`),
      };
    }
    const model = modelOverride?.trim() || DEFAULT_OPENAI_MODEL;
    if (looksLikeOtherVendorModel(model, "openai")) {
      return { ok: false, provider: "openai", model, error: new JudgeError("not_configured", `model ${model.slice(0, 40)} is not an OpenAI model`) };
    }
    const apiKey = env.OPENAI_API_KEY?.trim();
    if (!apiKey) {
      return { ok: false, provider: "openai", model, error: new JudgeError("not_configured", "OPENAI_API_KEY is not set") };
    }
    return base.url
      ? { ok: true, provider: "openai", model, apiKey, baseUrl: base.url, passes }
      : { ok: true, provider: "openai", model, apiKey, passes };
  }

  return {
    ok: false,
    provider: "unsupported",
    model: null,
    error: new JudgeError("provider_unsupported", `unsupported provider: ${requested.slice(0, 40)}`),
  };
}

export function resolveJudgeProvider(env: Env = process.env): ResolvedJudgeProvider {
  const passes = env.AI_JUDGE_PASSES?.trim() === "2" ? 2 : 1;
  return resolve(
    env,
    env.AI_JUDGE_PROVIDER,
    env.AI_JUDGE_MODEL,
    { gemini: DEFAULT_GEMINI_JUDGE_MODEL, mock: MOCK_JUDGE_MODEL, modelVar: "AI_JUDGE_MODEL" },
    passes
  );
}

export function resolveOpponentProvider(env: Env = process.env): ResolvedAiProvider {
  return resolve(
    env,
    env.AI_OPPONENT_PROVIDER?.trim() || env.AI_JUDGE_PROVIDER,
    env.AI_OPPONENT_MODEL,
    { gemini: DEFAULT_GEMINI_OPPONENT_MODEL, mock: MOCK_OPPONENT_MODEL, modelVar: "AI_OPPONENT_MODEL" },
    1
  );
}

export const MOCK_COACH_MODEL = "mock-coach";

/**
 * AI coach + debate-prep tool. AI_COACH_PROVIDER / AI_COACH_MODEL, defaulting
 * to the judge's provider (same no-silent-mock rule).
 */
export function resolveCoachProvider(env: Env = process.env): ResolvedAiProvider {
  return resolve(
    env,
    env.AI_COACH_PROVIDER?.trim() || env.AI_JUDGE_PROVIDER,
    env.AI_COACH_MODEL,
    { gemini: DEFAULT_GEMINI_OPPONENT_MODEL, mock: MOCK_COACH_MODEL, modelVar: "AI_COACH_MODEL" },
    1
  );
}

/**
 * Catches the common mistake of switching the provider but leaving the other
 * vendor's model name in AI_*_MODEL (e.g. openai + gemini-2.5-flash), which
 * would otherwise fail on every call with an opaque HTTP 4xx.
 */
function looksLikeOtherVendorModel(model: string, provider: "gemini" | "openai"): boolean {
  const m = model.toLowerCase();
  if (provider === "openai") return m.startsWith("gemini") || m.startsWith("models/gemini");
  return /^(gpt-|o\d|chatgpt)/.test(m);
}

/**
 * OPENAI_BASE_URL: unset → api.openai.com. Otherwise must be https (http only
 * for localhost), with no credentials, query or fragment in it.
 */
export function resolveOpenAiBaseUrl(raw: string | undefined): { ok: true; url: string | null } | { ok: false; error: string } {
  const v = raw?.trim();
  if (!v) return { ok: true, url: null };
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return { ok: false, error: "OPENAI_BASE_URL is not a valid URL" };
  }
  const local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
  if (u.protocol !== "https:" && !(u.protocol === "http:" && local)) {
    return { ok: false, error: "OPENAI_BASE_URL must use https" };
  }
  if (u.username || u.password || u.search || u.hash) {
    return { ok: false, error: "OPENAI_BASE_URL must not contain credentials, query or fragment" };
  }
  return { ok: true, url: `${u.origin}${u.pathname}`.replace(/\/+$/, "") };
}
