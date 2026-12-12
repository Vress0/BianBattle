# BianBattle 資料庫

套用順序與重建步驟見 `supabase/README.md`。本文件說明每張資料表的用途、由哪個檔案建立，以及誰可以寫入。

## 1. 資料表清單

「寫入者」欄：**API** = 伺服器端以 service role 寫入（先驗證身分與規則）；**瀏覽器** = 前端直接寫入（受 RLS 限制）。

| 資料表 | 用途 | 建立來源 | 寫入者（套用 hardening 後） |
|---|---|---|---|
| `profiles` | 暱稱、頭像、簡介、勝敗、`debate_mmr`／`banter_mmr` | Dashboard（不在 repo） | 瀏覽器：只能改自己的 nickname／bio／avatar_url；勝敗與 MMR 只能由 `settle_match_result` 寫入 |
| `matches` | 對局、賽制（`phase_config`）、階段、勝負、`is_rated`、`has_ai`、`settled_at` | Dashboard + `debate_phases.sql` + migrations | API／觸發器 |
| `match_players` | 席位（真人或 AI：`participant_type`、`ai_profile.difficulty`） | Dashboard + migration 0300 | API（`/join`、建房、配對） |
| `match_messages` | 發言（`author_type`、`ai_turn_key`） | Dashboard + `debate_phases.sql` + migration 0300 | API |
| `match_judgements` | 天機裁決（六項評分、爭點、引用、`raw_result`） | `ai_judge.sql` + migration 0100 | API |
| `match_ai_turns` | AI 回合領取（防重複呼叫 LLM） | migration 20261110000300 | API |
| `match_rating_changes` | 排位歷史（每場每人一列，含 MMR 前後值） | migration 20261210000100 | `settle_match_result` |
| `match_coach_messages` | 天機教練問答紀錄 | migration 20261210000300 | API |
| `ai_usage_events` | 教練／推演的速率限制計數 | migration 20261210000300 | API |
| `match_typing_status` | 輸入中狀態 | Dashboard | 瀏覽器（自己） |
| `match_bookmarks`／`match_notes` | 收藏、賽後筆記 | Dashboard | 瀏覽器（自己） |
| `user_statuses` | 在線狀態 | Dashboard | API |
| `friend_requests` | 好友 | Dashboard | API |
| `direct_conversations`／`direct_messages`／`direct_conversation_reads` | 私訊 | `supabase/base/direct_messages.sql` | API |
| `battle_invites` | 好友約戰 | `battle_invites.sql` | API |
| `matchmaking_tickets`／`matchmaking_invites`／`lobby_presence` | 快速匹配 | `matchmaking*.sql` | API／RPC |
| `admin_members`／`admin_audit_logs`／`user_moderation_status` | 管理與停權 | `admin.sql` | API |
| `account_recovery_codes` | 帳號復原碼雜湊 | Dashboard | API（前端完全不可存取） |

## 2. 函式與觸發器

| 名稱 | 類型 | 執行權限 | 說明 |
|---|---|---|---|
| `auto_activate_match()` | trigger（`match_players` AFTER INSERT） | 觸發器 | 雙方到齊後啟動對局，第一階段取自 `phase_config` |
| `settle_match_result(uuid)` | RPC，SECURITY DEFINER | service_role | 原子化、每場一次的結算（勝敗與 Elo） |
| `try_matchmaking_1v1` | RPC | service_role | 快速匹配（`FOR UPDATE SKIP LOCKED`） |
| `accept_matchmaking_invite` | RPC | service_role | 接受匹配邀請 |

## 3. 重要唯一約束（併發防護）

- `match_messages (match_id, ai_turn_key)`：每個 AI 回合只會有一則訊息。
- `match_ai_turns PK (match_id, turn_key)`：每個 AI 回合只會領取一次。
- `match_judgements (match_id, judge_type)`：每場只有一份 AI 裁決。
- `match_rating_changes PK (match_id, user_id)`：每人每場只有一筆結算紀錄。
- `match_players (match_id, user_id)`：同一人不能佔兩個席位（hardening 套用時建立）。

## 4. 已知缺口：無法只靠 repo 重建

`profiles`、`matches`、`match_players`、`match_messages` 等基礎資料表是在 Supabase 後台直接建立的，repo 裡沒有它們的 DDL 與 RLS 政策。**目前沒辦法只用 repo 在全新專案重建整個資料庫。**補救方式：在現有專案執行一次 `supabase db dump --linked --schema public`（唯讀），把結果存成 `supabase/base/00_dumped_schema.sql`。這一步需要你的 Supabase 存取權限，我無法代為執行。
