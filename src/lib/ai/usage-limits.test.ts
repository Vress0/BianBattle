import { describe, expect, it } from "vitest";
import { evaluateUsage } from "@/lib/ai/usage-limits";

describe("evaluateUsage", () => {
  const limit = { perDay: 3, perMinute: 2 };
  it("allows requests up to and including the limits (counts include this request)", () => {
    expect(evaluateUsage(1, 1, limit).ok).toBe(true);
    expect(evaluateUsage(2, 3, limit).ok).toBe(true);
  });
  it("rejects bursts and daily overuse with distinct reasons", () => {
    expect(evaluateUsage(3, 3, limit)).toMatchObject({ ok: false, reason: "per_minute" });
    expect(evaluateUsage(1, 4, limit)).toMatchObject({ ok: false, reason: "per_day" });
  });
});
