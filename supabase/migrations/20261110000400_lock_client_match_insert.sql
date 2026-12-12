-- ═══════════════════════════════════════════════════════════════════════════
-- BianBattle — lock match creation to the server API
-- NOT APPLIED AUTOMATICALLY. Run ONLY AFTER the new code (POST /api/matches)
-- is deployed — the old CreateMatchForm inserted into matches from the
-- browser and would stop working.
--
-- Why: phase_config, has_ai and is_rated must be server-validated. With a
-- client INSERT policy, devtools could create a match with 1-second phases or
-- a forged AI flag. Same pattern debate_phases.sql used for match_messages.
-- SELECT/UPDATE policies are untouched.
-- ═══════════════════════════════════════════════════════════════════════════

-- Inspect first:
--   SELECT policyname, cmd, roles FROM pg_policies
--   WHERE schemaname = 'public' AND tablename = 'matches';

DO $$
DECLARE p record;
BEGIN
  FOR p IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'matches' AND cmd = 'INSERT'
  LOOP
    EXECUTE format('DROP POLICY %I ON public.matches', p.policyname);
  END LOOP;
END $$;

-- Rollback: re-create your previous INSERT policy (record it from the
-- inspection query above before running this file).
