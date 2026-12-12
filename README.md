# BianBattle 辯戰

結合生成式 AI、線上辯論與修仙世界觀的一對一辯論競技平台。

- **與 AI 對練**：天機劍靈（AI 辯手）依辯題、持方、三種難度與正式賽制上場；階段、發言權、時間全部由伺服器控制。
- **天機裁決**：天機判官依完整逐字稿做六項評分、判定勝負，附上關鍵爭點、逐字引用與改善建議。
- **天機教練**：賽後針對你自己的發言回答「我為什麼輸了」等問題，每個診斷都附逐字引用。
- **備戰推演**：賽前拆解辯題，不提供捏造的來源。
- **修行紀錄**：真實歷史資料的個人成長統計（AI 練習與真人對戰分開）。
- **真人對戰與排位**：快速匹配、好友約戰、Elo 排位（每場只原子化結算一次）、排行榜。
- 社交：好友、私訊、通知、在線狀態；管理後台與停權。

## 技術

Next.js 16（App Router）· React 19 · TypeScript · Supabase（PostgreSQL／Auth／Realtime）· Gemini（`@google/genai`）或 OpenAI（Chat Completions，可切換）· Tailwind CSS v4 · Vitest

## 本機啟動

```bash
pnpm install
cp .env.local.example .env.local   # 填入 Supabase 與 AI 金鑰（Gemini 或 OpenAI，不要 commit）
pnpm dev                            # http://localhost:3000
```

資料庫：依 `supabase/README.md` 的順序，在 Supabase SQL editor **手動**套用（先用測試專案）。

## 指令

| 指令 | 說明 |
|---|---|
| `pnpm dev` / `pnpm build` / `pnpm start` | 開發／建置／正式執行 |
| `pnpm lint` | ESLint |
| `pnpm test` | 單元測試（不連外、不花費額度） |
| `LIVE_GEMINI_API_KEY=… pnpm test:live` | 選擇性執行：用真實 Gemini 跑判官位置偏差評測（約 2 次裁決的額度） |
| `LIVE_AI_PROVIDER=openai LIVE_OPENAI_API_KEY=… pnpm test:live` | 同上，改用 OpenAI |
| `npx tsc --noEmit` | 型別檢查 |

## 文件

| 文件 | 內容 |
|---|---|
| `docs/ARCHITECTURE.md` | 架構、AI 三角色分工、結算與排位 |
| `docs/DATABASE.md` | 資料表、函式、唯一約束、重建限制 |
| `docs/SECURITY.md` | 權限矩陣、資料庫權限、併發、提示注入、成本控制 |
| `docs/ACCEPTANCE.md` | 設定步驟、自動化測試範圍、人工驗收清單 |
| `docs/DEMO.md` | 期末 Demo 流程 |
| `docs/DEVELOPMENT_STATUS.md` | 任務清單與完成狀態（含尚待驗證項目） |
| `supabase/README.md` | Migration 套用順序 |

## 已知限制

- AI 功能尚未用真實 Gemini／OpenAI 在套用完 migration 的資料庫上做端到端驗收（見 `docs/ACCEPTANCE.md`）。
- 基礎資料表的 DDL 不在 repo 中，需要從現有專案 dump（見 `docs/DATABASE.md`）。
- 封鎖／檢舉、3v3／5v5、語音朗讀尚未實作。
