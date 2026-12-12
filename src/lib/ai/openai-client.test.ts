import { describe, expect, it, vi } from "vitest";
import { Type, type Schema } from "@google/genai";
import {
  createOpenAiGenerate,
  isOpenAiReasoningModel,
  mapOpenAiResponse,
  OPENAI_CHAT_COMPLETIONS_URL,
  toOpenAiJsonSchema,
} from "@/lib/ai/openai-client";
import { classifyTransportError, parseJsonResponse } from "@/lib/ai/gemini-client";
import { judgeResponseSchema, runGeminiJudge } from "@/lib/ai/gemini-judge";
import { JudgeError } from "@/lib/ai/judge-errors";
import { makeJudgeInput, rawJudgeOutput } from "@/lib/ai/test-fixtures";

type Json = Record<string, unknown>;

/** Walks every sub-schema and returns them all. */
function walk(s: Json, acc: Json[] = []): Json[] {
  acc.push(s);
  if (s.properties) for (const v of Object.values(s.properties as Record<string, Json>)) walk(v, acc);
  if (s.items) walk(s.items as Json, acc);
  if (s.anyOf) for (const v of s.anyOf as Json[]) walk(v, acc);
  return acc;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function completion(content: string | null, extra: Json = {}): Json {
  return {
    choices: [{ finish_reason: "stop", message: { content, refusal: null }, ...extra }],
    usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 },
  };
}

describe("toOpenAiJsonSchema — strict-mode conversion", () => {
  const converted = toOpenAiJsonSchema(judgeResponseSchema);
  const all = walk(converted);

  it("every object is closed and lists all its properties as required", () => {
    const objects = all.filter((s) => s.type === "object");
    expect(objects.length).toBeGreaterThan(5);
    for (const o of objects) {
      expect(o.additionalProperties).toBe(false);
      expect([...(o.required as string[])].sort()).toEqual(Object.keys(o.properties as Json).sort());
    }
  });

  it("drops Gemini-only / hard-limit keywords and keeps limits as descriptions", () => {
    for (const s of all) {
      for (const k of ["propertyOrdering", "format", "maxItems", "minItems", "minimum", "maximum", "nullable"]) {
        expect(s).not.toHaveProperty(k);
      }
    }
    const citations = (converted.properties as Record<string, Json>).citations;
    expect(citations.description).toContain("最多 10 項");
  });

  it("keeps enums and lowercases types", () => {
    const winner = (converted.properties as Record<string, Json>).winner_side;
    expect(winner).toEqual({ type: "string", enum: ["pro", "con", "draw"] });
  });

  it("turns an optional property into a required nullable one", () => {
    const s: Schema = {
      type: Type.OBJECT,
      required: ["a"],
      properties: { a: { type: Type.STRING }, b: { type: Type.OBJECT, required: ["x"], properties: { x: { type: Type.INTEGER } } } },
    };
    const out = toOpenAiJsonSchema(s) as Json;
    expect(out.required).toEqual(["a", "b"]);
    const b = (out.properties as Record<string, Json>).b;
    expect(b.anyOf).toEqual([
      { type: "object", properties: { x: { type: "integer" } }, required: ["x"], additionalProperties: false },
      { type: "null" },
    ]);
  });
});

