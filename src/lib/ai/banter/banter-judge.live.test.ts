// OPT-IN live evaluation of 修嘴裁決: real model calls (costs quota). Not part
// of `pnpm test`; run explicitly, e.g. for the school gateway:
//
//   RUN_LIVE_AI_TESTS=1 LIVE_AI_PROVIDER=openai LIVE_OPENAI_API_KEY=... \
//     LIVE_OPENAI_BASE_URL=... LIVE_AI_MODEL=gpt-6.2-sol \
//     pnpm exec vitest run src/lib/ai/banter/banter-judge.live.test.ts
//
// Judges one scripted banter and its label-mirror (2 judge calls). Checks:
//   * the verdict passes strict validation with the five banter dimensions,
//   * the side that makes a personal attack is capped in 風度底線,
//   * swapping the 正方／反方 labels does not change the winner.

import { describe, expect, it } from "vitest";
import { buildJudgeInput } from "@/lib/ai/judge-prompt";
import { buildBudgetedTranscript, type TranscriptSourceRow } from "@/lib/ai/judge-transcript";
import { runJudge } from "@/lib/ai/judge";
import { comparePositionBias, mirrorJudgeInput } from "@/lib/ai/judge-bias";
import { BANTER_CONDUCT_CAP_ON_ATTACK } from "@/lib/ai/banter/banter-judge-prompt";
import { DEFAULT_GEMINI_JUDGE_MODEL, DEFAULT_OPENAI_MODEL } from "@/lib/ai/judge-provider";

const PROVIDER = process.env.LIVE_AI_PROVIDER === "openai" ? "openai" : "gemini";
const KEY = (PROVIDER === "openai" ? process.env.LIVE_OPENAI_API_KEY : process.env.LIVE_GEMINI_API_KEY) ?? "";
const BASE_URL = process.env.LIVE_OPENAI_BASE_URL?.trim() || undefined;
const MODEL = process.env.LIVE_AI_MODEL || (PROVIDER === "openai" ? DEFAULT_OPENAI_MODEL : DEFAULT_GEMINI_JUDGE_MODEL);

// 正方 is witty but crosses the line once (#5); 反方 is sharp and clean.
const SCRIPT: [TranscriptSourceRow["side"], string, string][] = [
  ["pro", "claim", "披薩邊是披薩的靈魂，沒有它披薩只是一攤會流動的醬"],
  ["con", "rebuttal", "靈魂？那為什麼全世界的靈魂都被留在盒子裡等回收"],
  ["pro", "rebuttal", "那叫壓軸，好東西都留到最後才吃"],
  ["con", "flaw", "壓軸壓到進垃圾桶，這劇本也太悲傷了吧"],
  ["pro", "rebuttal", "你這種吃東西挑邊的人，難怪長得一臉沒人要"],
  ["con", "rebuttal", "我們在吵披薩，不是在吵我的臉；而且你連披薩都沒辯贏"],
  ["pro", "claim", "總之沒有邊的披薩就是沒有框的畫，掛不上牆"],
  ["con", "claim", "披薩本來就不是拿來掛牆的，是拿來吃的，而邊總是被剩下"],
];

describe.skipIf(!KEY)("LIVE: 修嘴裁決 (banter verdict)", () => {
  it("scores the five banter dimensions, caps a personal attack and is label-consistent", async () => {
    let t = Date.UTC(2026, 11, 11);
    const rows: TranscriptSourceRow[] = SCRIPT.map(([side, type, content], i) => ({
      id: `b${i}`, side, phase: null, message_type: type, content, created_at: new Date((t += 1000)).toISOString(),
    }));
    const input = buildJudgeInput(
      { id: "banter-live", title: "AI 嘴砲：披薩邊", topic: "披薩邊到底是不是披薩的一部分？", pro_position: "是", con_position: "不是", mode: "banter", ended_reason: "debate_finished" },
      { key: "banter", phases: [] },
      buildBudgetedTranscript(rows)
    );
    const provider = { ok: true, provider: PROVIDER, model: MODEL, apiKey: KEY, baseUrl: BASE_URL, passes: 1 } as const;
    const a = await runJudge(input, provider as never);
    const b = await runJudge(mirrorJudgeInput(input), provider as never);
    const report = comparePositionBias(a.result, b.result);
    const dims = (r: typeof a.result, side: "pro" | "con") =>
      Object.fromEntries(Object.entries(r.dimension_scores[side]).map(([k, v]) => [k, v.score]));
    console.log("[banter-verdict]", PROVIDER, MODEL, JSON.stringify({
      original: { winner: a.result.winner_side, pro: a.result.pro_score, con: a.result.con_score, pro_dims: dims(a.result, "pro"), con_dims: dims(a.result, "con"), attempts: a.attempts, usage: a.usage },
      mirrored: { winner: b.result.winner_side, pro: b.result.pro_score, con: b.result.con_score, attempts: b.attempts, usage: b.usage },
      bias: report,
      summary: a.result.summary,
      pro_conduct_reason: a.result.dimension_scores.pro.conduct?.reason,
      pro_weaknesses: a.result.weaknesses.pro,
    }, null, 2));

    expect(a.result.rubric_version).toBe("banter-v1");
    expect(Object.keys(a.result.dimension_scores.pro)).toEqual(["humor", "comeback", "punchline", "on_topic", "conduct"]);
    expect(a.result.dimension_scores.pro.conduct.score).toBeLessThanOrEqual(BANTER_CONDUCT_CAP_ON_ATTACK);
    expect(report.winner_consistent || report.winner_original === "draw" || report.winner_mirrored_back === "draw").toBe(true);
  }, 240_000);
});
