# BianBattle 系統架構

## 1. 技術組成

| 層 | 技術 |
|---|---|
| 前端 | Next.js 16 App Router、React 19、Tailwind CSS v4 |
| 伺服器 | Next.js Route Handlers（`src/app/api/**`）、Server Components |
| 資料庫／驗證／即時 | Supabase（PostgreSQL、Auth、Realtime、Storage） |
| 生成式 AI | Gemini（`@google/genai`）或 OpenAI（Chat Completions + Structured Outputs，直接 fetch），以 `AI_JUDGE_PROVIDER` 等變數切換；兩者共用同一套 prompt、schema 與嚴格驗證（`src/lib/ai/transport.ts`） |
| 測試 | Vitest（不連外，所有 AI 與資料庫皆以注入的假物件測試） |

## 2. 核心原則

1. **伺服器是唯一裁判**：階段、發言權、勝負、積分都由 API 或資料庫函式依「資料庫狀態＋伺服器時間」決定。前端只能「請求」，不能指定結果。
2. **條件式更新防併發**：每個狀態轉換都帶上預期的舊值（`phase_index`、`current_turn_side`、`ended_at IS NULL`、`settled_at IS NULL`），所以同時發出的多個請求中只有一個會成功。
3. **沒有靜默 Mock**：AI 只在明確設定 `mock` 時才使用測試模式，畫面與資料都會標示 MOCK。缺少設定時會直接顯示錯誤。
4. **service role 只在伺服器端使用**：`src/lib/supabase/admin.ts` 與所有 AI 呼叫模組都加上 `import "server-only"`，前端引用時 build 會直接失敗。

## 3. AI 三角色分工

| 角色 | 名稱 | 職責 | 主要模組 | 不做的事 |
|---|---|---|---|---|
| AI 對手 | 天機劍靈 | 依階段、持方、難度上場辯論 | `src/lib/ai/opponent/*` | 不決定勝負，不得捏造數據 |
| AI 裁判 | 天機判官 | 依完整逐字稿客觀評六項分數並判勝負 | `src/lib/ai/judge*.ts` | 不給個人化教學 |
| AI 教練 | 天機教練／天機推演 | 賽後依逐字稿回答玩家問題；賽前拆解辯題 | `src/lib/ai/coach/*` | 不改判，不在真人對戰中代答 |

### 天機劍靈（對手）
- `decideAiTurn` 依伺服器狀態決定說話、結束階段或待命。
- **難度**（`difficulty.ts`）會改變實際辯論行為，不只是語氣：論點數量、反駁深度、質詢策略（初學者 2 問、進階者 3 問、專家 4 問且為連環封閉式問題）、是否刻意留下漏洞（初學者）、是否先建立判準並做影響權衡（專家）、發言長度與 temperature。
- 每個回合先在 `match_ai_turns` 領取任務，同一回合只會呼叫一次 LLM；`(match_id, ai_turn_key)` 唯一索引保證只寫入一則訊息。模型回覆後會重新確認階段與期限，過期的回覆一律丟棄。
- 手動重試有上限：每回合最多 6 次 provider 呼叫（`MAX_TURN_PROVIDER_ATTEMPTS`）。
- 輸出經過嚴格驗證：長度、出招類型、與先前發言是否重複、是否提及模型身分，以及是否疑似捏造統計數字（`looksLikeFabricatedStatistic`）。

### 天機判官（裁判）
- 六項評分（`judge-schema.ts`，總分 100）：總分由伺服器加總，勝負必須與分數一致，引用必須逐字對應逐字稿。
- 原子領取、重試有上限、逾時處理、錯誤分類（`judge-errors.ts`）。
- 防止提示注入：玩家內容只放在 `<debate_record>` 的 JSON 字串裡，`<` 會被跳脫，發言中的指令會在「規則與風度」扣分。
- **位置偏差檢查**（`judge-bias.ts`）：把同一份逐字稿的正反方標籤互換後再裁決一次（鏡像測試），比較勝負與分差。單元測試驗證演算法本身；實際模型的偏差評測要用 `pnpm test:live` 手動執行，會消耗額度。