describe("createOpenAiGenerate (fake fetch — no real API call)", () => {
  const base = { systemInstruction: "SYS", contents: "USER", responseSchema: judgeResponseSchema };

  it("sends a strict json_schema request with the key only in the Authorization header", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(completion('{"ok":1}')));
    const gen = createOpenAiGenerate("sk-secret", { fetchImpl });
    const res = await gen({ ...base, model: "gpt-4.1-mini", signal: new AbortController().signal, temperature: 0.1, maxOutputTokens: 1000 });

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(OPENAI_CHAT_COMPLETIONS_URL);
    expect((init!.headers as Record<string, string>).Authorization).toBe("Bearer sk-secret");
    const body = JSON.parse(init!.body as string);
    expect(JSON.stringify(body)).not.toContain("sk-secret");
    expect(body.messages).toEqual([
      { role: "system", content: "SYS" },
      { role: "user", content: "USER" },
    ]);
    expect(body.response_format.type).toBe("json_schema");
    expect(body.response_format.json_schema.strict).toBe(true);
    expect(body.temperature).toBe(0.1);
    expect(body.max_completion_tokens).toBe(1000);
    expect(res).toMatchObject({ text: '{"ok":1}', finishReason: "stop", blockReason: null });
    expect(res.usage).toEqual({ promptTokens: 100, outputTokens: 50, totalTokens: 150 });
  });

  it("reasoning models: no temperature, low effort, room for reasoning tokens", async () => {
    expect(isOpenAiReasoningModel("gpt-5-mini")).toBe(true);
    expect(isOpenAiReasoningModel("o4-mini")).toBe(true);
    expect(isOpenAiReasoningModel("gpt-6.2-sol")).toBe(true);
    expect(isOpenAiReasoningModel("gpt-5.6-luna")).toBe(true);
    expect(isOpenAiReasoningModel("gpt-4.1-mini")).toBe(false);
    expect(isOpenAiReasoningModel("gpt-oss-120b")).toBe(false);
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(completion("{}")));
    await createOpenAiGenerate("k", { fetchImpl })({ ...base, model: "gpt-5-mini", signal: new AbortController().signal, temperature: 0.9, maxOutputTokens: 4096 });
    const body = JSON.parse(fetchImpl.mock.calls[0][1]!.body as string);
    expect(body).not.toHaveProperty("temperature");
    expect(body).not.toHaveProperty("top_p");
    expect(body.reasoning_effort).toBe("low");
    expect(body.max_completion_tokens).toBeGreaterThanOrEqual(16_000);
  });

  it("an OpenAI-compatible gateway gets the same request at its own base URL", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(completion("{}")));
    await createOpenAiGenerate("k", { baseUrl: "https://gw.example.edu/api/v1/", fetchImpl })({
      ...base,
      model: "gpt-6-luna",
      signal: new AbortController().signal,
    });
    expect(fetchImpl.mock.calls[0][0]).toBe("https://gw.example.edu/api/v1/chat/completions");
  });

  it("HTTP errors are classified by status and never carry the response body", async () => {
    const cases: [number, string][] = [
      [429, "rate_limited"],
      [500, "provider_error"],
      [401, "provider_rejected"],
      [400, "provider_rejected"],
    ];
    for (const [status, code] of cases) {
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ error: { message: "leaky detail sk-xyz" } }, status));
      const err = await createOpenAiGenerate("k", { fetchImpl })({ ...base, model: "gpt-4.1-mini", signal: new AbortController().signal }).catch((e) => e);
      const classified = classifyTransportError(err);
      expect(classified.code).toBe(code);
      expect(String(classified.detail)).not.toContain("leaky");
    }
  });
});

describe("mapOpenAiResponse → shared safety / JSON checks", () => {
  it("a refusal is reported as safety_blocked", () => {
    const r = mapOpenAiResponse({ choices: [{ finish_reason: "stop", message: { content: null, refusal: "I can't" } }] });
    expect(() => parseJsonResponse(r)).toThrowError(JudgeError);
    try {
      parseJsonResponse(r);
    } catch (e) {
      expect((e as JudgeError).code).toBe("safety_blocked");
    }
  });

  it("content_filter → safety_blocked; length → cut-off invalid_json", () => {
    const filtered = mapOpenAiResponse({ choices: [{ finish_reason: "content_filter", message: { content: "{}" } }] });
    try {
      parseJsonResponse(filtered);
      expect.unreachable();
    } catch (e) {
      expect((e as JudgeError).code).toBe("safety_blocked");
    }
    const cut = mapOpenAiResponse({ choices: [{ finish_reason: "length", message: { content: '{"a":' } }] });
    try {
      parseJsonResponse(cut);
      expect.unreachable();
    } catch (e) {
      expect((e as JudgeError).code).toBe("invalid_json");
      expect((e as JudgeError).detail).toContain("MAX_TOKENS");
    }
  });
});

describe("judge end-to-end over the OpenAI transport (fake fetch)", () => {
  it("a valid OpenAI reply passes the same strict judge validator", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(completion(JSON.stringify(rawJudgeOutput()))));
    const out = await runGeminiJudge(makeJudgeInput(), {
      model: "gpt-5-mini",
      generate: createOpenAiGenerate("k", { fetchImpl }),
      sleep: async () => {},
    });
    expect(out.result.winner_side).toBe("pro");
    expect(out.attempts).toBe(1);
  });

  it("an invalid OpenAI reply is retried and then fails — never accepted", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => jsonResponse(completion(JSON.stringify({ winner_side: "pro" }))));
    const err = await runGeminiJudge(makeJudgeInput(), {
      model: "gpt-5-mini",
      generate: createOpenAiGenerate("k", { fetchImpl }),
      sleep: async () => {},
    }).catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
