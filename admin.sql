-- BianBattle Admin System — run once in Supabase SQL Editor
-- Safe to re-run (all statements are idempotent)

-- ─── 1. admin_roles ────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.admin_roles (
  user_id    uuid NOT NULL PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,

  CONSTRAINT ar_role CHECK (role IN ('owner', 'admin', 'moderator'))
);

ALTER TABLE public.admin_roles ENABLE ROW LEVEL SECURITY;

-- Any authenticated user may read (needed so RLS policies on other tables can
-- call EXISTS checks against admin_roles without circular-dependency issues).
DROP POLICY IF EXISTS "ar_select_any_auth" ON public.admin_roles;
CREATE POLICY "ar_select_any_auth"
  ON public.admin_roles FOR SELECT TO authenticated
  USING (true);

GRANT SELECT ON public.admin_roles TO authenticated;
GRANT ALL    ON public.admin_roles TO service_role;

-- ─── 2. user_moderation_status ─────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.user_moderation_status (
  user_id      uuid NOT NULL PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  status       text NOT NULL DEFAULT 'active',
  reason       text,
  banned_until timestamptz,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  updated_by   uuid REFERENCES auth.users(id) ON DELETE SET NULL,

  CONSTRAINT ums_status CHECK (status IN ('active', 'suspended', 'banned'))
);

ALTER TABLE public.user_moderation_status ENABLE ROW LEVEL SECURITY;

-- Each user can see their own record (so they can see why they are banned)
DROP POLICY IF EXISTS "ums_select_own" ON public.user_moderation_status;
CREATE POLICY "ums_select_own"
  ON public.user_moderation_status FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- Admins can see all records
DROP POLICY IF EXISTS "ums_select_admin" ON public.user_moderation_status;
CREATE POLICY "ums_select_admin"
  ON public.user_moderation_status FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.admin_roles WHERE user_id = auth.uid())
  );

GRANT SELECT ON public.user_moderation_status TO authenticated;
GRANT ALL    ON public.user_moderation_status TO service_role;

-- ─── 3. admin_audit_logs ───────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id              uuid        NOT NULL PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id        uuid        REFERENCES auth.users(id) ON DELETE SET NULL,
  action          text        NOT NULL,
  target_user_id  uuid        REFERENCES auth.users(id)   ON DELETE SET NULL,
  target_match_id uuid        REFERENCES public.matches(id) ON DELETE SET NULL,
  details         jsonb,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_aal_actor   ON public.admin_audit_logs (actor_id);
CREATE INDEX IF NOT EXISTS idx_aal_target  ON public.admin_audit_logs (target_user_id);
CREATE INDEX IF NOT EXISTS idx_aal_created ON public.admin_audit_logs (created_at DESC);

ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

-- Admins and moderators can read audit logs
DROP POLICY IF EXISTS "aal_select_admin" ON public.admin_audit_logs;
CREATE POLICY "aal_select_admin"
  ON public.admin_audit_logs FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.admin_roles WHERE user_id = auth.uid())
  );

GRANT SELECT ON public.admin_audit_logs TO authenticated;
GRANT ALL    ON public.admin_audit_logs TO service_role;

-- ─── 4. Block suspended / banned users from inserting match messages ───────────
-- RESTRICTIVE policy: combined with AND on top of existing permissive policies.
-- Only fires when a row already exists in user_moderation_status with an active
-- suspension; rows without an entry are treated as "active" (NOT EXISTS is true).

DROP POLICY IF EXISTS "mm_block_suspended" ON public.match_messages;
CREATE POLICY "mm_block_suspended"
  ON public.match_messages FOR INSERT TO authenticated
  AS RESTRICTIVE
  WITH CHECK (
    NOT EXISTS (
      SELECT 1 FROM public.user_moderation_status
      WHERE user_id      = auth.uid()
        AND status       IN ('suspended', 'banned')
        AND (banned_until IS NULL OR banned_until > now())
    )
  );

-- ─── 5. Block suspended / banned users from joining matches ────────────────────

DROP POLICY IF EXISTS "mp_block_suspended" ON public.match_players;
CREATE POLICY "mp_block_suspended"
  ON public.match_players FOR INSERT TO authenticated
  AS RESTRICTIVE
  WITH CHECK (
    NOT EXISTS (
      SELECT 1 FROM public.user_moderation_status
      WHERE user_id      = auth.uid()
        AND status       IN ('suspended', 'banned')
        AND (banned_until IS NULL OR banned_until > now())
    )
  );

-- ─── 6. Make yourself an owner ─────────────────────────────────────────────────
-- Replace the UUID below with your own user ID from the Supabase Auth dashboard,
-- then uncomment and run this block.
--
-- INSERT INTO public.admin_roles (user_id, role)
-- VALUES ('YOUR-UUID-HERE', 'owner')
-- ON CONFLICT (user_id) DO UPDATE SET role = 'owner';
