// Validation for POST /api/matches (pure; unit-tested).

import { buildPhaseConfig, DEFAULT_FORMAT_KEY, type DebateSide, type PhaseConfig } from "@/lib/debate-formats";
import { DEFAULT_AI_DIFFICULTY, isAiDifficulty, type AiDifficulty } from "@/lib/ai/opponent/difficulty";
import { DEFAULT_BANTER_ROUNDS, isBanterRounds, type BanterRounds } from "@/lib/ai/banter/banter-rules";

export type Opponent = "human" | "ai";

export interface CreateMatchRequest {
  mode: "debate" | "banter";
  opponent: Opponent;
  title: string;
  topic: string | null;
  pro_position: string | null;
  con_position: string | null;
  /** Human seat side for AI matches (random resolved by the caller). */
  side: DebateSide | "random";
  /** AI opponent level (AI matches only; ignored for human rooms). */
  difficulty: AiDifficulty;
  /** 人機嘴砲: AI lines before the match closes (banter AI only). */
  banter_rounds: BanterRounds;
  phase_config: PhaseConfig | null;
}

export type ParseResult = { ok: true; value: CreateMatchRequest } | { ok: false; error: string };

const LIMITS = { title: 60, topic: 120, position: 60 };

function optText(v: unknown, max: number, label: string): string | null | Error {
  if (v === undefined || v === null) return null;
  if (typeof v !== "string") return new Error(`${label}格式不正確`);
  const t = v.trim();
  if (!t) return null;
  if (t.length > max) return new Error(`${label}不可超過 ${max} 字`);
  return t;
}

export function parseCreateMatchRequest(body: unknown): ParseResult {
  if (typeof body !== "object" || body === null) return { ok: false, error: "請求格式不正確" };
  const b = body as Record<string, unknown>;

  const mode = b.mode;
  if (mode !== "debate" && mode !== "banter") return { ok: false, error: "模式不正確" };
  const opponent = b.opponent ?? "human";
  if (opponent !== "human" && opponent !== "ai") return { ok: false, error: "對手類型不正確" };

  const title = optText(b.title, LIMITS.title, "房間名稱");
  const topic = optText(b.topic, LIMITS.topic, "辯題");
  const pro = optText(b.pro_position, LIMITS.position, "正方立場");
  const con = optText(b.con_position, LIMITS.position, "反方立場");
  for (const v of [title, topic, pro, con]) if (v instanceof Error) return { ok: false, error: v.message };

  if (opponent === "human" && !title) return { ok: false, error: "請輸入房間名稱" };
  if (opponent === "ai" && !topic) {
    return { ok: false, error: mode === "banter" ? "與 AI 嘴砲請先選定題目" : "與 AI 對戰請先選定辯題" };
  }

  const side = b.side ?? "random";
  if (side !== "pro" && side !== "con" && side !== "random") return { ok: false, error: "正反方選擇不正確" };

  const rawDifficulty = b.difficulty ?? DEFAULT_AI_DIFFICULTY;
  if (opponent === "ai" && !isAiDifficulty(rawDifficulty)) return { ok: false, error: "AI 難度不正確" };
  const difficulty: AiDifficulty = isAiDifficulty(rawDifficulty) ? rawDifficulty : DEFAULT_AI_DIFFICULTY;

  const rawRounds = b.rounds ?? DEFAULT_BANTER_ROUNDS;
  if (opponent === "ai" && mode === "banter" && !isBanterRounds(rawRounds)) {
    return { ok: false, error: "嘴砲回合數不正確" };
  }
  const banter_rounds: BanterRounds = isBanterRounds(rawRounds) ? rawRounds : DEFAULT_BANTER_ROUNDS;

  let phase_config: PhaseConfig | null = null;
  if (mode === "debate") {
    const formatKey = typeof b.format === "string" ? b.format : DEFAULT_FORMAT_KEY;
    const durations = b.durations ?? {};
    if (typeof durations !== "object" || durations === null || Array.isArray(durations)) {
      return { ok: false, error: "階段時間格式不正確" };
    }
    const built = buildPhaseConfig(formatKey, durations as Record<string, unknown>);
    if (!built.ok) return { ok: false, error: built.error };
    phase_config = built.config;
  }

  return {
    ok: true,
    value: {
      mode,
      opponent,
      title:
        (title as string | null) ??
        `${mode === "banter" ? "AI 嘴砲" : "AI 練習"}：${(topic as string).slice(0, 40)}`,
      topic: topic as string | null,
      pro_position: pro as string | null,
      con_position: con as string | null,
      side,
      difficulty,
      banter_rounds,
      phase_config,
    },
  };
}
