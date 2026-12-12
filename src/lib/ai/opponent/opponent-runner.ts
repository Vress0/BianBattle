// Generates one AI opponent turn. SERVER-ONLY.
// Gemini (structured output + strict validation + timeout/retry) or the
// explicit mock; no silent fallback between them.

import "server-only";
import { Type, type Schema } from "@google/genai";
import { JudgeError } from "@/lib/ai/judge-errors";
import { withRetry, withTimeout, type Sleep } from "@/lib/ai/retry";
import {
  classifyTransportError,
  parseJsonResponse,
  type GeminiGenerate,
  type GeminiGenerateResponse,
  type GeminiUsage,
} from "@/lib/ai/gemini-client";
import type { ResolvedAiProvider } from "@/lib/ai/judge-provider";
import { createJsonGenerate } from "@/lib/ai/transport";
import {
  buildOpponentSystemPrompt,
  buildOpponentUserPrompt,
  lengthFor,
  ROLE_MESSAGE_TYPES,
  type OpponentContext,
} from "@/lib/ai/opponent/opponent-prompt";
import { validateOpponentOutput, type OpponentOutput } from "@/lib/ai/opponent/opponent-schema";
import { DIFFICULTY_PROFILES } from "@/lib/ai/opponent/difficulty";

export const OPPONENT_ATTEMPT_TIMEOUT_MS = 30_000;
export const OPPONENT_MAX_ATTEMPTS = 2;

export type ReadyOpponentProvider = Extract<ResolvedAiProvider, { ok: true }>;

export interface OpponentOutcome extends OpponentOutput {
  provider: "gemini" | "openai" | "mock";
  model: string;
  attempts: number;
  latency_ms: number;
  usage: GeminiUsage | null;
  failed_attempts: { attempt: number; code: string }[];
}

const opponentSchema: Schema = {
  type: Type.OBJECT,
  required: ["content", "message_type"],
  propertyOrdering: ["content", "message_type"],
  properties: {
    content: { type: Type.STRING },
    message_type: { type: Type.STRING, format: "enum", enum: ["claim", "rebuttal", "question", "flaw"] },
  },
};

export interface RunOpponentDeps {
  geminiGenerate?: GeminiGenerate;
  sleep?: Sleep;
  timeoutMs?: number;
  now?: () => number;
}

export async function runOpponent(
  ctx: OpponentContext,
  provider: ReadyOpponentProvider,
  deps: RunOpponentDeps = {}
): Promise<OpponentOutcome> {
  const now = deps.now ?? Date.now;
  const started = now();

  if (provider.provider === "mock") {
    const v = validateOpponentOutput(mockOpponent(ctx), ctx.role, ctx.own_previous, ctx.difficulty);
    if (!v.ok) throw new JudgeError("invalid_output", `mock opponent: ${v.error}`);
    return { ...v.output, provider: "mock", model: provider.model, attempts: 1, latency_ms: now() - started, usage: null, failed_attempts: [] };
  }

  const generate = deps.geminiGenerate ?? createJsonGenerate(provider);
  const system = buildOpponentSystemPrompt(ctx);
  const contents = buildOpponentUserPrompt(ctx);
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
              responseSchema: opponentSchema,
              temperature: DIFFICULTY_PROFILES[ctx.difficulty]?.temperature ?? 0.7,
              maxOutputTokens: 4096,
            }),
          deps.timeoutMs ?? OPPONENT_ATTEMPT_TIMEOUT_MS
        );
      } catch (err) {
        throw classifyTransportError(err);
      }
      const v = validateOpponentOutput(parseJsonResponse(response), ctx.role, ctx.own_previous, ctx.difficulty);
      if (!v.ok) throw new JudgeError("invalid_output", v.error);
      return { output: v.output, usage: response.usage };
    },
    {
      maxAttempts: OPPONENT_MAX_ATTEMPTS,
      baseDelayMs: 1_000,
      sleep: deps.sleep,
      onAttemptFailed: (e, attempt) => failed.push({ attempt, code: e.code }),
    }
  );

  return {
    ...value.output,
    provider: provider.provider,
    model: provider.model,
    attempts,
    latency_ms: now() - started,
    usage: value.usage,
    failed_attempts: failed,
  };
}

// ─── Mock opponent (explicit test mode only) ──────────────────────────────────
// Clearly marked template text; varies by turn so it never trips the
// duplicate check. Used for UI / flow testing without spending quota.

function mockOpponent(ctx: OpponentContext): OpponentOutput {
  const turn = ctx.own_previous.length + 1;
  const side = ctx.ai_side === "pro" ? "正方" : "反方";
  const head = `[MOCK 測試發言 #${turn}] `;
  const fill = (base: string, min: number) => {
    let s = head + base;
    let i = 1;
    while (Array.from(s).length < min) s += `補充說明第${turn}-${i++}點：本段為測試流程用的固定文字，非 AI 生成內容。`;
    return s.slice(0, lengthFor(ctx.role, ctx.difficulty).max);
  };
  const min = lengthFor(ctx.role, ctx.difficulty).min;
  const type = ROLE_MESSAGE_TYPES[ctx.role][0] as OpponentOutput["message_type"];
  const QUESTIONS = [
    "你剛才的主要論點，具體證據來源是什麼？",
    "如果反例成立，你的判準是否還站得住腳？",
    "你怎麼定義辯題中的關鍵詞，界線在哪裡？",
    "你提到的好處，成本由誰承擔、是否值得？",
    "有沒有實際案例支持你推論中的因果關係？",
    "對方若完全接受你的方案，最壞情況是什麼？",
  ];
  const ANSWERS = [
    "我方的回答是：前提並不成立，因為判準應以長期影響為準。",
    "直接回答：可以接受部分例外，但不影響整體結論的方向。",
    "我方認為這個問題混淆了手段與目的，目的仍然站得住。",
    "答案是否定的；你舉的情況屬於少數，不能推翻通則。",
    "我們有考慮成本，整體效益仍明顯大於所付出的代價。",
    "這個例子恰好支持我方，因為它顯示制度需要調整而非廢除。",
  ];
  switch (ctx.role) {
    case "question":
      return { content: `${head}${QUESTIONS[(turn - 1) % QUESTIONS.length]}`, message_type: "question" };
    case "answer":
      return { content: `${head}${ANSWERS[(turn - 1) % ANSWERS.length]}（${side}）`, message_type: "claim" };
    default:
      return { content: fill(`${side}就「${ctx.topic}」於${ctx.phase.label}提出論述。`, min), message_type: type };
  }
}
