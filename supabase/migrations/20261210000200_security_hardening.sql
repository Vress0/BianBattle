-- ═══════════════════════════════════════════════════════════════════════════
-- BianBattle — privilege hardening (defence in depth)
-- NOT APPLIED AUTOMATICALLY. Run ONLY AFTER the code that adds
-- POST /api/matches/[id]/join is deployed (the old MatchRoom inserted into
-- match_players from the browser). Run supabase/audit/rls_audit.sql first
-- and keep its output — it is your record of the previous state.
--
-- Approach: table/column PRIVILEGES, which apply no matter what RLS policies
-- exist in the dashboard (policies are not in this repo). A privilege that is
-- revoked cannot be re-opened by a permissive policy.
--
-- After this, browser (anon / authenticated) clients:
--   * cannot INSERT/UPDATE/DELETE matches, match_players, match_messages,
--     match_judgements, match_ai_turns, match_rating_changes, user_statuses,
--     moderation/admin tables, matchmaking tables, invites, friends, DMs
--     → all of those are written by API routes with the service role, after
--       server-side checks;
--   * can UPDATE only nickname / bio / avatar_url / updated_at on their OWN
--     profile (wins, losses, debate_mmr, banter_mmr are server-only);
--   * keep their existing direct writes that the UI still uses:
--     match_typing_status, match_bookmarks, match_notes (row ownership
--     enforced by your existing RLS policies — verify with the audit).
--   * cannot read or write account_recovery_codes at all.
-- Every table is skipped if it does not exist (fresh project, older schema).
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

DO $$
DECLARE
  t text;
  server_written text[] := ARRAY[
    'matches', 'match_players', 'match_messages', 'match_judgements',
    'match_ai_turns', 'match_rating_changes', 'ai_usage_events',
    'match_coach_messages', 'user_statuses', 'user_moderation_status',
    'admin_members', 'admin_audit_logs', 'matchmaking_tickets',
    'matchmaking_invites', 'lobby_presence', 'battle_invites',
    'friend_requests', 'direct_conversations', 'direct_messages',
    'direct_conversation_reads'
  ];
BEGIN
  FOREACH t IN ARRAY server_written LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.%I FROM anon, authenticated', t);
    END IF;
  END LOOP;

  -- Secrets: no client access whatsoever.
  IF to_regclass('public.account_recovery_codes') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.account_recovery_codes ENABLE ROW LEVEL SECURITY';
    EXECUTE 'REVOKE ALL ON public.account_recovery_codes FROM anon, authenticated';
    EXECUTE 'GRANT ALL ON public.account_recovery_codes TO service_role';
  END IF;
END $$;

-- ── profiles: own row, safe columns only ───────────────────────────────────
DO $$
BEGIN
  IF to_regclass('public.profiles') IS NULL THEN
    RAISE NOTICE 'profiles table not found — skipped';
    RETURN;
  END IF;

  REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.profiles FROM anon, authenticated;
  GRANT UPDATE (nickname, bio, avatar_url, updated_at) ON public.profiles TO authenticated;
  GRANT SELECT ON public.profiles TO anon, authenticated;
  GRANT ALL ON public.profiles TO service_role;

  ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

  -- Profiles are public (leaderboard, player cards). Keeps reads working even
  -- if RLS was previously disabled.
  DROP POLICY IF EXISTS "bb_profiles_select_public" ON public.profiles;
  CREATE POLICY "bb_profiles_select_public" ON public.profiles
    FOR SELECT TO anon, authenticated USING (true);

  DROP POLICY IF EXISTS "bb_profiles_update_own" ON public.profiles;
  CREATE POLICY "bb_profiles_update_own" ON public.profiles
    FOR UPDATE TO authenticated
    USING (id = auth.uid()) WITH CHECK (id = auth.uid());

  -- RESTRICTIVE: ANDed with every other UPDATE policy, so an older, looser
  -- dashboard policy can no longer let one user edit another's profile.
  DROP POLICY IF EXISTS "bb_profiles_update_own_only" ON public.profiles;
  CREATE POLICY "bb_profiles_update_own_only" ON public.profiles
    AS RESTRICTIVE FOR UPDATE TO authenticated
    USING (id = auth.uid()) WITH CHECK (id = auth.uid());
END $$;

-- ── Nickname uniqueness (nickname is the login username) ───────────────────
-- Only created when no case-insensitive duplicates exist; otherwise a NOTICE
-- lists what to clean up first.
DO $$
DECLARE dup_count integer;
BEGIN
  IF to_regclass('public.profiles') IS NULL THEN RETURN; END IF;
  SELECT count(*) INTO dup_count FROM (
    SELECT lower(nickname) FROM public.profiles
    WHERE nickname IS NOT NULL GROUP BY 1 HAVING count(*) > 1
  ) d;
  IF dup_count = 0 THEN
    CREATE UNIQUE INDEX IF NOT EXISTS uq_profiles_nickname_lower
      ON public.profiles (lower(nickname)) WHERE nickname IS NOT NULL;
  ELSE
    RAISE NOTICE '% duplicate nickname(s) (case-insensitive) — unique index NOT created. Inspect: SELECT lower(nickname), count(*) FROM public.profiles GROUP BY 1 HAVING count(*) > 1;', dup_count;
  END IF;
END $$;

-- ── One seat per user per match ────────────────────────────────────────────
-- (Deliberately NOT unique on (match_id, side): multi-seat / mixed human+AI
-- teams are planned. Side capacity is checked in POST /api/matches/[id]/join.)
DO $$
BEGIN
  IF to_regclass('public.match_players') IS NULL THEN RETURN; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.match_players WHERE user_id IS NOT NULL GROUP BY match_id, user_id HAVING count(*) > 1
  ) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS uq_match_players_user
      ON public.match_players (match_id, user_id) WHERE user_id IS NOT NULL;
  ELSE
    RAISE NOTICE 'match_players has duplicate (match_id, user_id) rows — uq_match_players_user NOT created';
  END IF;
END $$;

COMMIT;

-- Verification (expect false for every row):
--   SELECT t, has_table_privilege('authenticated', 'public.' || t, 'UPDATE') AS can_update
--   FROM unnest(ARRAY['matches','match_players','match_messages','match_judgements']) t;
--   SELECT has_column_privilege('authenticated', 'public.profiles', 'debate_mmr', 'UPDATE'); -- false
--   SELECT has_column_privilege('authenticated', 'public.profiles', 'bio', 'UPDATE');        -- true
--
-- Rollback (manual): re-grant what the audit output showed, e.g.
--   GRANT INSERT ON public.match_players TO authenticated;
--   GRANT UPDATE ON public.profiles TO authenticated;
--   DROP POLICY IF EXISTS "bb_profiles_update_own_only" ON public.profiles;
--   DROP INDEX IF EXISTS public.uq_profiles_nickname_lower;
