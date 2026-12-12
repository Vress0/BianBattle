-- ═══════════════════════════════════════════════════════════════════════════
-- BianBattle — READ-ONLY security audit. Changes nothing.
-- Run in the Supabase SQL editor (staging first) and save the output before
-- applying 20261210000200_security_hardening.sql.
-- ═══════════════════════════════════════════════════════════════════════════

-- 1. RLS enabled? (rls_enabled = false on a table the browser can reach is a hole)
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS rls_forced
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r'
ORDER BY 1;

-- 2. Every policy (look for UPDATE/INSERT policies on matches, match_players,
--    match_messages, profiles, and for USING (true) on writes).
SELECT tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies WHERE schemaname = 'public'
ORDER BY tablename, cmd, policyname;

-- 3. Table privileges for browser roles.
SELECT table_name, grantee, string_agg(privilege_type, ', ' ORDER BY privilege_type) AS privileges
FROM information_schema.role_table_grants
WHERE table_schema = 'public' AND grantee IN ('anon', 'authenticated')
GROUP BY 1, 2 ORDER BY 1, 2;

-- 4. Column-level UPDATE grants (profiles should list only nickname, bio,
--    avatar_url, updated_at after hardening).
SELECT table_name, column_name, grantee, privilege_type
FROM information_schema.column_privileges
WHERE table_schema = 'public' AND grantee IN ('anon', 'authenticated') AND privilege_type IN ('UPDATE', 'INSERT')
  AND table_name IN ('profiles', 'matches', 'match_players', 'match_messages')
ORDER BY 1, 2, 3;

-- 5. Functions browser roles may EXECUTE (SECURITY DEFINER ones matter most).
SELECT p.proname, p.prosecdef AS security_definer,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
ORDER BY security_definer DESC, 1;

-- 6. Quick answers to "can a normal user ...?"
SELECT
  has_table_privilege('authenticated', 'public.matches', 'UPDATE')        AS can_update_matches,
  has_table_privilege('authenticated', 'public.match_players', 'INSERT')  AS can_insert_players,
  has_table_privilege('authenticated', 'public.match_messages', 'INSERT') AS can_insert_messages,
  has_column_privilege('authenticated', 'public.profiles', 'wins', 'UPDATE')       AS can_update_wins,
  has_column_privilege('authenticated', 'public.profiles', 'debate_mmr', 'UPDATE') AS can_update_mmr;

-- 7. Storage bucket for avatars (should be public read, owner-only write).
SELECT id, name, public FROM storage.buckets;
SELECT policyname, cmd, roles, qual, with_check FROM pg_policies WHERE schemaname = 'storage' ORDER BY 1;
