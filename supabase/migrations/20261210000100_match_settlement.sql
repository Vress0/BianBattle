-- ═══════════════════════════════════════════════════════════════════════════
-- BianBattle — atomic, exactly-once match settlement (wins/losses + MMR)
-- NOT APPLIED AUTOMATICALLY. Review, then run in the Supabase SQL editor.
-- Safe to re-run (IF NOT EXISTS / CREATE OR REPLACE). Additive only.
--
-- Before this, wins/losses were read-modify-written from two API routes (a
-- concurrent surrender + timeout could double count) and MMR was never
-- written at all. After this, every settlement goes through ONE function:
--
--   public.settle_match_result(match_id) → jsonb
--
--   * locks the match row (FOR UPDATE) and refuses if matches.settled_at is
--     already set → the same match can never be settled twice;
--   * derives the outcome from the DATABASE (matches.winner_side, or a
--     completed AI verdict for debate_finished) — never from the caller;
--   * AI practice (has_ai) and cancelled matches are marked settled with no
--     stat changes;
--   * wins/losses: every decisive human-vs-human result;
--   * MMR (Elo K=32, floor 0; mirrors src/lib/rating.ts): only when
--     matches.is_rated (matchmaking queue matches);
--   * writes one match_rating_changes row per human player (ranked history).
--
-- EXECUTE is granted to service_role only. The app calls it from API routes
-- (src/lib/match-settlement.ts) and falls back to the old behaviour when
-- this function does not exist yet.
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS settled_at timestamptz;

-- Existing finished matches were already settled the old way: mark them so a
-- later call can never count them again.
UPDATE public.matches
   SET settled_at = COALESCE(ended_at, updated_at, now())
 WHERE settled_at IS NULL
   AND status IN ('finished', 'cancelled')
   AND COALESCE(ended_reason, '') <> 'debate_finished';

-- Old debate_finished matches are also marked settled: no retroactive
-- rating changes for verdicts given before this migration.
UPDATE public.matches
   SET settled_at = COALESCE(ended_at, updated_at, now())
 WHERE settled_at IS NULL
   AND status = 'finished'
   AND ended_reason = 'debate_finished';

