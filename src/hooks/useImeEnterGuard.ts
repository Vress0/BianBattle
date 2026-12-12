"use client";

import { useCallback, useRef, type KeyboardEvent } from "react";

// Grace period after compositionend: Safari fires compositionend *before* the
// keydown of the Enter that confirmed the candidate.
const POST_COMPOSITION_GRACE_MS = 120;

/**
 * True when this Enter belongs to an IME (注音／拼音／日文…) confirming a
 * candidate, so it must not send / submit anything.
 */
export function isImeEnter(
  e: Pick<KeyboardEvent, "keyCode"> & { nativeEvent: { isComposing?: boolean } },
  compositionEndedAt: number,
  now: number = Date.now()
): boolean {
  return Boolean(e.nativeEvent.isComposing) || e.keyCode === 229 || now - compositionEndedAt < POST_COMPOSITION_GRACE_MS;
}

/** Spread the handlers onto the input; call isImeEnter(e) in onKeyDown. */
export function useImeEnterGuard() {
  const endedAt = useRef(0);
  const onCompositionEnd = useCallback(() => {
    endedAt.current = Date.now();
  }, []);
  const check = useCallback((e: KeyboardEvent) => isImeEnter(e, endedAt.current), []);
  return { compositionHandlers: { onCompositionEnd }, isImeEnter: check };
}
