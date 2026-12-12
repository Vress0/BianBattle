# Supabase schema & migrations (manual)

Nothing here is applied automatically. Run files yourself in the Supabase SQL
editor — **on a staging / test project first**. Every file in `migrations/` is
additive and safe to re-run, and ends with verification queries and a rollback
section.

See `docs/DATABASE.md` for the table inventory and how to rebuild a fresh
project.

## A. Existing project (production) — apply in this order

| # | File | When | What it does |
|---|------|------|--------------|
| 1 | `migrations/20261110000100_judge_rubric_v2.sql` | before or after deploy | Rubric-v2 columns on `match_judgements`. |
| 2 | `migrations/20261110000200_debate_formats.sql` | before deploy | `matches.phase_config`; activation trigger reads the first phase from it. |
| 3 | `migrations/20261110000300_ai_participants.sql` | before deploy | AI seats / AI messages, `matches.has_ai`, `match_ai_turns`. |
| 4 | `migrations/20261110000400_lock_client_match_insert.sql` | **after** deploy | Drops browser INSERT policies on `matches`. |
| 5 | `migrations/20261210000100_match_settlement.sql` | before or after deploy | `settle_match_result()` — atomic, exactly-once wins/losses + Elo MMR; `match_rating_changes`; `matches.settled_at`. Marks all already-finished matches as settled (no retroactive changes). |
| 6 | `migrations/20261210000300_ai_coach_usage.sql` | before or after deploy | `ai_usage_events` (rate limits) + `match_coach_messages` (天機教練 history). |
| 7 | `migrations/20261210000200_security_hardening.sql` | **after** deploy (needs `POST /api/matches/[id]/join`) | Revokes browser writes on server-owned tables, column-level `profiles` UPDATE (nickname/bio/avatar only), restrictive own-row policy, recovery codes locked, nickname uniqueness (only if no duplicates). **Run `audit/rls_audit.sql` first and keep its output.** |
| 8 | `migrations/20261210000400_allow_openai_provider.sql` | before switching to `AI_JUDGE_PROVIDER=openai` | Adds `'openai'` to `mj_provider_check` — **only does anything if the draft below was applied**; otherwise a no-op. |
| 9 | `migrations/20261212000100_message_replies.sql` | before or after deploy (independent of #7) | `match_messages.reply_to_id` for 回覆 in banter. Without it, messages post without the reply link. |
| – | `drafts/20261110_judge_job_hardening.sql` | optional | Claim token for judge jobs (only if a trigger rewrites `match_judgements.updated_at`, see ACCEPTANCE R1). |

#7 is numbered 0200 but must run last: it is the only one that can break an
old client still running in someone's browser.

## B. Fresh test project — full rebuild order

1. **Base tables not in this repo** (profiles, matches, match_players,
   match_messages, user_statuses, friend_requests, match_typing_status,
   match_bookmarks, match_notes, account_recovery_codes, `avatars` storage
   bucket). They were created in the dashboard. Export them once from the
   existing project (read-only):
   ```bash
   supabase db dump --linked --schema public -f supabase/base/00_dumped_schema.sql
   ```
   and apply that file to the fresh project. Until that dump exists, a fresh
   project **cannot** be rebuilt from this repo alone (see docs/DATABASE.md).
2. `base/direct_messages.sql` (DM tables — skip if the dump already has them)
3. Root files: `debate_phases.sql` → `ai_judge.sql` → `admin.sql` →
   `matchmaking.sql` → `matchmaking_invites.sql` → `battle_invites.sql`
4. `migrations/` in table A order (#1 → #7).
5. `ALTER PUBLICATION supabase_realtime ADD TABLE public.user_statuses, public.direct_messages, public.direct_conversations;` (plus any match tables your dashboard publishes).
6. Run `audit/rls_audit.sql` and compare with production.

## What works if a migration is missing

The code degrades instead of crashing:

- **Without #1:** verdicts still written; v2 details live in `raw_result.output`.
- **Without #2:** human rooms use the classic six-phase flow.
- **Without #3:** AI practice cannot start (`POST /api/matches` says so).
- **Without #5:** surrender / timeout keep the old wins/losses update
  (compare-and-swap increments, no MMR); verdicts do not change stats.
- **Without #6:** 天機教練 and 備戰推演 refuse requests with a clear
  message (they never run unmetered).
- **Without #7:** browser clients keep whatever privileges your dashboard
  policies grant — run the audit to see what that is.

## Before running #3 (recommended checks)

```sql
-- Should return 0 rows (the new CHECKs assume every existing row has a user):
SELECT count(*) FROM public.match_players  WHERE user_id IS NULL;
SELECT count(*) FROM public.match_messages WHERE user_id IS NULL;
-- If an updated_at trigger exists on match_judgements, also apply the draft
-- (claim_token) — see docs/ACCEPTANCE.md, risk R1:
SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.match_judgements'::regclass AND NOT tgisinternal;
```
