import { describe, expect, it } from "vitest";
import {
  DEFAULT_GEMINI_JUDGE_MODEL,
  DEFAULT_OPENAI_MODEL,
  resolveCoachProvider,
  resolveJudgeProvider,
  resolveOpenAiBaseUrl,
  resolveOpponentProvider,
} from "@/lib/ai/judge-provider";

describe("resolveJudgeProvider — no silent mock fallback", () => {
  it("fails with not_configured when AI_JUDGE_PROVIDER is unset", () => {
    const r = resolveJudgeProvider({});
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("not_configured");
  });

  it("fails (does NOT fall back to mock) when gemini has no API key", () => {
    const r = resolveJudgeProvider({ AI_JUDGE_PROVIDER: "gemini", GEMINI_API_KEY: "  " });
    expect(r.ok).toBe(false);
    expect(r.provider).toBe("gemini");
    if (!r.ok) expect(r.error.code).toBe("not_configured");
  });

  it("fails with provider_unsupported for unimplemented providers", () => {
    for (const p of ["anthropic", "whatever"]) {
      const r = resolveJudgeProvider({ AI_JUDGE_PROVIDER: p, GEMINI_API_KEY: "k" });
      expect(r.ok).toBe(false);
      expect(r.provider).toBe("unsupported");
      if (!r.ok) expect(r.error.code).toBe("provider_unsupported");
    }
  });

  it("resolves gemini with default model and honours AI_JUDGE_MODEL", () => {
    const a = resolveJudgeProvider({ AI_JUDGE_PROVIDER: "Gemini", GEMINI_API_KEY: "k" });
    expect(a).toMatchObject({ ok: true, provider: "gemini", model: DEFAULT_GEMINI_JUDGE_MODEL });
    const b = resolveJudgeProvider({ AI_JUDGE_PROVIDER: "gemini", GEMINI_API_KEY: "k", AI_JUDGE_MODEL: "gemini-x" });
    expect(b).toMatchObject({ ok: true, model: "gemini-x" });
  });

  it("resolves openai with its own key and default model", () => {
    const r = resolveJudgeProvider({ AI_JUDGE_PROVIDER: "OpenAI", OPENAI_API_KEY: "sk-test" });
    expect(r).toMatchObject({ ok: true, provider: "openai", model: DEFAULT_OPENAI_MODEL, apiKey: "sk-test" });
    const m = resolveJudgeProvider({ AI_JUDGE_PROVIDER: "openai", OPENAI_API_KEY: "k", AI_JUDGE_MODEL: "gpt-4.1-mini" });
    expect(m).toMatchObject({ ok: true, model: "gpt-4.1-mini" });
  });

  it("openai without OPENAI_API_KEY fails — a Gemini key is not reused", () => {
    const r = resolveJudgeProvider({ AI_JUDGE_PROVIDER: "openai", GEMINI_API_KEY: "g" });
    expect(r.ok).toBe(false);
    expect(r.provider).toBe("openai");
    if (!r.ok) expect(r.error.code).toBe("not_configured");
  });

  it("rejects a model name from the other vendor instead of failing on every call", () => {
    const a = resolveJudgeProvider({ AI_JUDGE_PROVIDER: "openai", OPENAI_API_KEY: "k", AI_JUDGE_MODEL: "gemini-2.5-flash" });
    expect(a.ok).toBe(false);
    if (!a.ok) expect(a.error.code).toBe("not_configured");
    const b = resolveJudgeProvider({ AI_JUDGE_PROVIDER: "gemini", GEMINI_API_KEY: "k", AI_JUDGE_MODEL: "gpt-5-mini" });
    expect(b.ok).toBe(false);
  });

  it("OPENAI_BASE_URL: https gateway accepted; models must then be explicit", () => {
    const env = { AI_JUDGE_PROVIDER: "openai", OPENAI_API_KEY: "k", OPENAI_BASE_URL: "https://gw.example.edu/v1/" };
    const noModel = resolveJudgeProvider(env);
    expect(noModel.ok).toBe(false);
    if (!noModel.ok) expect(noModel.error.detail).toContain("AI_JUDGE_MODEL");
    expect(resolveOpponentProvider({ ...env, AI_JUDGE_MODEL: "gpt-6-sol" }).ok).toBe(false);
    expect(resolveJudgeProvider({ ...env, AI_JUDGE_MODEL: "gpt-6-sol" })).toMatchObject({
      ok: true,
      provider: "openai",
      model: "gpt-6-sol",
      baseUrl: "https://gw.example.edu/v1",
    });
  });

  it("OPENAI_BASE_URL: rejects plain http, credentials and garbage", () => {
    expect(resolveOpenAiBaseUrl(undefined)).toEqual({ ok: true, url: null });
    expect(resolveOpenAiBaseUrl("http://localhost:8000/v1")).toEqual({ ok: true, url: "http://localhost:8000/v1" });
    for (const bad of ["http://gw.example.edu/v1", "https://u:p@gw.example.edu/v1", "https://gw.example.edu/v1?x=1", "not a url"]) {
      expect(resolveOpenAiBaseUrl(bad).ok).toBe(false);
    }
  });

  it("opponent and coach follow the judge provider unless overridden", () => {
    const env = { AI_JUDGE_PROVIDER: "openai", OPENAI_API_KEY: "k", GEMINI_API_KEY: "g" };
    expect(resolveOpponentProvider(env)).toMatchObject({ ok: true, provider: "openai" });
    expect(resolveCoachProvider(env)).toMatchObject({ ok: true, provider: "openai" });
    expect(resolveOpponentProvider({ ...env, AI_OPPONENT_PROVIDER: "gemini" })).toMatchObject({ ok: true, provider: "gemini" });
    // An empty override line copied from .env.local.example means "unset".
    expect(resolveOpponentProvider({ ...env, AI_OPPONENT_PROVIDER: "" })).toMatchObject({ ok: true, provider: "openai" });
    expect(resolveCoachProvider({ ...env, AI_COACH_PROVIDER: " " })).toMatchObject({ ok: true, provider: "openai" });
  });

  it("allows mock only when explicitly requested", () => {
    expect(resolveJudgeProvider({ AI_JUDGE_PROVIDER: "mock" })).toMatchObject({ ok: true, provider: "mock" });
  });

  it("blocks mock in production unless explicitly allowed", () => {
    const blocked = resolveJudgeProvider({ AI_JUDGE_PROVIDER: "mock", NODE_ENV: "production" });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.error.code).toBe("mock_disabled");

    const allowed = resolveJudgeProvider({
      AI_JUDGE_PROVIDER: "mock",
      NODE_ENV: "production",
      AI_JUDGE_ALLOW_MOCK_IN_PRODUCTION: "true",
    });
    expect(allowed.ok).toBe(true);
  });
});
