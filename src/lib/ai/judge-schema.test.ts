import { describe, expect, it } from "vitest";
import { validateJudgeResult } from "@/lib/ai/judge-schema";
import { validationContextOf } from "@/lib/ai/gemini-judge";
import { makeJudgeInput, rawJudgeOutput } from "@/lib/ai/test-fixtures";

const ctx = validationContextOf(makeJudgeInput());
const validate = (raw: unknown) => validateJudgeResult(raw, ctx);

function withField(path: (string | number)[], value: unknown) {
  const obj = structuredClone(rawJudgeOutput()) as Record<string, unknown>;
  let cur: Record<string | number, unknown> = obj;
  for (const key of path.slice(0, -1)) cur = cur[key] as Record<string | number, unknown>;
  const last = path[path.length - 1];
  if (value === undefined) delete cur[last];
  else cur[last] = value;
  return obj;
}

describe("validateJudgeResult v2 — structure", () => {
  it("accepts a well-formed result and computes totals on the server", () => {
    const r = validate({ ...rawJudgeOutput(), pro_score: 99, con_score: 1 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.result.pro_score).toBe(76); // model-supplied totals are ignored
    expect(r.result.con_score).toBe(60);
    expect(r.result.rubric_version).toBe("v2");
  });

  it.each([
    [["summary"], undefined],
    [["summary"], "   "],
    [["pro_feedback"], 42],
    [["key_reasoning"], undefined],
    [["improvements", "pro"], []],
    [["improvements"], undefined],
    [["weaknesses", "pro"], "not-an-array"],
    [["action_analysis", "pro", "comment"], ""],
    [["action_analysis", "con", "flaw"], -1],
    [["dimension_scores", "pro", "logic"], undefined],
    [["dimension_scores", "pro", "logic", "reason"], ""],
    [["key_clashes"], []],
    [["key_clashes", 0, "verdict"], "maybe"],
  ])("rejects missing/malformed %j (no placeholder filling)", (path, value) => {
    expect(validate(withField(path as (string | number)[], value)).ok).toBe(false);
  });

  it("enforces each dimension's own maximum (25/25/15/20/10/5)", () => {
    expect(validate(withField(["dimension_scores", "pro", "argument_evidence", "score"], 26)).ok).toBe(false);
    expect(validate(withField(["dimension_scores", "pro", "cross_examination", "score"], 16)).ok).toBe(false);
    expect(validate(withField(["dimension_scores", "con", "rules_conduct", "score"], 6)).ok).toBe(false);
    expect(validate(withField(["dimension_scores", "con", "logic", "score"], 12.5)).ok).toBe(false);
    expect(validate(withField(["dimension_scores", "con", "logic", "score"], "12")).ok).toBe(false);
  });

  it("rejects a winner inconsistent with the six-item totals", () => {
    expect(validate({ ...rawJudgeOutput(), winner_side: "con" }).ok).toBe(false);
    expect(validate({ ...rawJudgeOutput(), winner_side: "draw" }).ok).toBe(false); // gap 16
  });
});

describe("validateJudgeResult v2 — citations grounded in the transcript", () => {
  it("drops a fabricated quote but keeps the verdict when enough real citations remain", () => {
    const raw = rawJudgeOutput({
      citations: [
        { seq: 1, side: "pro", quote: "[pro_opening#0]", usage: "a" },
        { seq: 2, side: "con", quote: "[con_opening#0]", usage: "b" },
        { seq: 3, side: "pro", quote: "這句話根本沒人說過", usage: "c" },
      ],
    });
    const r = validate(raw);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.result.citations).toHaveLength(2);
    expect(r.audit.dropped_citations).toBe(1);
  });

  it("rejects citations attributed to the wrong side", () => {
    const raw = rawJudgeOutput({
      citations: [
        { seq: 1, side: "con", quote: "[pro_opening#0]", usage: "a" },
        { seq: 2, side: "con", quote: "[con_opening#0]", usage: "b" },
      ],
    });
    expect(validate(raw).ok).toBe(false); // no valid pro citation left
  });

  it("rejects when most citations cannot be found", () => {
    const raw = rawJudgeOutput({
      citations: [
        { seq: 1, side: "pro", quote: "[pro_opening#0]", usage: "a" },
        { seq: 2, side: "con", quote: "[con_opening#0]", usage: "b" },
        { seq: 3, side: "pro", quote: "捏造一", usage: "c" },
        { seq: 4, side: "con", quote: "捏造二", usage: "d" },
        { seq: 99, side: "con", quote: "捏造三", usage: "e" },
      ],
    });
    expect(validate(raw).ok).toBe(false);
  });

  it("is whitespace-insensitive when matching quotes", () => {
    const raw = rawJudgeOutput({
      citations: [
        { seq: 1, side: "pro", quote: "[pro_opening#0] 論 論", usage: "a" },
        { seq: 2, side: "con", quote: "[con_opening#0]", usage: "b" },
      ],
    });
    expect(validate(raw).ok).toBe(true);
  });

  it("filters clash evidence to seqs that exist", () => {
    const raw = rawJudgeOutput();
    (raw.key_clashes as { evidence_seqs: number[] }[])[0].evidence_seqs = [1, 2, 500];
    const r = validate(raw);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.result.key_clashes[0].evidence_seqs).toEqual([1, 2]);
    expect(r.audit.dropped_evidence_seqs).toBe(1);
  });

  it("rejects non-object input", () => {
    expect(validate(null).ok).toBe(false);
    expect(validate([]).ok).toBe(false);
    expect(validate("{}").ok).toBe(false);
  });
});
