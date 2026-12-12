// Timeout + bounded retry helpers for LLM calls. Pure (sleep is injectable)
// so the behaviour is unit-testable without real timers or real providers.

import { JudgeError, toJudgeError } from "@/lib/ai/judge-errors";

export type Sleep = (ms: number) => Promise<void>;

export const realSleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs `fn` with an AbortSignal that fires after `timeoutMs`. Rejects with
 * JudgeError("timeout") if the deadline passes first, even if `fn` ignores
 * the signal.
 */
export async function withTimeout<T>(
  fn: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new JudgeError("timeout", `no response within ${timeoutMs}ms`));
    }, timeoutMs);
  });

  try {
    return await Promise.race([fn(controller.signal), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface RetryOptions {
  maxAttempts: number;
  /** Delay before attempt n+1 is baseDelayMs * n (rate limits double it). */
  baseDelayMs: number;
  sleep?: Sleep;
  onAttemptFailed?: (error: JudgeError, attempt: number) => void;
}

export interface RetryResult<T> {
  value: T;
  attempts: number;
}

/**
 * Retries only JudgeErrors marked retryable (timeouts, 5xx, 429, malformed
 * output). Config / auth / safety failures fail fast — retrying them would
 * only burn quota.
 */
export async function withRetry<T>(
  fn: (attempt: number) => Promise<T>,
  options: RetryOptions
): Promise<RetryResult<T>> {
  const sleep = options.sleep ?? realSleep;
  const maxAttempts = Math.max(1, Math.floor(options.maxAttempts));
  let lastError: JudgeError | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const value = await fn(attempt);
      return { value, attempts: attempt };
    } catch (err) {
      const judgeErr = toJudgeError(err);
      lastError = judgeErr;
      options.onAttemptFailed?.(judgeErr, attempt);
      if (!judgeErr.retryable || attempt === maxAttempts) {
        throw new AttemptsExhaustedError(judgeErr, attempt);
      }
      const factor = judgeErr.code === "rate_limited" ? 2 : 1;
      await sleep(options.baseDelayMs * attempt * factor);
    }
  }

  // Unreachable; keeps TypeScript satisfied.
  throw new AttemptsExhaustedError(lastError ?? new JudgeError("internal"), maxAttempts);
}

/** Wraps the final JudgeError with the number of attempts actually made. */
export class AttemptsExhaustedError extends Error {
  readonly judgeError: JudgeError;
  readonly attempts: number;

  constructor(cause: JudgeError, attempts: number) {
    super(cause.message);
    this.name = "AttemptsExhaustedError";
    this.judgeError = cause;
    this.attempts = attempts;
  }
}
