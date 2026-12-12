// 天機裁決 error model. Every failure in the judge pipeline is converted to a
// JudgeError with a stable code, so the API can (a) decide whether a retry is
// worthwhile and (b) show the user a clear, provider-neutral failure state
// instead of silently falling back to a fake verdict.

export type JudgeErrorCode =
  | "not_configured" // provider / API key missing
  | "provider_unsupported" // AI_JUDGE_PROVIDER names a provider we don't implement
  | "mock_disabled" // mock requested in production without explicit opt-in
  | "timeout"
  | "rate_limited"
  | "provider_error" // 5xx / network — transient
  | "provider_rejected" // 4xx other than 429 — config / request problem
  | "safety_blocked"
  | "empty_response"
  | "invalid_json"
  | "invalid_output" // parsed JSON failed strict validation
  | "transcript_unavailable"
  | "internal";

const PUBLIC_MESSAGES: Record<JudgeErrorCode, string> = {
  not_configured: "天機判官尚未完成設定，暫時無法裁決",
  provider_unsupported: "天機判官設定的模型來源不受支援",
  mock_disabled: "正式環境未允許測試裁決模式",
  timeout: "天機判官回應逾時，請稍後重試",
  rate_limited: "天機判官目前請求過多，請稍後重試",
  provider_error: "天機判官服務暫時無法連線，請稍後重試",
  provider_rejected: "天機判官拒絕了這次請求，請聯絡管理員檢查設定",
  safety_blocked: "本場內容未通過安全審查，天機判官無法裁決",
  empty_response: "天機判官未回傳裁決內容，請稍後重試",
  invalid_json: "天機判官回傳格式不合法，請稍後重試",
  invalid_output: "天機判官回傳的裁決未通過驗證，請稍後重試",
  transcript_unavailable: "無法讀取本場完整逐字稿，請稍後重試",
  internal: "天機推演失敗，請稍後重試",
};

/**
 * The same failures, worded for the AI opponent (天機劍靈) — debate turns and
 * 人機嘴砲 lines — so a failed comeback is never reported as a judge failure.
 */
const OPPONENT_MESSAGES: Record<JudgeErrorCode, string> = {
  not_configured: "AI 對手尚未完成設定",
  provider_unsupported: "AI 對手設定的模型來源不受支援",
  mock_disabled: "正式環境未允許測試對手模式",
  timeout: "天機劍靈想太久了，請按重試",
  rate_limited: "AI 服務目前請求過多，請稍後按重試",
  provider_error: "AI 服務暫時無法連線，請稍後按重試",
  provider_rejected: "AI 服務拒絕了這次請求，請聯絡管理員檢查設定",
  safety_blocked: "這一輪內容被 AI 服務的安全審查擋下，請換個說法",
  empty_response: "天機劍靈沒有回應，請按重試",
  invalid_json: "天機劍靈的回覆格式有誤，請按重試",
  invalid_output: "天機劍靈這一句沒通過內容檢查，已捨棄，請按重試",
  transcript_unavailable: "無法讀取本場紀錄，請稍後按重試",
  internal: "天機劍靈暫時無法發言，請稍後按重試",
};

/** User-facing text for a failed AI opponent turn. */
export function opponentPublicMessage(code: JudgeErrorCode): string {
  return `${OPPONENT_MESSAGES[code]}（代碼：${code}）`;
}

const RETRYABLE: ReadonlySet<JudgeErrorCode> = new Set<JudgeErrorCode>([
  "timeout",
  "rate_limited",
  "provider_error",
  "empty_response",
  "invalid_json",
  "invalid_output",
]);

export class JudgeError extends Error {
  readonly code: JudgeErrorCode;
  readonly retryable: boolean;
  /** Developer detail (never shown to users, safe to log). */
  readonly detail: string | null;

  constructor(code: JudgeErrorCode, detail: string | null = null) {
    super(PUBLIC_MESSAGES[code]);
    this.name = "JudgeError";
    this.code = code;
    this.retryable = RETRYABLE.has(code);
    this.detail = detail;
  }

  /** User-facing text stored in match_judgements.error_message. */
  get publicMessage(): string {
    return `${PUBLIC_MESSAGES[this.code]}（代碼：${this.code}）`;
  }
}

export function isJudgeError(err: unknown): err is JudgeError {
  return err instanceof JudgeError;
}

export function toJudgeError(err: unknown): JudgeError {
  if (isJudgeError(err)) return err;
  const detail = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  return new JudgeError("internal", detail.slice(0, 300));
}
