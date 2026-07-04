import { GoogleGenAI, Type, type Schema } from "@google/genai";
import {
  buildJudgeUserPrompt,
  JUDGE_SYSTEM_PROMPT,
  type JudgeInput,
  type JudgeInputMessage,
} from "@/lib/ai/judge-prompt";
import { validateJudgeResult, type JudgeResult } from "@/lib/ai/judge-schema";

const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

const stringArraySchema: Schema = {
  type: Type.ARRAY,
  items: { type: Type.STRING },
  maxItems: "5",
};

const actionSideSchema: Schema = {
  type: Type.OBJECT,
  required: ["claim", "rebuttal", "question", "flaw", "comment"],
  properties: {
    claim: { type: Type.NUMBER, minimum: 0 },
    rebuttal: { type: Type.NUMBER, minimum: 0 },
    question: { type: Type.NUMBER, minimum: 0 },
    flaw: { type: Type.NUMBER, minimum: 0 },
    comment: { type: Type.STRING },
  },
};

const judgeResponseSchema: Schema = {
  type: Type.OBJECT,
  required: [
    "winner_side",
    "pro_score",
    "con_score",
    "summary",
    "pro_feedback",
    "con_feedback",
    "key_reasoning",
    "best_arguments",
    "weaknesses",
    "action_analysis",
  ],
  propertyOrdering: [
    "winner_side",
    "pro_score",
    "con_score",
    "summary",
    "pro_feedback",
    "con_feedback",
    "key_reasoning",
    "best_arguments",
    "weaknesses",
    "action_analysis",
  ],
  properties: {
    winner_side: {
      type: Type.STRING,
      format: "enum",
      enum: ["pro", "con", "draw"],
    },
    pro_score: { type: Type.NUMBER, minimum: 0, maximum: 100 },
    con_score: { type: Type.NUMBER, minimum: 0, maximum: 100 },
    summary: { type: Type.STRING },
    pro_feedback: { type: Type.STRING },
    con_feedback: { type: Type.STRING },
    key_reasoning: { type: Type.STRING },
    best_arguments: {
      type: Type.OBJECT,
      required: ["pro", "con"],
      properties: {
        pro: stringArraySchema,
        con: stringArraySchema,
      },
    },
    weaknesses: {
      type: Type.OBJECT,
      required: ["pro", "con"],
      properties: {
        pro: stringArraySchema,
        con: stringArraySchema,
      },
    },
    action_analysis: {
      type: Type.OBJECT,
      required: ["pro", "con"],
      properties: {
        pro: actionSideSchema,
        con: actionSideSchema,
      },
    },
  },
};

export class GeminiJudgeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GeminiJudgeError";
  }
}

export function getGeminiJudgeModel() {
  return process.env.AI_JUDGE_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

export async function runGeminiJudge(input: JudgeInput): Promise<{
  model: string;
  result: JudgeResult;
}> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new GeminiJudgeError("天機判官尚未完成設定");
  }

  const model = getGeminiJudgeModel();
  const ai = new GoogleGenAI({ apiKey });

  let responseText = "";
  try {
    const response = await ai.models.generateContent({
      model,
      contents: buildJudgeUserPrompt(input),
      config: {
        systemInstruction: JUDGE_SYSTEM_PROMPT,
        responseMimeType: "application/json",
        responseSchema: judgeResponseSchema,
        temperature: 0.15,
        topP: 0.9,
        maxOutputTokens: 4096,
      },
    });
    responseText = response.text ?? "";
  } catch {
    throw new GeminiJudgeError("天機判官請求失敗，請稍後重試");
  }

  if (!responseText.trim()) {
    throw new GeminiJudgeError("天機判官未回傳裁決內容");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJsonObject(responseText));
  } catch {
    throw new GeminiJudgeError("天機判官回傳格式不合法");
  }

  const normalized = normalizeGeminiResult(parsed, input);
  const validated = validateJudgeResult(normalized);
  if (!validated.ok) {
    throw new GeminiJudgeError(`天機判官回傳格式不合法：${validated.error}`);
  }

  return { model, result: validated.result };
}

