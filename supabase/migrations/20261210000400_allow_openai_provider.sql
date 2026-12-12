-- Allow provider = 'openai' on match_judgements.
--
-- Only matters if supabase/drafts/20261110_judge_job_hardening.sql was applied
-- earlier: that draft added mj_provider_check without 'openai', which would
-- make every OpenAI verdict fail to save. If the constraint does not exist this
-- migration does nothing. Safe to run more than once.

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mj_provider_check') THEN
    ALTER TABLE public.match_judgements DROP CONSTRAINT mj_provider_check;
    ALTER TABLE public.match_judgements
      ADD CONSTRAINT mj_provider_check
      CHECK (provider IN ('gemini', 'openai', 'mock', 'system', 'unconfigured', 'unsupported'));
  END IF;
END $$;

COMMIT;

-- Rollback (manual; fails if 'openai' rows exist — delete or relabel them first):
--   ALTER TABLE public.match_judgements DROP CONSTRAINT IF EXISTS mj_provider_check;
--   ALTER TABLE public.match_judgements ADD CONSTRAINT mj_provider_check
--     CHECK (provider IN ('gemini', 'mock', 'system', 'unconfigured', 'unsupported'));
