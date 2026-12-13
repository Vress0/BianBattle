// Generates one 天機劍靈 banter turn (1–3 short messages). SERVER-ONLY.
// Real provider (structured output + strict validation + timeout/retry) or
// the explicit mock; no silent fallback between them.

import "server-only";
import { Type, type Schema } from "@google/genai";
import { JudgeError } from "@/lib/ai/judge-errors";
import { withRetry, withTimeout, type Sleep } from "@/lib/ai/retry";
import {
  classifyTransportError,
  parseJsonResponse,
  type GeminiGenerate,
  type GeminiGenerateResponse,
} from "@/lib/ai/gemini-client";
import { createJsonGenerate } from "@/lib/ai/transport";
import type { OpponentOutcome, ReadyOpponentProvider } from "@/lib/ai/opponent/opponent-runner";
import {
  BANTER_MESSAGE_TYPES,
  buildBanterSystemPrompt,
  buildBanterUserPrompt,
  type BanterContext,
} from "@/lib/ai/banter/banter-prompt";
import { validateBanterLines, type BanterOutput } from "@/lib/ai/banter/banter-schema";
import { BANTER_STYLES } from "@/lib/ai/banter/banter-rules";

/** Banter must feel quick: shorter timeout than a debate speech. */
export const BANTER_ATTEMPT_TIMEOUT_MS = 20_000;
export const BANTER_MAX_ATTEMPTS = 2;

const banterLineSchema: Schema = {
  type: Type.OBJECT,
  required: ["content", "message_type"],
  propertyOrdering: ["content", "message_type"],
  properties: {
    content: { type: Type.STRING },
    message_type: { type: Type.STRING, format: "enum", enum: [...BANTER_MESSAGE_TYPES] },
  },
};

const banterSchema: Schema = {
  type: Type.OBJECT,
  required: ["lines"],
  properties: {
    lines: { type: Type.ARRAY, items: banterLineSchema, minItems: "1", maxItems: "3" },
  },
};

/** One AI turn: the messages to post, in order, plus call metadata. */
export type BanterOutcome = Omit<OpponentOutcome, "content" | "message_type"> & { lines: BanterOutput[] };

export interface RunBanterDeps {
  geminiGenerate?: GeminiGenerate;
  sleep?: Sleep;
  timeoutMs?: number;
  now?: () => number;
}

export async function runBanter(
  ctx: BanterContext,
  provider: ReadyOpponentProvider,
  deps: RunBanterDeps = {}
): Promise<BanterOutcome> {
  const now = deps.now ?? Date.now;
  const started = now();

  if (provider.provider === "mock") {
    const v = validateBanterLines(mockBanter(ctx), ctx.own_previous, ctx.difficulty, opponentLinesOf(ctx));
    if (!v.ok) throw new JudgeError("invalid_output", `mock banter: ${v.error}`);
    return { lines: v.lines, provider: "mock", model: provider.model, attempts: 1, latency_ms: now() - started, usage: null, failed_attempts: [] };
  }

  const generate = deps.geminiGenerate ?? createJsonGenerate(provider);
  const system = buildBanterSystemPrompt(ctx);
  const contents = buildBanterUserPrompt(ctx);
  const failed: { attempt: number; code: string }[] = [];

  const { value, attempts } = await withRetry(
    async () => {
      let response: GeminiGenerateResponse;
      try {
        response = await withTimeout(
          (signal) =>
            generate({
              model: provider.model,
              systemInstruction: system,
              contents,
              signal,
              responseSchema: banterSchema,
              temperature: BANTER_STYLES[ctx.difficulty]?.temperature ?? 0.9,
              maxOutputTokens: 1024,
              // 秒回: no hidden reasoning (measured ~1.5–1.8 s vs ~1.6–2.3 s on "low").
              reasoningEffort: "none",
            }),
          deps.timeoutMs ?? BANTER_ATTEMPT_TIMEOUT_MS
        );
      } catch (err) {
        throw classifyTransportError(err);
      }
      const v = validateBanterLines(parseJsonResponse(response), ctx.own_previous, ctx.difficulty, opponentLinesOf(ctx));
      if (!v.ok) throw new JudgeError("invalid_output", v.error);
      return { lines: v.lines, usage: response.usage };
    },
    {
      maxAttempts: BANTER_MAX_ATTEMPTS,
      baseDelayMs: 800,
      sleep: deps.sleep,
      onAttemptFailed: (e, attempt) => failed.push({ attempt, code: e.code }),
    }
  );

  return {
    lines: value.lines,
    provider: provider.provider,
    model: provider.model,
    attempts,
    latency_ms: now() - started,
    usage: value.usage,
    failed_attempts: failed,
  };
}

/** Everything the player said that the AI can see (it may quote any of it). */
function opponentLinesOf(ctx: BanterContext): string[] {
  return [...ctx.recent.filter((r) => r.speaker === "對手").map((r) => r.content), ...ctx.latest_opponent_lines];
}

// ─── Mock banter (explicit test mode only) ────────────────────────────────────
// Clearly marked template lines; vary by turn so they never trip the
// duplicate check. For UI / flow testing without spending quota.

function mockBanter(ctx: BanterContext): { lines: BanterOutput[] } {
  // The round, not own_previous.length: a turn may post two messages.
  const turn = ctx.round;
  // One distinct line per possible round (max 12), so the duplicate check
  // never fires on mock output.
  const LINES = [
    "你這論點跑得比外送還慢，我都等到涼了",
    "說得很好，下次記得把理由一起帶出門",
    "這招我看過，在你上一句就自己拆掉了",
    "你剛剛那句很有氣勢，可惜方向盤打錯邊",
    "我承認你很努力，但努力的方向在隔壁題目",
    "這球我接了，順便幫你撿回剛剛掉的邏輯",
    "聽完你的說法，我的咖啡都默默加了糖",
    "你這是換句話說，還是換個地方迷路",
    "精彩，建議申請專利，名稱就叫自圓其說",
    "我數了一下，你的理由跟週一一樣讓人想請假",
    "這回合算你贏一半，另一半我先寄放",
    "你的反擊像天氣預報，聽起來很準但常常下錯雨",
  ];
  const head = `[MOCK #${turn}] `;
  const body = ctx.final ? "收尾：今天先讓你一句，明天再讓你一句" : LINES[(turn - 1) % LINES.length];
  const first: BanterOutput = { content: `${head}${body}`, message_type: ctx.opening || ctx.final ? "claim" : "rebuttal" };
  // Every third turn sends a two-message combo, so multi-message turns are exercised.
  const FOLLOW_UPS = ["蛤，還要我再說一次嗎", "這題我先收下當紀念", "下一句記得帶腦袋來", "笑死，連反駁都在排隊"];
  if (turn % 3 === 0 && !ctx.final) {
    const follow = FOLLOW_UPS[Math.floor(turn / 3 - 1) % FOLLOW_UPS.length];
    return { lines: [first, { content: `[MOCK 補刀] ${follow}`, message_type: "rebuttal" }] };
  }
  return { lines: [first] };
}