function extractJsonObject(text: string): string {
  const trimmed = text.trim();
  const withoutFence = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  if (withoutFence.startsWith("{") && withoutFence.endsWith("}")) {
    return withoutFence;
  }

  const start = withoutFence.indexOf("{");
  const end = withoutFence.lastIndexOf("}");
  if (start >= 0 && end > start) {
    return withoutFence.slice(start, end + 1);
  }
  return withoutFence;
}

function normalizeGeminiResult(raw: unknown, input: JudgeInput): unknown {
  if (!isRecord(raw)) return raw;

  const proScore = normalizeScore(raw.pro_score);
  const conScore = normalizeScore(raw.con_score);
  const inferredWinner =
    proScore === null || conScore === null
      ? raw.winner_side
      : Math.abs(proScore - conScore) < 3
        ? "draw"
        : proScore > conScore
          ? "pro"
          : "con";

  return {
    winner_side: isWinner(raw.winner_side) ? raw.winner_side : inferredWinner,
    pro_score: proScore ?? raw.pro_score,
    con_score: conScore ?? raw.con_score,
    summary: normalizeString(
      raw.summary,
      `天機已完成裁決：正方 ${proScore ?? "?"} 分，反方 ${conScore ?? "?"} 分。`
    ),
    pro_feedback: normalizeString(raw.pro_feedback, "正方表現已納入裁決。"),
    con_feedback: normalizeString(raw.con_feedback, "反方表現已納入裁決。"),
    key_reasoning: normalizeString(raw.key_reasoning, "依論點、反駁、追問、破綻、結構與風度綜合評估。"),
    best_arguments: normalizeSideStringArrays(raw.best_arguments),
    weaknesses: normalizeSideStringArrays(raw.weaknesses),
    action_analysis: normalizeActionAnalysis(raw.action_analysis, input.messages),
  };
}

function normalizeScore(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function normalizeActionCount(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.round(n));
}

function normalizeString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    .map((item) => item.trim())
    .slice(0, 5);
}

function normalizeSideStringArrays(value: unknown): { pro: string[]; con: string[] } {
  const record = isRecord(value) ? value : {};
  return {
    pro: normalizeStringArray(record.pro),
    con: normalizeStringArray(record.con),
  };
}

function normalizeActionAnalysis(
  value: unknown,
  messages: JudgeInputMessage[]
): JudgeResult["action_analysis"] {
  const record = isRecord(value) ? value : {};
  return {
    pro: normalizeActionSide(record.pro, messages, "pro"),
    con: normalizeActionSide(record.con, messages, "con"),
  };
}

function normalizeActionSide(
  value: unknown,
  messages: JudgeInputMessage[],
  side: "pro" | "con"
): JudgeResult["action_analysis"]["pro"] {
  const record = isRecord(value) ? value : {};
  const fallbackCounts = countMessageTypes(messages, side);
  return {
    claim: normalizeActionCount(record.claim ?? fallbackCounts.claim),
    rebuttal: normalizeActionCount(record.rebuttal ?? fallbackCounts.rebuttal),
    question: normalizeActionCount(record.question ?? fallbackCounts.question),
    flaw: normalizeActionCount(record.flaw ?? fallbackCounts.flaw),
    comment: normalizeString(record.comment, "出招配置已納入裁決。"),
  };
}

function countMessageTypes(messages: JudgeInputMessage[], side: "pro" | "con") {
  const counts = { claim: 0, rebuttal: 0, question: 0, flaw: 0 };
  for (const message of messages) {
    if (message.side !== side) continue;
    if (
      message.message_type === "claim" ||
      message.message_type === "rebuttal" ||
      message.message_type === "question" ||
      message.message_type === "flaw"
    ) {
      counts[message.message_type] += 1;
    }
  }
  return counts;
}

function isWinner(value: unknown): value is JudgeResult["winner_side"] {
  return value === "pro" || value === "con" || value === "draw";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
