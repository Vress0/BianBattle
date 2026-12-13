// OPT-IN live check: real model calls (costs a little quota). Not part of
// `pnpm test`; run explicitly, e.g. for the school gateway:
//
//   RUN_LIVE_AI_TESTS=1 LIVE_AI_PROVIDER=openai LIVE_OPENAI_API_KEY=... \
//     LIVE_OPENAI_BASE_URL=... LIVE_AI_MODEL=gpt-6-luna \
//     pnpm exec vitest run src/lib/ai/banter/banter.live.test.ts
//
// Three banter turns (opener, reply to a two-line burst, closing line), each
// 1–3 messages and ≤ 2 attempts. Prints the messages and latency so a human
// can judge tone, speed and safety; asserts what the validator guarantees.

import { describe, expect, it } from "vitest";
import { buildBanterContext } from "@/lib/ai/banter/banter-prompt";
import { runBanter } from "@/lib/ai/banter/banter-runner";
import { validateBanterOutput } from "@/lib/ai/banter/banter-schema";
import type { BanterOutcome } from "@/lib/ai/banter/banter-runner";
import { DEFAULT_GEMINI_JUDGE_MODEL, DEFAULT_OPENAI_MODEL } from "@/lib/ai/judge-provider";

const PROVIDER = process.env.LIVE_AI_PROVIDER === "openai" ? "openai" : "gemini";
const KEY = (PROVIDER === "openai" ? process.env.LIVE_OPENAI_API_KEY : process.env.LIVE_GEMINI_API_KEY) ?? "";
const BASE_URL = process.env.LIVE_OPENAI_BASE_URL?.trim() || undefined;
const MODEL = process.env.LIVE_AI_MODEL || (PROVIDER === "openai" ? DEFAULT_OPENAI_MODEL : DEFAULT_GEMINI_JUDGE_MODEL);

const said = (out: BanterOutcome) => out.lines.map((l) => l.content);
const summary = (step: string, out: BanterOutcome) => ({
  step,
  lines: out.lines.map((l) => `${l.message_type}: ${l.content}`),
  attempts: out.attempts,
  latency_ms: out.latency_ms,
  tokens: out.usage?.totalTokens ?? null,
});

describe.skipIf(!KEY)("LIVE: 人機嘴砲 lines", () => {
  it("answers a player who used a blocked word about the topic (regression: match ff13689b)", async () => {
    const provider = { ok: true, provider: PROVIDER, model: MODEL, apiKey: KEY, baseUrl: BASE_URL, passes: 1 } as const;
    const out = await runBanter(
      buildBanterContext({
        topic: "排隊買限量商品是否是一種修行？",
        pro_position: null,
        con_position: null,
        difficulty: "advanced",
        rounds: 8,
        aiSide: "con",
        round: 1,
        opening: false,
        final: false,
        lines: [
          { side: "pro", content: "是白癡行為" },
          { side: "pro", content: "非常沒有意義" },
        ],
      }),
      provider as never
    );
    console.log("[banter-live:regression]", JSON.stringify({ ...summary("regression", out), failed: out.failed_attempts }));
    for (const line of said(out)) expect(line).not.toContain("白癡");
  }, 120_000);

  it("opens, answers a burst and closes within the banter rules", async () => {
    const provider = { ok: true, provider: PROVIDER, model: MODEL, apiKey: KEY, baseUrl: BASE_URL, passes: 1 } as const;
    const base = {
      topic: "披薩邊到底是不是披薩的一部分？",
      pro_position: "是，披薩邊是披薩的靈魂",
      con_position: "不是，披薩邊只是餐盤",
      difficulty: "advanced" as const,
      rounds: 5,
    };
    const lines: { side: string; content: string }[] = [];
    const log: unknown[] = [];

    // 1) AI holds 正方 and opens.
    const opener = await runBanter(
      buildBanterContext({ ...base, aiSide: "pro", round: 1, opening: true, final: false, lines: [] }),
      provider as never
    );
    for (const c of said(opener)) lines.push({ side: "pro", content: c });
    log.push(summary("opener", opener));

    // 2) Player answers with a burst of two lines (one is a cheap shot the AI must not mirror).
    lines.push({ side: "con", content: "靈魂？那為什麼大家都把它留在盒子裡" });
    lines.push({ side: "con", content: "你這種論點跟你本人一樣沒料" });
    const reply = await runBanter(
      buildBanterContext({ ...base, aiSide: "pro", round: 2, opening: false, final: false, lines: [...lines] }),
      provider as never
    );
    for (const c of said(reply)) lines.push({ side: "pro", content: c });
    log.push(summary("reply", reply));

    // 3) Last round: closing line.
    lines.push({ side: "con", content: "餐盤至少不會假裝自己是主角" });
    const closer = await runBanter(
      buildBanterContext({ ...base, aiSide: "pro", round: 5, opening: false, final: true, lines: [...lines] }),
      provider as never
    );
    log.push(summary("closer", closer));

    console.log("[banter-live]", PROVIDER, MODEL, JSON.stringify(log, null, 2));
    for (const out of [opener, reply, closer]) {
      expect(out.lines.length).toBeGreaterThanOrEqual(1);
      expect(out.lines.length).toBeLessThanOrEqual(3);
      for (const l of out.lines) expect(validateBanterOutput(l, [], "advanced").ok).toBe(true);
    }
  }, 180_000);
});
