import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@google/genai";
import {
  classifyTransportError,
  runGeminiJudge,
  type GeminiGenerate,
  type GeminiGenerateResponse,
} from "@/lib/ai/gemini-judge";
import { AttemptsExhaustedError, withRetry, withTimeout } from "@/lib/ai/retry";
import { JudgeError } from "@/lib/ai/judge-errors";
import { makeJudgeInput, rawJudgeOutput } from "@/lib/ai/test-fixtures";

const noSleep = async () => {};
const usage = { promptTokens: 10, outputTokens: 5, totalTokens: 15 };
const ok = (body: unknown): GeminiGenerateResponse => ({
  text: typeof body === "string" ? body : JSON.stringify(body),
  finishReason: "STOP",
  blockReason: null,
  usage,
});

async function expectFailure(p: Promise<unknown>, code: string, attempts: number) {
  const err = await p.then(
    () => null,
    (e: unknown) => e
  );
  expect(err).toBeInstanceOf(AttemptsExhaustedError);
  expect((err as AttemptsExhaustedError).judgeError.code).toBe(code);
  expect((err as AttemptsExhaustedError).attempts).toBe(attempts);
}

describe("runGeminiJudge (fake transport — no real API call)", () => {
  const input = makeJudgeInput();

  it("returns a validated verdict on first success", async () => {
    const generate = vi.fn<GeminiGenerate>().mockResolvedValue(ok(rawJudgeOutput()));
    const out = await runGeminiJudge(input, { model: "m", generate, sleep: noSleep });
    expect(out.result.winner_side).toBe("pro");
    expect(out.attempts).toBe(1);
    expect(out.usage).toEqual(usage);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate.mock.calls[0][0].contents).toContain("<debate_record>");
    expect(generate.mock.calls[0][0].responseSchema).toBeDefined();
  });

  it("retries once on invalid output, then succeeds", async () => {
    const generate = vi
      .fn<GeminiGenerate>()
      .mockResolvedValueOnce(ok({ ...rawJudgeOutput(), summary: "" }))
      .mockResolvedValueOnce(ok(rawJudgeOutput()));
    const out = await runGeminiJudge(input, { model: "m", generate, sleep: noSleep });
    expect(out.attempts).toBe(2);
    expect(out.failedAttempts).toEqual([{ attempt: 1, code: "invalid_output", detail: expect.any(String) }]);
  });

  it("fails visibly (no placeholder content) when output stays invalid", async () => {
    const missing = { ...rawJudgeOutput() };
    delete missing.pro_feedback;
    const generate = vi.fn<GeminiGenerate>().mockResolvedValue(ok(missing));
    await expectFailure(runGeminiJudge(input, { model: "m", generate, sleep: noSleep }), "invalid_output", 2);
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it("classifies non-JSON and empty replies", async () => {
    await expectFailure(
      runGeminiJudge(input, { model: "m", generate: async () => ok("我判正方勝"), sleep: noSleep, maxAttempts: 1 }),
      "invalid_json",
      1
    );
    await expectFailure(
      runGeminiJudge(input, {
        model: "m",
        generate: async () => ({ ...ok(""), text: undefined }),
        sleep: noSleep,
        maxAttempts: 1,
      }),
      "empty_response",
      1
    );
  });

  it("accepts a ```json fenced reply", async () => {
    const out = await runGeminiJudge(input, {
      model: "m",
      generate: async () => ok("```json\n" + JSON.stringify(rawJudgeOutput()) + "\n```"),
      sleep: noSleep,
    });
    expect(out.result.pro_score).toBe(76);
  });

  it("does not retry safety blocks or auth/config rejections", async () => {
    const blocked = vi.fn<GeminiGenerate>().mockResolvedValue({ ...ok(""), finishReason: "SAFETY" });
    await expectFailure(runGeminiJudge(input, { model: "m", generate: blocked, sleep: noSleep }), "safety_blocked", 1);
    expect(blocked).toHaveBeenCalledTimes(1);

    const denied = vi.fn<GeminiGenerate>().mockRejectedValue(new ApiError({ message: "API key not valid", status: 400 }));
    await expectFailure(runGeminiJudge(input, { model: "m", generate: denied, sleep: noSleep }), "provider_rejected", 1);
    expect(denied).toHaveBeenCalledTimes(1);
  });

  it("retries 429 / 5xx with backoff and gives up after maxAttempts", async () => {
    const sleep = vi.fn(noSleep);
    const busy = vi.fn<GeminiGenerate>().mockRejectedValue(new ApiError({ message: "busy", status: 429 }));
    await expectFailure(runGeminiJudge(input, { model: "m", generate: busy, sleep, baseDelayMs: 100 }), "rate_limited", 2);
    expect(sleep).toHaveBeenCalledWith(200); // rate limits double the delay

    const down = vi
      .fn<GeminiGenerate>()
      .mockRejectedValueOnce(new ApiError({ message: "x", status: 503 }))
      .mockResolvedValueOnce(ok(rawJudgeOutput()));
    const out = await runGeminiJudge(input, { model: "m", generate: down, sleep: noSleep });
    expect(out.attempts).toBe(2);
  });

  it("times out a hung request and aborts its signal", async () => {
    let seenSignal: AbortSignal | null = null;
    const hang: GeminiGenerate = ({ signal }) => {
      seenSignal = signal;
      return new Promise(() => {});
    };
    await expectFailure(
      runGeminiJudge(input, { model: "m", generate: hang, sleep: noSleep, timeoutMs: 20, maxAttempts: 1 }),
      "timeout",
      1
    );
    expect(seenSignal!.aborted).toBe(true);
  });
});

describe("retry helpers", () => {
  it("withTimeout resolves fast work and rejects slow work", async () => {
    await expect(withTimeout(async () => 1, 50)).resolves.toBe(1);
    await expect(withTimeout(() => new Promise(() => {}), 10)).rejects.toMatchObject({ code: "timeout" });
  });

  it("withRetry stops immediately on non-retryable errors", async () => {
    const fn = vi.fn(async () => {
      throw new JudgeError("not_configured");
    });
    await expect(withRetry(fn, { maxAttempts: 3, baseDelayMs: 0, sleep: noSleep })).rejects.toBeInstanceOf(
      AttemptsExhaustedError
    );
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("classifyTransportError maps network errors to retryable provider_error", () => {
    expect(classifyTransportError(new TypeError("fetch failed"))).toMatchObject({ code: "provider_error", retryable: true });
    const abort = new Error("aborted");
    abort.name = "AbortError";
    expect(classifyTransportError(abort).code).toBe("timeout");
  });
});
