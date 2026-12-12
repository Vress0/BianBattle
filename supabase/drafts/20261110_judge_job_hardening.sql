-- ═══════════════════════════════════════════════════════════════════════════
-- DRAFT — NOT APPLIED. Review manually before running anywhere.
-- BianBattle: optional hardening for 天機裁決 job claiming (T2 follow-up)
--
-- T2 does NOT require this migration. Atomic claiming already works with the
-- existing schema (ai_judge.sql):
--   * UNIQUE (match_id, judge_type) → only one INSERT of a fresh row wins
--   * UPDATE … WHERE id = ? AND status = ? AND updated_at = ? → optimistic
--     lock; the DB-returned updated_at is the claim token
--
-- What this draft adds (all additive, nullable / defaulted, safe to re-run):
--   1. claim_token  — explicit claim id instead of reusing updated_at, which
--                     stays correct even if someone later adds a trigger that
--                     rewrites updated_at on every UPDATE.
--   2. attempt_count / judging_started_at — queryable audit + abuse metrics.
--   3. A partial index for finding stale 'judging' rows.
--   4. A CHECK on provider so stray values (e.g. a silent 'mock') are visible.
--
-- Before applying: confirm no existing rows violate the provider CHECK:
--   SELECT provider, count(*) FROM public.match_judgements GROUP BY provider;
-- Rows written before T2 may contain provider='mock' for *skipped* matches —
-- that value is allowed below, so the CHECK will not fail on them.
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

ALTER TABLE public.match_judgements ADD COLUMN IF NOT EXISTS claim_token        uuid;
ALTER TABLE public.match_judgements ADD COLUMN IF NOT EXISTS attempt_count      integer NOT NULL DEFAULT 0;
ALTER TABLE public.match_judgements ADD COLUMN IF NOT EXISTS judging_started_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_mj_judging_started
  ON public.match_judgements (judging_started_at)
  WHERE status = 'judging';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'mj_provider_check'
  ) THEN
    ALTER TABLE public.match_judgements
      ADD CONSTRAINT mj_provider_check
      CHECK (provider IN ('gemini', 'openai', 'mock', 'system', 'unconfigured', 'unsupported'));
  END IF;
END $$;

COMMIT;

-- Rollback (manual):
--   ALTER TABLE public.match_judgements DROP CONSTRAINT IF EXISTS mj_provider_check;
--   DROP INDEX IF EXISTS public.idx_mj_judging_started;
--   ALTER TABLE public.match_judgements
--     DROP COLUMN IF EXISTS judging_started_at,
--     DROP COLUMN IF EXISTS attempt_count,
--     DROP COLUMN IF EXISTS claim_token;