CREATE TABLE IF NOT EXISTS public.match_rating_changes (
  match_id    uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  mode        text NOT NULL,                       -- 'debate' | 'banter'
  side        text NOT NULL CHECK (side IN ('pro', 'con')),
  result      text NOT NULL CHECK (result IN ('win', 'loss', 'draw')),
  rated       boolean NOT NULL,
  mmr_before  integer NOT NULL,
  mmr_after   integer NOT NULL,
  delta       integer NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_mrc_user ON public.match_rating_changes (user_id, created_at DESC);

ALTER TABLE public.match_rating_changes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "mrc_select_all" ON public.match_rating_changes;
-- Rating history is public like the leaderboard (no private data in it).
CREATE POLICY "mrc_select_all" ON public.match_rating_changes
  FOR SELECT TO anon, authenticated USING (true);
REVOKE INSERT, UPDATE, DELETE ON public.match_rating_changes FROM anon, authenticated;
GRANT SELECT ON public.match_rating_changes TO anon, authenticated;
GRANT ALL ON public.match_rating_changes TO service_role;

CREATE OR REPLACE FUNCTION public.settle_match_result(p_match_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_match     public.matches%ROWTYPE;
  v_outcome   text;            -- 'pro' | 'con' | 'draw'
  v_pro_uid   uuid;
  v_con_uid   uuid;
  v_pro_mmr   integer;
  v_con_mmr   integer;
  v_pro_new   integer;
  v_con_new   integer;
  v_pro_score numeric;
  v_rated     boolean;
  v_now       timestamptz := now();
BEGIN
  SELECT * INTO v_match FROM public.matches WHERE id = p_match_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;
  IF v_match.settled_at IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'already_settled');
  END IF;

  IF v_match.status = 'cancelled' OR COALESCE(v_match.has_ai, false) THEN
    UPDATE public.matches SET settled_at = v_now WHERE id = p_match_id;
    RETURN jsonb_build_object('status', 'settled_no_stats', 'reason',
      CASE WHEN v_match.status = 'cancelled' THEN 'cancelled' ELSE 'ai_practice' END);
  END IF;

  IF v_match.status <> 'finished' OR v_match.ended_at IS NULL THEN
    RETURN jsonb_build_object('status', 'not_finished');
  END IF;

  -- Outcome comes from the database only.
  IF v_match.winner_side IN ('pro', 'con') THEN
    v_outcome := v_match.winner_side;
  ELSIF v_match.ended_reason = 'debate_finished' THEN
    SELECT CASE WHEN j.winner_side IN ('pro', 'con', 'draw') THEN j.winner_side END
      INTO v_outcome
      FROM public.match_judgements j
     WHERE j.match_id = p_match_id AND j.judge_type = 'ai' AND j.status = 'completed'
     LIMIT 1;
    IF v_outcome IS NULL THEN
      RETURN jsonb_build_object('status', 'awaiting_verdict');
    END IF;
  ELSE
    UPDATE public.matches SET settled_at = v_now WHERE id = p_match_id;
    RETURN jsonb_build_object('status', 'settled_no_stats', 'reason', 'no_winner');
  END IF;

  SELECT user_id INTO v_pro_uid FROM public.match_players
   WHERE match_id = p_match_id AND side = 'pro' AND user_id IS NOT NULL LIMIT 1;
  SELECT user_id INTO v_con_uid FROM public.match_players
   WHERE match_id = p_match_id AND side = 'con' AND user_id IS NOT NULL LIMIT 1;
  IF v_pro_uid IS NULL OR v_con_uid IS NULL THEN
    UPDATE public.matches SET settled_at = v_now WHERE id = p_match_id;
    RETURN jsonb_build_object('status', 'settled_no_stats', 'reason', 'missing_player');
  END IF;

  -- Lock both profiles in a fixed order (no deadlocks between settlements).
  PERFORM 1 FROM public.profiles WHERE id IN (v_pro_uid, v_con_uid) ORDER BY id FOR UPDATE;

  IF v_match.mode = 'banter' THEN
    SELECT COALESCE(banter_mmr, 1000) INTO v_pro_mmr FROM public.profiles WHERE id = v_pro_uid;
    SELECT COALESCE(banter_mmr, 1000) INTO v_con_mmr FROM public.profiles WHERE id = v_con_uid;
  ELSE
    SELECT COALESCE(debate_mmr, 1000) INTO v_pro_mmr FROM public.profiles WHERE id = v_pro_uid;
    SELECT COALESCE(debate_mmr, 1000) INTO v_con_mmr FROM public.profiles WHERE id = v_con_uid;
  END IF;
  v_pro_mmr := COALESCE(v_pro_mmr, 1000);
  v_con_mmr := COALESCE(v_con_mmr, 1000);

  v_rated := COALESCE(v_match.is_rated, false);
  v_pro_score := CASE v_outcome WHEN 'pro' THEN 1 WHEN 'con' THEN 0 ELSE 0.5 END;

  IF v_rated THEN
    -- Elo K=32, round half up, floor 0 — identical to src/lib/rating.ts.
    v_pro_new := GREATEST(0, v_pro_mmr + floor(32 * (v_pro_score - 1 / (1 + power(10::numeric, (v_con_mmr - v_pro_mmr) / 400.0))) + 0.5)::integer);
    v_con_new := GREATEST(0, v_con_mmr + floor(32 * ((1 - v_pro_score) - 1 / (1 + power(10::numeric, (v_pro_mmr - v_con_mmr) / 400.0))) + 0.5)::integer);
  ELSE
    v_pro_new := v_pro_mmr;
    v_con_new := v_con_mmr;
  END IF;

  -- Atomic counter updates (no read-modify-write in application code).
  UPDATE public.profiles SET
    wins       = COALESCE(wins, 0)   + CASE WHEN v_outcome = 'pro' THEN 1 ELSE 0 END,
    losses     = COALESCE(losses, 0) + CASE WHEN v_outcome = 'con' THEN 1 ELSE 0 END,
    debate_mmr = CASE WHEN v_match.mode = 'banter' THEN debate_mmr ELSE v_pro_new END,
    banter_mmr = CASE WHEN v_match.mode = 'banter' THEN v_pro_new ELSE banter_mmr END
  WHERE id = v_pro_uid;
  UPDATE public.profiles SET
    wins       = COALESCE(wins, 0)   + CASE WHEN v_outcome = 'con' THEN 1 ELSE 0 END,
    losses     = COALESCE(losses, 0) + CASE WHEN v_outcome = 'pro' THEN 1 ELSE 0 END,
    debate_mmr = CASE WHEN v_match.mode = 'banter' THEN debate_mmr ELSE v_con_new END,
    banter_mmr = CASE WHEN v_match.mode = 'banter' THEN v_con_new ELSE banter_mmr END
  WHERE id = v_con_uid;

  INSERT INTO public.match_rating_changes (match_id, user_id, mode, side, result, rated, mmr_before, mmr_after, delta)
  VALUES
    (p_match_id, v_pro_uid, v_match.mode, 'pro',
     CASE v_outcome WHEN 'pro' THEN 'win' WHEN 'con' THEN 'loss' ELSE 'draw' END,
     v_rated, v_pro_mmr, v_pro_new, v_pro_new - v_pro_mmr),
    (p_match_id, v_con_uid, v_match.mode, 'con',
     CASE v_outcome WHEN 'con' THEN 'win' WHEN 'pro' THEN 'loss' ELSE 'draw' END,
     v_rated, v_con_mmr, v_con_new, v_con_new - v_con_mmr)
  ON CONFLICT (match_id, user_id) DO NOTHING;

  UPDATE public.matches SET settled_at = v_now WHERE id = p_match_id;

  RETURN jsonb_build_object(
    'status', 'settled',
    'outcome', v_outcome,
    'rated', v_rated,
    'pro', jsonb_build_object('user_id', v_pro_uid, 'before', v_pro_mmr, 'after', v_pro_new),
    'con', jsonb_build_object('user_id', v_con_uid, 'before', v_con_mmr, 'after', v_con_new)
  );
END $$;

REVOKE EXECUTE ON FUNCTION public.settle_match_result(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.settle_match_result(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.settle_match_result(uuid) FROM authenticated;
GRANT  EXECUTE ON FUNCTION public.settle_match_result(uuid) TO service_role;

COMMIT;

-- Verification:
--   SELECT count(*) FILTER (WHERE settled_at IS NULL) AS unsettled_finished
--   FROM public.matches WHERE status = 'finished';      -- expect 0 right after applying
--   -- As an authenticated user (SQL editor "Run as"), this must fail:
--   --   SELECT public.settle_match_result('<match id>');
--
-- Rollback (manual):
--   DROP FUNCTION IF EXISTS public.settle_match_result(uuid);
--   DROP TABLE IF EXISTS public.match_rating_changes;
--   ALTER TABLE public.matches DROP COLUMN IF EXISTS settled_at;
--   (Profiles keep the wins/losses/MMR already written.)
