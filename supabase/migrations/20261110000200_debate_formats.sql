-- ═══════════════════════════════════════════════════════════════════════════
-- BianBattle T4 — per-match debate formats (phase_config)
-- NOT APPLIED AUTOMATICALLY. Review, then run in the Supabase SQL editor.
-- Safe to re-run. Additive column + trigger body replacement.
--
-- phase_config (written only by POST /api/matches, server-validated):
--   { "version": 1, "format": "standard",
--     "phases": [ { "key": "prep", "durationSeconds": 60, "turnSide": null },
--                 { "key": "pro_opening", "durationSeconds": 180, "turnSide": "pro" }, … ] }
-- NULL phase_config = legacy classic six-phase flow (quick match, old rows),
-- i.e. exactly the previous behaviour.
--
-- The activation trigger is changed ONLY in how it initialises the first
-- phase: key / duration / opening turn now come from phase_config (with the
-- old hard-coded values as fallback). Everything else is identical to
-- debate_phases.sql.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS phase_config jsonb;

CREATE OR REPLACE FUNCTION public.auto_activate_match()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_match public.matches%ROWTYPE;
  pro_count integer;
  con_count integer;
  v_first jsonb;
  v_key   text;
  v_secs  integer;
  v_turn  text;
BEGIN
  SELECT * INTO v_match FROM public.matches WHERE id = NEW.match_id FOR UPDATE;
  IF v_match.id IS NULL THEN
    RETURN NEW;
  END IF;

  -- First phase from phase_config, falling back to the classic opening.
  v_first := v_match.phase_config -> 'phases' -> 0;
  v_key   := COALESCE(NULLIF(v_first ->> 'key', ''), 'pro_opening');
  v_secs  := CASE
               WHEN (v_first ->> 'durationSeconds') ~ '^[0-9]{1,4}$'
                 THEN LEAST(GREATEST((v_first ->> 'durationSeconds')::integer, 1), 3600)
               ELSE 60
             END;
  IF v_first IS NULL THEN
    v_turn := 'pro';
  ELSE
    v_turn := NULLIF(v_first ->> 'turnSide', '');
    IF v_turn IS NOT NULL AND v_turn NOT IN ('pro', 'con') THEN
      v_turn := NULL;
    END IF;
  END IF;

  -- If another activation trigger (older name) fired first and already set
  -- status=active without phases, backfill the first debate phase here.
  IF v_match.status = 'active'
     AND v_match.mode = 'debate'
     AND v_match.current_phase IS NULL
     AND v_match.ended_at IS NULL THEN
    UPDATE public.matches SET
      current_phase     = v_key,
      current_turn_side = v_turn,
      phase_index       = 0,
      phase_started_at  = now(),
      phase_deadline_at = now() + make_interval(secs => v_secs),
      updated_at        = now()
    WHERE id = NEW.match_id AND status = 'active' AND current_phase IS NULL;
    RETURN NEW;
  END IF;

  IF v_match.status <> 'waiting' THEN
    RETURN NEW;
  END IF;

  SELECT
    count(*) FILTER (WHERE side = 'pro'),
    count(*) FILTER (WHERE side = 'con')
  INTO pro_count, con_count
  FROM public.match_players
  WHERE match_id = NEW.match_id;

  IF pro_count > 0 AND con_count > 0 THEN
    IF v_match.mode = 'debate' THEN
      UPDATE public.matches SET
        status            = 'active',
        started_at        = COALESCE(started_at, now()),
        current_phase     = COALESCE(current_phase, v_key),
        current_turn_side = CASE WHEN current_phase IS NULL THEN v_turn ELSE current_turn_side END,
        phase_index       = CASE WHEN current_phase IS NULL THEN 0 ELSE phase_index END,
        phase_started_at  = CASE WHEN current_phase IS NULL THEN now() ELSE phase_started_at END,
        phase_deadline_at = CASE WHEN current_phase IS NULL THEN now() + make_interval(secs => v_secs) ELSE phase_deadline_at END,
        updated_at        = now()
      WHERE id = NEW.match_id AND status = 'waiting';
    ELSE
      -- banter: free-for-all, no debate phases
      UPDATE public.matches SET
        status     = 'active',
        started_at = COALESCE(started_at, now()),
        updated_at = now()
      WHERE id = NEW.match_id AND status = 'waiting';
    END IF;
  END IF;

  RETURN NEW;
END $$;

-- Trigger binding is unchanged (re-created idempotently for completeness).
DROP TRIGGER IF EXISTS trg_auto_activate_match ON public.match_players;
CREATE TRIGGER trg_auto_activate_match
  AFTER INSERT ON public.match_players
  FOR EACH ROW EXECUTE FUNCTION public.auto_activate_match();

-- Verification:
--   SELECT id, phase_config, current_phase, current_turn_side, phase_deadline_at - phase_started_at
--   FROM public.matches ORDER BY created_at DESC LIMIT 5;
