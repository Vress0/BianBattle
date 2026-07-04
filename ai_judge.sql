-- ═══════════════════════════════════════════════════════════════════════════
-- BianBattle: 天機裁決 (AI Judge MVP) — safe to re-run
-- 1) match_messages.message_type (論/駁/問/破 出招類型)
-- 2) match_judgements (post-match AI verdicts; writes via service_role only)
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1. match_messages.message_type ──────────────────────────────────────────
ALTER TABLE public.match_messages
  ADD COLUMN IF NOT EXISTS message_type text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'match_messages_message_type_check'
  ) THEN
    ALTER TABLE public.match_messages
    ADD CONSTRAINT match_messages_message_type_check
    CHECK (
      message_type IS NULL OR
      message_type IN ('claim', 'rebuttal', 'question', 'flaw')
    );
  END IF;
END $$;

-- ── 2. match_judgements ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.match_judgements (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id        uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  judge_type      text NOT NULL DEFAULT 'ai',
  provider        text NOT NULL DEFAULT 'mock',
  status          text NOT NULL DEFAULT 'pending',
  winner_side     text,
  pro_score       integer,
  con_score       integer,
  summary         text,
  pro_feedback    text,
  con_feedback    text,
  key_reasoning   text,
  best_arguments  jsonb,
  weaknesses      jsonb,
  action_analysis jsonb,
  raw_result      jsonb,
  error_message   text,
  model_name      text,
  judged_at       timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mj_status_check
    CHECK (status IN ('pending', 'judging', 'completed', 'failed', 'skipped')),
  CONSTRAINT mj_winner_check
    CHECK (winner_side IS NULL OR winner_side IN ('pro', 'con', 'draw')),
  CONSTRAINT mj_pro_score_check
    CHECK (pro_score IS NULL OR (pro_score >= 0 AND pro_score <= 100)),
  CONSTRAINT mj_con_score_check
    CHECK (con_score IS NULL OR (con_score >= 0 AND con_score <= 100)),
  CONSTRAINT mj_match_judge_unique UNIQUE (match_id, judge_type)
);

CREATE INDEX IF NOT EXISTS idx_mj_match ON public.match_judgements (match_id);
CREATE INDEX IF NOT EXISTS idx_mj_status ON public.match_judgements (status);

ALTER TABLE public.match_judgements ENABLE ROW LEVEL SECURITY;

-- Verdicts are public battle records for any logged-in viewer; writes are
-- server-only (service_role bypasses RLS).
DROP POLICY IF EXISTS "mj_select_authenticated" ON public.match_judgements;
CREATE POLICY "mj_select_authenticated"
  ON public.match_judgements
  FOR SELECT TO authenticated
  USING (true);

GRANT SELECT ON public.match_judgements TO authenticated;
GRANT ALL    ON public.match_judgements TO service_role;
