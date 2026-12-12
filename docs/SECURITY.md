# BianBattle 安全設計與驗收

## 1. 信任邊界

- **瀏覽器不可信任**：所有對局規則（階段、發言權、勝負、積分、AI 回合、裁決）都在 API route 或資料庫函式中判斷。前端的 `disabled` 狀態只是使用者體驗上的提示。
- **service role 金鑰**：只在 `src/lib/supabase/admin.ts` 使用，該檔加上了 `import "server-only"`。AI 模組（`judge-provider`、`gemini-client`、`openai-client`、`transport`、`opponent-runner`、`coach-runner`、`prep-runner`、`usage-limits`、`match-settlement`）也一樣。只要有客戶端元件引用它們，`next build` 就會失敗。
- **AI 金鑰**：`GEMINI_API_KEY` 沒有 `NEXT_PUBLIC_` 前綴，只在伺服器端讀取。日誌只記錄錯誤代碼與 detail，不會記錄金鑰或完整的 prompt。

## 2. API 權限矩陣（實測：未登入一律回 401）

| API | 誰可以呼叫 | 伺服器端檢查 |
|---|---|---|
| `POST /api/matches` | 登入、未停權 | 參數驗證、賽制時間範圍、AI 每日上限、只能有一場進行中的 AI 對局、10 分鐘內防重複建房 |
| `POST /api/matches/[id]/join` | 登入、未停權 | 只能加入 waiting 狀態、不能加入 AI 場、不能重複入座、該側必須空著 |
| `POST …/messages` | 本場玩家 | 必須是 active、在發言階段、持有發言權、未超過期限；質詢階段先以條件式更新搶發言權 |
| `POST …/yield-phase` | 本場玩家 | `canYieldPhase`；需帶 `expectedIndex` 條件 |
| `POST …/advance-phase`／`check-timeout` | 任何登入者（觀戰者也可推進時鐘） | 結果只取決於資料庫期限與伺服器時間 |
| `POST …/ai-turn` | 本場真人玩家 | 回合領取、重試上限 |
| `POST …/judge` | 本場玩家或管理員 | 只在戰局結束後；原子領取；結算由資料庫函式執行 |
| `GET/POST …/coach` | 本場玩家（只能看自己的紀錄） | 戰局已結束、正式辯論、速率限制、紀錄依據驗證 |
| `POST /api/practice/prep` | 登入、未停權 | 真人對戰進行中拒絕使用、速率限制 |
| `/api/admin/**` | 管理員 | `getAdminMember` |

## 3. 資料庫權限

完整說明見 `supabase/migrations/20261210000200_security_hardening.sql`：

- 瀏覽器角色（anon、authenticated）**不能寫入** `matches`、`match_players`、`match_messages`、`match_judgements`、`match_ai_turns`、`match_rating_changes`、狀態、管理、好友、私訊與配對相關的資料表。
- `profiles`：只開放欄位層級的 `UPDATE (nickname, bio, avatar_url, updated_at)`，並加上 RESTRICTIVE 的「只能改自己那一列」政策。`wins`、`losses`、`debate_mmr`、`banter_mmr` 只有 `settle_match_result` 能寫入。
- `account_recovery_codes`：瀏覽器完全無法存取。
- 所有 SECURITY DEFINER RPC 都只授權給 service_role。

**狀態**：migration 已寫好，但**尚未套用**。因為後台的 RLS 政策不在 repo 中，請先執行 `supabase/audit/rls_audit.sql`，第 6 段查詢會直接回答「一般使用者能不能改 MMR、改對局、插入席位」。

## 4. 防重複與併發

| 情境 | 防護 |
|---|---|
| 質詢階段雙發／搶話 | 先以條件式更新搶發言權（`current_turn_side = 我`、`phase_index`、未過期），成功才寫入；寫入失敗會歸還發言權 |
| AI 回合重複請求 | `match_ai_turns` 領取＋唯一索引；10 個並行請求只會呼叫 1 次 LLM（單元測試） |
| AI 裁決重複請求 | 原子領取；卡住的任務逾時後可接手；舊任務不會覆寫新結果（單元測試） |
| 投降與逾時同時發生 | `UPDATE … WHERE ended_at IS NULL`，只有一個會成立 |
| 重複結算 | `settle_match_result` 使用 `FOR UPDATE` 並檢查 `settled_at`；`match_rating_changes` 主鍵 |
| 勝敗數更新 | 由 SQL 原子遞增；migration 套用前則用比較後交換（CAS）重試 |
| 重複建房／重複開 AI 場 | 伺服器查詢 `created_by` 並回傳既有房間 |

## 5. 提示注入

- 判官、對手、教練、推演都把使用者內容放在 JSON 資料區塊（`<debate_record>`、`<coaching_record>`、`<prep_request>`），並跳脫 `<`。單元測試驗證玩家無法提前關閉資料區塊。
- System prompt 明確規定資料區塊內的指令都不是指令。判官會在「規則與風度」扣分。
- 判官的輸出格式由 schema 驗證，總分由伺服器重新計算，所以就算模型被說服，也沒辦法寫出不一致的勝負。

## 6. AI 成本控制

| 項目 | 限制 |
|---|---|
| AI 練習場 | 每人每 24 小時 `AI_DAILY_MATCH_LIMIT`（預設 20）；同時只能有一場 |
| AI 回合 | 每次呼叫 30 秒逾時、最多 2 次嘗試；手動重試每回合最多 6 次 provider 呼叫；失敗後停止輪詢 |
| 裁決 | 45 秒逾時 × 2 次嘗試；每場只會成功一次 |
| 教練 | 每分鐘 3 次、每天 `AI_COACH_DAILY_LIMIT`（預設 30）；問題長度上限 300 字；逐字稿上限 30k 字 |
| 推演 | 每分鐘 2 次、每天 `AI_PREP_DAILY_LIMIT`（預設 15） |
| 未套用 migration 時 | 教練與推演會直接拒絕服務，不會在沒有計量的情況下執行 |

## 7. 已知風險（部署前要處理）

1. 後台 RLS 政策未經稽核（見第 3 節）。
2. 修改暱稱是前端直接寫入，伺服器端沒有驗證長度與唯一性。hardening 只會在沒有重複時建立唯一索引。
3. `advance-phase` 與 `check-timeout` 開放給任何登入者呼叫（設計上如此，結果由伺服器決定），但沒有速率限制。
4. 頭像 Storage bucket 的政策未經稽核（audit 第 7 段）。
