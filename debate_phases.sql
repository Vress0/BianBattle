-- ═══════════════════════════════════════════════════════════════════════════
-- BianBattle: formal debate phases (turn-based rounds + per-phase timers)
-- Safe to re-run. Adds columns/constraints, upgrades the activation trigger,
-- and locks match_messages INSERT down to the server API (service role).
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1. matches: debate phase columns ────────────────────────────────────────
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS current_phase     text;
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS current_turn_side text;
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS phase_index       integer NOT NULL DEFAULT 0;
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS phase_started_at  timestamptz;
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS phase_deadline_at timestamptz;
-- These already exist in the current schema; kept for reproducibility.
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS started_at    timestamptz;
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS ended_at      timestamptz;
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS winner_side   text;
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS ended_reason  text;
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS is_rated      boolean NOT NULL DEFAULT true;

-- ── 2. Constraints (drop any existing CHECK on the same column, then add) ───
-- Dropping by column reference (not by guessed name) makes this idempotent
-- even if earlier constraints were created under different names.
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT DISTINCT con.conname
    FROM pg_constraint con
    JOIN pg_attribute att
      ON att.attrelid = con.conrelid AND att.attnum = ANY (con.conkey)
    WHERE con.conrelid = 'public.matches'::regclass
      AND con.contype = 'c'
      AND att.attname IN ('current_turn_side', 'winner_side', 'ended_reason')
  LOOP
    EXECUTE format('ALTER TABLE public.matches DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.matches ADD CONSTRAINT matches_current_turn_side_check
  CHECK (current_turn_side IS NULL OR current_turn_side IN ('pro', 'con'));

ALTER TABLE public.matches ADD CONSTRAINT matches_winner_side_check
  CHECK (winner_side IS NULL OR winner_side IN ('pro', 'con'));

ALTER TABLE public.matches ADD CONSTRAINT matches_ended_reason_check
  CHECK (
    ended_reason IS NULL
    OR ended_reason IN ('debate_finished', 'surrender', 'timeout', 'cancelled', 'grace_surrender', 'grace_leave')
  );

-- ── 3. match_messages: phase tag ────────────────────────────────────────────
ALTER TABLE public.match_messages ADD COLUMN IF NOT EXISTS phase text;

-- ── 4. Activation trigger: init first debate phase when match goes active ───
-- Replaces the existing auto_activate_match() body in place, so any trigger
-- already pointing at it picks up the new behaviour. FOR UPDATE serializes
-- concurrent joins; the status='waiting' guard makes re-fires no-ops, and a
-- page refresh can never re-initialize the timer (current_phase stays set).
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
BEGIN
  SELECT * INTO v_match FROM public.matches WHERE id = NEW.match_id FOR UPDATE;
  IF v_match.id IS NULL THEN
    RETURN NEW;
  END IF;

  -- If another activation trigger (older name) fired first and already set
  -- status=active without phases, backfill the first debate phase here.
  IF v_match.status = 'active'
     AND v_match.mode = 'debate'
     AND v_match.current_phase IS NULL
     AND v_match.ended_at IS NULL THEN
    UPDATE public.matches SET
      current_phase     = 'pro_opening',
      current_turn_side = 'pro',
      phase_index       = 0,
      phase_started_at  = now(),
      phase_deadline_at = now() + interval '60 seconds',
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
        current_phase     = COALESCE(current_phase, 'pro_opening'),
        current_turn_side = CASE WHEN current_phase IS NULL THEN 'pro' ELSE current_turn_side END,
        phase_index       = CASE WHEN current_phase IS NULL THEN 0 ELSE phase_index END,
        phase_started_at  = CASE WHEN current_phase IS NULL THEN now() ELSE phase_started_at END,
        phase_deadline_at = CASE WHEN current_phase IS NULL THEN now() + interval '60 seconds' ELSE phase_deadline_at END,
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

DROP TRIGGER IF EXISTS trg_auto_activate_match ON public.match_players;
CREATE TRIGGER trg_auto_activate_match
  AFTER INSERT ON public.match_players
  FOR EACH ROW EXECUTE FUNCTION public.auto_activate_match();

-- ── 5. Lock down match_messages INSERT to the server API ────────────────────
-- Turn enforcement lives in POST /api/matches/[id]/messages (service role,
-- bypasses RLS). Client-side inserts must be blocked, otherwise devtools could
-- post out of turn. Drops every INSERT policy on match_messages; SELECT
-- policies are untouched so reading messages keeps working.
DO $$
DECLARE p record;
BEGIN
  FOR p IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'match_messages' AND cmd = 'INSERT'
  LOOP
    EXECUTE format('DROP POLICY %I ON public.match_messages', p.policyname);
  END LOOP;
END $$;
