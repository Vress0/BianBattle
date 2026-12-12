-- ═══════════════════════════════════════════════════════════════════════════
-- BianBattle P1 — AI coach history + per-user AI usage metering
-- NOT APPLIED AUTOMATICALLY. Review, then run in the Supabase SQL editor.
-- Safe to re-run. Additive only. Can be applied before or after deploy:
-- without it, the coach and the prep tool refuse requests with a clear
-- message (they never run unmetered).
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

-- ── Usage metering (rate limits for coach / prep) ─────────────────────────
CREATE TABLE IF NOT EXISTS public.ai_usage_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('coach', 'prep')),
  meta        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_aue_user_kind_time ON public.ai_usage_events (user_id, kind, created_at DESC);

ALTER TABLE public.ai_usage_events ENABLE ROW LEVEL SECURITY;
-- No policies: service role only.
REVOKE ALL ON public.ai_usage_events FROM anon, authenticated;
GRANT ALL ON public.ai_usage_events TO service_role;

-- ── Coach Q&A history (one row per question) ──────────────────────────────
CREATE TABLE IF NOT EXISTS public.match_coach_messages (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id    uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  question    text NOT NULL CHECK (char_length(question) BETWEEN 1 AND 300),
  response    jsonb NOT NULL,          -- validated coach output (see src/lib/ai/coach/coach.ts)
  provider    text NOT NULL,           -- 'gemini' | 'openai' | 'mock'
  model       text,
  meta        jsonb NOT NULL DEFAULT '{}'::jsonb,  -- attempts, latency, usage, prompt version
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_mcm_match_user ON public.match_coach_messages (match_id, user_id, created_at);

ALTER TABLE public.match_coach_messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "mcm_select_own" ON public.match_coach_messages;
CREATE POLICY "mcm_select_own" ON public.match_coach_messages
  FOR SELECT TO authenticated USING (user_id = auth.uid());
REVOKE INSERT, UPDATE, DELETE ON public.match_coach_messages FROM anon, authenticated;
GRANT SELECT ON public.match_coach_messages TO authenticated;
GRANT ALL ON public.match_coach_messages TO service_role;

COMMIT;

-- Rollback (manual):
--   DROP TABLE IF EXISTS public.match_coach_messages;
--   DROP TABLE IF EXISTS public.ai_usage_events;
