-- ═══════════════════════════════════════════════════════════════════════════
-- BianBattle T5 — AI participants (Option 1: participant_type + NULL user_id)
-- NOT APPLIED AUTOMATICALLY. Review, then run in the Supabase SQL editor.
-- Safe to re-run. Existing rows all become participant_type/author_type =
-- 'human' (they all have a user_id, so every new CHECK holds).
--
-- Design (agreed): no fake auth users. An AI seat is a match_players row with
-- participant_type='ai' and user_id NULL; AI speeches are match_messages rows
-- with author_type='ai' and user_id NULL. Works for 1v1 today and for
-- multi-seat / mixed human+AI teams later (one row per seat).
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

-- ── 1. matches: quick flag for practice-vs-AI matches ──────────────────────
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS has_ai boolean NOT NULL DEFAULT false;

-- ── 2. match_players: AI seats ─────────────────────────────────────────────
ALTER TABLE public.match_players ADD COLUMN IF NOT EXISTS participant_type text NOT NULL DEFAULT 'human';
ALTER TABLE public.match_players ADD COLUMN IF NOT EXISTS ai_profile jsonb;  -- { name, provider, model }
ALTER TABLE public.match_players ALTER COLUMN user_id DROP NOT NULL;

ALTER TABLE public.match_players DROP CONSTRAINT IF EXISTS mp_participant_type_check;
ALTER TABLE public.match_players ADD CONSTRAINT mp_participant_type_check
  CHECK (
    (participant_type = 'human' AND user_id IS NOT NULL)
    OR (participant_type = 'ai' AND user_id IS NULL)
  );

-- ── 3. match_messages: AI speeches ─────────────────────────────────────────
ALTER TABLE public.match_messages ADD COLUMN IF NOT EXISTS author_type text NOT NULL DEFAULT 'human';
ALTER TABLE public.match_messages ADD COLUMN IF NOT EXISTS ai_turn_key text;
ALTER TABLE public.match_messages ADD COLUMN IF NOT EXISTS ai_meta     jsonb;  -- { provider, model, attempts, latency_ms }
ALTER TABLE public.match_messages ALTER COLUMN user_id DROP NOT NULL;

ALTER TABLE public.match_messages DROP CONSTRAINT IF EXISTS mm_author_type_check;
ALTER TABLE public.match_messages ADD CONSTRAINT mm_author_type_check
  CHECK (
    (author_type = 'human' AND user_id IS NOT NULL)
    OR (author_type = 'ai' AND user_id IS NULL AND ai_turn_key IS NOT NULL)
  );

-- DB-level idempotency: one message per AI turn, ever.
CREATE UNIQUE INDEX IF NOT EXISTS uq_mm_ai_turn
  ON public.match_messages (match_id, ai_turn_key)
  WHERE ai_turn_key IS NOT NULL;

-- ── 4. AI turn jobs (claim table — prevents duplicate LLM calls) ───────────
CREATE TABLE IF NOT EXISTS public.match_ai_turns (
  match_id    uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  turn_key    text NOT NULL,                 -- 'p<phase_index>:t<n>'
  status      text NOT NULL DEFAULT 'generating',
  attempts    integer NOT NULL DEFAULT 0,
  error_code  text,
  provider    text,
  model       text,
  message_id  uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, turn_key),
  CONSTRAINT mat_status_check CHECK (status IN ('generating', 'posted', 'failed', 'discarded'))
);

ALTER TABLE public.match_ai_turns ENABLE ROW LEVEL SECURITY;
-- No policies: service role only (the API reports status to clients).
GRANT ALL ON public.match_ai_turns TO service_role;

COMMIT;

-- Verification:
--   SELECT participant_type, count(*) FROM public.match_players GROUP BY 1;
--   SELECT author_type, count(*) FROM public.match_messages GROUP BY 1;
--
-- Rollback (manual; only valid while no AI rows exist):
--   DROP TABLE IF EXISTS public.match_ai_turns;
--   DROP INDEX IF EXISTS public.uq_mm_ai_turn;
--   ALTER TABLE public.match_messages DROP CONSTRAINT IF EXISTS mm_author_type_check,
--     DROP COLUMN IF EXISTS ai_meta, DROP COLUMN IF EXISTS ai_turn_key, DROP COLUMN IF EXISTS author_type;
--   ALTER TABLE public.match_messages ALTER COLUMN user_id SET NOT NULL;
--   ALTER TABLE public.match_players DROP CONSTRAINT IF EXISTS mp_participant_type_check,
--     DROP COLUMN IF EXISTS ai_profile, DROP COLUMN IF EXISTS participant_type;
--   ALTER TABLE public.match_players ALTER COLUMN user_id SET NOT NULL;
--   ALTER TABLE public.matches DROP COLUMN IF EXISTS has_ai;
