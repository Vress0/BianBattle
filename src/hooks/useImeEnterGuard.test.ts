import { describe, expect, it } from "vitest";
import { isImeEnter } from "@/hooks/useImeEnterGuard";

const ev = (isComposing: boolean, keyCode = 13) => ({ keyCode, nativeEvent: { isComposing } });

describe("isImeEnter — Enter confirming a 注音／拼音 candidate never sends", () => {
  it("Chrome / Firefox: isComposing during candidate selection", () => {
    expect(isImeEnter(ev(true), 0, 10_000)).toBe(true);
  });
  it("keyCode 229 (IME processing key)", () => {
    expect(isImeEnter(ev(false, 229), 0, 10_000)).toBe(true);
  });
  it("Safari: compositionend fired just before the keydown", () => {
    expect(isImeEnter(ev(false), 9_950, 10_000)).toBe(true);
  });
  it("a plain Enter after typing is a real send", () => {
    expect(isImeEnter(ev(false), 9_000, 10_000)).toBe(false);
    expect(isImeEnter(ev(false), 0, 10_000)).toBe(false);
  });
});
