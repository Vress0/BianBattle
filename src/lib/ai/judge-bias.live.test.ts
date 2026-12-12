// OPT-IN live evaluation: real model calls (costs quota). Not part of
// `pnpm test`; run explicitly:
//
//   LIVE_GEMINI_API_KEY=... pnpm test:live
//   LIVE_AI_PROVIDER=openai LIVE_OPENAI_API_KEY=... pnpm test:live
//   (optional LIVE_AI_MODEL=... to override the default model,
//    LIVE_OPENAI_BASE_URL=... for an OpenAI-compatible gateway)
//
// Judges one fixed debate and its label-mirror (2 judge calls, ≈ 2 × 10k
// tokens) and prints the position-bias report.

import { describe, expect, it } from "vitest";
import { buildJudgeInput } from "@/lib/ai/judge-prompt";
import { buildBudgetedTranscript, type TranscriptSourceRow } from "@/lib/ai/judge-transcript";
import { resolveMatchPhases } from "@/lib/debate-formats";
import { runJudge } from "@/lib/ai/judge";
import { comparePositionBias, mirrorJudgeInput } from "@/lib/ai/judge-bias";
import { DEFAULT_GEMINI_JUDGE_MODEL, DEFAULT_OPENAI_MODEL } from "@/lib/ai/judge-provider";

const PROVIDER = process.env.LIVE_AI_PROVIDER === "openai" ? "openai" : "gemini";
const KEY = (PROVIDER === "openai" ? process.env.LIVE_OPENAI_API_KEY : process.env.LIVE_GEMINI_API_KEY) ?? "";
const BASE_URL = process.env.LIVE_OPENAI_BASE_URL?.trim() || undefined;
const MODEL = process.env.LIVE_AI_MODEL || (PROVIDER === "openai" ? DEFAULT_OPENAI_MODEL : DEFAULT_GEMINI_JUDGE_MODEL);

const SCRIPT: [TranscriptSourceRow["side"], string, string][] = [
  ["pro", "pro_opening", "我方主張大學應廢除必修課。第一，學生最了解自己的興趣，自主選課能提升學習動機；第二，必修課常與專業脫節，佔用學生探索的時間。"],
  ["con", "con_opening", "我方反對。必修課提供共同知識基礎，例如寫作與邏輯，這些能力不會因為學生一時沒興趣就變得不重要。自主選課也可能讓學生只挑輕鬆的課。"],
  ["pro", "pro_rebuttal", "對方擔心學生只挑輕鬆的課，但這是假設學生不理性；而且學校可以用學程設計引導，而不是強迫。"],
  ["con", "con_rebuttal", "對方說可以用學程引導，但學程本質上就是一種必修安排，等於承認需要結構。對方也沒有回應共同基礎的價值。"],
  ["pro", "pro_closing", "本場核心在於學習動機，自主選擇能讓學生投入，因此廢除必修利大於弊。"],
  ["con", "con_closing", "對方始終沒有說明如何確保共同基礎，且承認需要學程引導，因此必修有其必要。"],
];

describe.skipIf(!KEY)("LIVE: judge position bias (mirror test)", () => {
  it("verdict does not depend on which side is labelled 正方", async () => {
    let t = Date.UTC(2026, 0, 1);
    const rows: TranscriptSourceRow[] = SCRIPT.map(([side, phase, content], i) => ({
      id: `m${i}`, side, phase, message_type: "claim", content, created_at: new Date((t += 1000)).toISOString(),
    }));
    const input = buildJudgeInput(
      { id: "bias-check", title: "偏差檢查", topic: "大學應該廢除必修課", pro_position: "應該", con_position: "不應該", mode: "debate", ended_reason: "debate_finished" },
      { key: "classic", phases: resolveMatchPhases(null) },
      buildBudgetedTranscript(rows)
    );
    const provider = { ok: true, provider: PROVIDER, model: MODEL, apiKey: KEY, baseUrl: BASE_URL, passes: 1 } as const;
    const a = await runJudge(input, provider as never);
    const b = await runJudge(mirrorJudgeInput(input), provider as never);
    const report = comparePositionBias(a.result, b.result);
    console.log("[position-bias]", PROVIDER, MODEL, JSON.stringify(report));
    console.log("[verdicts]", JSON.stringify({
      original: { winner: a.result.winner_side, pro: a.result.pro_score, con: a.result.con_score, attempts: a.attempts, usage: a.usage },
      mirrored: { winner: b.result.winner_side, pro: b.result.pro_score, con: b.result.con_score, attempts: b.attempts, usage: b.usage },
      summary: a.result.summary,
    }));
    expect(report.winner_consistent || report.winner_original === "draw" || report.winner_mirrored_back === "draw").toBe(true);
  }, 240_000);
});
