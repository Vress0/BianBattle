// User-facing messages for coach / prep failures (the shared JudgeError codes
// carry judge-specific wording).

import type { JudgeErrorCode } from "@/lib/ai/judge-errors";

const MESSAGES: Partial<Record<JudgeErrorCode, string>> = {
  not_configured: "天機教練尚未完成設定（未設定 AI 模型或金鑰）",
  provider_unsupported: "天機教練設定的模型來源不受支援",
  mock_disabled: "正式環境未允許測試模式",
  timeout: "天機教練回應逾時，請稍後重試",
  rate_limited: "AI 服務目前請求過多或額度不足，請稍後重試",
  provider_error: "AI 服務暫時無法連線，請稍後重試",
  provider_rejected: "AI 服務拒絕了這次請求，請聯絡管理員檢查設定",
  safety_blocked: "內容未通過安全審查，無法分析",
  empty_response: "AI 未回傳內容，請稍後重試",
  invalid_json: "AI 回傳格式不正確，請稍後重試",
  invalid_output: "AI 的回答未通過依據驗證（必須引用實際發言），請稍後重試",
  transcript_unavailable: "無法讀取本場逐字稿，請稍後重試",
};

export function coachErrorMessage(code: string): string {
  return MESSAGES[code as JudgeErrorCode] ?? "天機教練暫時無法回應，請稍後重試";
}