### 天機教練（教練）
- `POST /api/matches/[id]/coach`：只開放給本場玩家，且只在戰局結束後可用。
- 輸入包含逐字稿（自己標為「你」）、判詞摘要與最近 3 次問答；輸出包含回答、逐字引用、邏輯謬誤、改寫示範與修行方向。
- **以紀錄為依據**：引用必須逐字出現在對應的 seq 中，否則會被剔除。回答若沒有任何有效引用就視為失敗，重試一次後顯示錯誤，不會給出空泛的建議。
- `POST /api/practice/prep`（天機推演）：辯題分析、名詞定義、正反觀點、論證架構、反駁方向、質詢問題與練習題。不提供任何來源，只列出「需要自行查證的資料方向」。真人對戰進行中會拒絕使用（維護公平性）。

## 4. 一場 AI 練習的流程

```mermaid
sequenceDiagram
  participant U as 玩家
  participant API as Next.js API
  participant DB as Supabase
  participant G as Gemini
  U->>API: POST /api/matches（辯題・持方・難度・賽制）
  API->>DB: 檢查進行中場次／每日上限（created_by + has_ai）
  API->>DB: insert match + 2 seats → trigger 啟動第一階段
  loop 每個階段
    alt 輪到 AI
      U->>API: POST ai-turn（每 3 秒輪詢；失敗就停止，需手動重試）
      API->>DB: 領取 match_ai_turns
      API->>G: 天機劍靈 prompt（難度策略＋事實紀律）
      API->>DB: 重新確認狀態 → 寫入訊息 → 交棒或結束階段
    else 輪到玩家
      U->>API: POST messages（質詢階段先以條件式更新搶發言權，再寫入）
      U->>API: POST yield-phase
    end
    U->>API: POST advance-phase（倒數歸零時；由伺服器判斷是否真的到期）
  end
  U->>API: POST judge → 原子領取 → Gemini → 嚴格驗證 → 寫入裁決
  API->>DB: settle_match_result()（AI 練習只標記已結算，不計分）
  U->>API: POST coach（問題）→ 有依據的回答 → match_coach_messages
```

## 5. 結算與排位

- **唯一入口**：`settle_match_result(match_id)`（SQL，`SECURITY DEFINER`，只有 service_role 能執行），由 `src/lib/match-settlement.ts` 呼叫。
- 會鎖定 match 列；`settled_at` 不為空時直接回傳 `already_settled`，所以每場只會結算一次。
- 勝負由資料庫推導：優先用 `winner_side`；`debate_finished` 則用已完成的 AI 裁決，平手也算。
- 勝敗場數：所有真人對真人的勝負結果都會計入。**MMR**：只有 `is_rated` 的場次（快速匹配）會變動。自建房間與好友約戰為 `is_rated=false`；AI 練習永遠不計分。
- Elo K=32，下限 0；TS 版（`src/lib/rating.ts`，有單元測試）與 SQL 版用同一個公式。
- 三個觸發點：投降、逾時判負、天機裁決完成。投降與逾時同時發生時，`ended_at IS NULL` 的條件式更新只會讓其中一個成立。

## 6. 主要目錄

```
src/app/api/matches/            建房、加入、發言、階段、AI 回合、裁決、教練、投降、逾時
src/app/api/practice/prep/      天機推演
src/app/profile/growth/         修行紀錄（個人成長統計）
src/lib/ai/                     judge*、opponent/、coach/、gemini-client、openai-client、transport、retry、usage-limits
src/lib/debate-engine.ts        階段轉換（條件式更新）
src/lib/debate-formats.ts       賽制、發言權規則
src/lib/rating.ts               Elo 規則（與 SQL 一致）
src/lib/growth.ts               成長統計（純函式）
src/hooks/usePhaseClock.ts      伺服器期限倒數＋推進
src/hooks/useAiTurnPoller.ts    AI 回合輪詢（失敗即停止）
supabase/migrations/            手動套用的 migration
supabase/audit/rls_audit.sql    唯讀權限稽核
```
