-- BianBattle Admin Hierarchy — safe to re-run
-- Formal hierarchy:
--   founder = 太祖
--   admin   = 諸侯
--
-- All writes to admin_members must go through server APIs using service_role.

-- ─── 1. Admin members ────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.admin_members (
  user_id    uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role       text NOT NULL,
  title      text NOT NULL DEFAULT '諸侯',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES auth.users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT admin_members_role_check
    CHECK (role IN ('founder', 'admin')),
  CONSTRAINT admin_members_title_check
    CHECK (title IN ('太祖', '始皇', '諸侯'))
);

CREATE INDEX IF NOT EXISTS idx_admin_members_role
  ON public.admin_members (role);
CREATE INDEX IF NOT EXISTS idx_admin_members_created_by
  ON public.admin_members (created_by);

CREATE OR REPLACE FUNCTION public.set_admin_members_defaults()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.role = 'founder' AND (NEW.title IS NULL OR NEW.title = '諸侯') THEN
    NEW.title := '太祖';
  ELSIF NEW.role = 'admin' AND (NEW.title IS NULL OR NEW.title IN ('太祖', '始皇')) THEN
    NEW.title := '諸侯';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_admin_members_defaults ON public.admin_members;
CREATE TRIGGER trg_admin_members_defaults
BEFORE INSERT OR UPDATE ON public.admin_members
FOR EACH ROW
EXECUTE FUNCTION public.set_admin_members_defaults();

ALTER TABLE public.admin_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_members_select_own" ON public.admin_members;
CREATE POLICY "admin_members_select_own"
  ON public.admin_members
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- No client INSERT / UPDATE / DELETE policies. Server API uses service_role.
GRANT SELECT ON public.admin_members TO authenticated;
GRANT ALL    ON public.admin_members TO service_role;

-- ─── 2. User moderation status ───────────────────────────────────────────────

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

DROP POLICY IF EXISTS "ums_select_own" ON public.user_moderation_status;
CREATE POLICY "ums_select_own"
  ON public.user_moderation_status
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "ums_select_admin" ON public.user_moderation_status;
CREATE POLICY "ums_select_admin"
  ON public.user_moderation_status
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.admin_members
      WHERE user_id = auth.uid()
    )
  );

GRANT SELECT ON public.user_moderation_status TO authenticated;
GRANT ALL    ON public.user_moderation_status TO service_role;

-- ─── 3. Admin audit logs ────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id              uuid        NOT NULL PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id        uuid        REFERENCES auth.users(id) ON DELETE SET NULL,
  action          text        NOT NULL,
  target_user_id  uuid        REFERENCES auth.users(id) ON DELETE SET NULL,
  target_match_id uuid        REFERENCES public.matches(id) ON DELETE SET NULL,
  details         jsonb,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_aal_actor
  ON public.admin_audit_logs (actor_id);
CREATE INDEX IF NOT EXISTS idx_aal_target
  ON public.admin_audit_logs (target_user_id);
CREATE INDEX IF NOT EXISTS idx_aal_created
  ON public.admin_audit_logs (created_at DESC);

ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "aal_select_admin" ON public.admin_audit_logs;
CREATE POLICY "aal_select_admin"
  ON public.admin_audit_logs
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.admin_members
      WHERE user_id = auth.uid()
    )
  );

GRANT SELECT ON public.admin_audit_logs TO authenticated;
GRANT ALL    ON public.admin_audit_logs TO service_role;

-- ─── 4. Block suspended / banned users from match messages ──────────────────

DROP POLICY IF EXISTS "mm_block_suspended" ON public.match_messages;
CREATE POLICY "mm_block_suspended"
  ON public.match_messages
  FOR INSERT TO authenticated
  AS RESTRICTIVE
  WITH CHECK (
    NOT EXISTS (
      SELECT 1
      FROM public.user_moderation_status
      WHERE user_id = auth.uid()
        AND status IN ('suspended', 'banned')
        AND (banned_until IS NULL OR banned_until > now())
    )
  );

-- ─── 5. Block suspended / banned users from joining matches ─────────────────

DROP POLICY IF EXISTS "mp_block_suspended" ON public.match_players;
CREATE POLICY "mp_block_suspended"
  ON public.match_players
  FOR INSERT TO authenticated
  AS RESTRICTIVE
  WITH CHECK (
    NOT EXISTS (
      SELECT 1
      FROM public.user_moderation_status
      WHERE user_id = auth.uid()
        AND status IN ('suspended', 'banned')
        AND (banned_until IS NULL OR banned_until > now())
    )
  );

-- ─── 6. Manually appoint the first founder / 太祖 ───────────────────────────
-- Replace the UUID below with your own user ID from Supabase Auth, then run:
--
-- INSERT INTO public.admin_members (user_id, role, title)
-- VALUES ('YOUR-UUID-HERE', 'founder', '太祖')
-- ON CONFLICT (user_id) DO UPDATE
-- SET role = 'founder',
--     title = '太祖',
--     updated_at = now();
