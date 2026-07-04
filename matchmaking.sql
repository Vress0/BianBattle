-- ═══════════════════════════════════════════════════════════════════════════
-- BianBattle: quick-match matchmaking (1v1 debate / banter)
-- Safe to re-run. Creates the ticket queue, RLS, and the race-safe pairing
-- RPC. All writes go through the server API (service role); clients may only
-- SELECT their own tickets.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1. Ticket queue ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.matchmaking_tickets (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  mode             text NOT NULL,
  format           text NOT NULL DEFAULT '1v1',
  status           text NOT NULL DEFAULT 'queued',
  mmr              integer NOT NULL DEFAULT 1000,
  matched_match_id uuid REFERENCES public.matches(id) ON DELETE SET NULL,
  queued_at        timestamptz NOT NULL DEFAULT now(),
  matched_at       timestamptz,
  cancelled_at     timestamptz,
  expires_at       timestamptz NOT NULL DEFAULT now() + interval '5 minutes',
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mmt_mode_check   CHECK (mode IN ('debate', 'banter')),
  CONSTRAINT mmt_format_check CHECK (format IN ('1v1')),
  CONSTRAINT mmt_status_check CHECK (status IN ('queued', 'matched', 'cancelled', 'expired'))
);

CREATE INDEX IF NOT EXISTS idx_mmt_queue
  ON public.matchmaking_tickets (status, mode, format, queued_at);
CREATE INDEX IF NOT EXISTS idx_mmt_user_status
  ON public.matchmaking_tickets (user_id, status);
CREATE INDEX IF NOT EXISTS idx_mmt_matched_match
  ON public.matchmaking_tickets (matched_match_id);
-- One live queue entry per user, DB-enforced
CREATE UNIQUE INDEX IF NOT EXISTS uq_mmt_one_queued_per_user
  ON public.matchmaking_tickets (user_id) WHERE status = 'queued';

-- ── 2. RLS ───────────────────────────────────────────────────────────────────
ALTER TABLE public.matchmaking_tickets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "MMT: own select" ON public.matchmaking_tickets;
CREATE POLICY "MMT: own select" ON public.matchmaking_tickets
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());
-- No INSERT/UPDATE/DELETE policies: those go through the server API only.

GRANT ALL ON public.matchmaking_tickets TO service_role;

-- ── 3. Race-safe pairing RPC ─────────────────────────────────────────────────
-- FOR UPDATE SKIP LOCKED means two concurrent calls can never grab the same
-- ticket: the loser simply sees no opponent and stays queued (the 2s poll
-- retries). Creating match_players here fires the existing
-- auto_activate_match trigger, so quick matches get status=active and the
-- first debate phase initialized exactly like manually joined rooms.
CREATE OR REPLACE FUNCTION public.try_matchmaking_1v1(
  p_user_id uuid,
  p_mode text,
  p_format text DEFAULT '1v1'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me  public.matchmaking_tickets%ROWTYPE;
  v_opp public.matchmaking_tickets%ROWTYPE;
  v_match_id uuid;
BEGIN
  -- My live ticket (locked; if another of my requests holds it, bail out)
  SELECT * INTO v_me
  FROM public.matchmaking_tickets
  WHERE user_id = p_user_id
    AND mode = p_mode
    AND format = p_format
    AND status = 'queued'
    AND expires_at > now()
  ORDER BY queued_at DESC
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  IF v_me.id IS NULL THEN
    RETURN NULL;
  END IF;

  -- Closest-MMR live opponent (locked; skips tickets other calls hold)
  SELECT * INTO v_opp
  FROM public.matchmaking_tickets
  WHERE mode = p_mode
    AND format = p_format
    AND status = 'queued'
    AND expires_at > now()
    AND user_id <> p_user_id
  ORDER BY abs(mmr - v_me.mmr) ASC, queued_at ASC
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  IF v_opp.id IS NULL THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.matches (title, mode, format, created_by, is_rated)
  VALUES (
    CASE WHEN p_mode = 'debate' THEN '快速匹配・辯論' ELSE '快速匹配・嘴砲' END,
    p_mode,
    p_format,
    v_me.user_id,
    true
  )
  RETURNING id INTO v_match_id;

  -- Random side assignment; second insert trips auto-activation + phase init
  IF random() < 0.5 THEN
    INSERT INTO public.match_players (match_id, user_id, side)
    VALUES (v_match_id, v_me.user_id, 'pro'), (v_match_id, v_opp.user_id, 'con');
  ELSE
    INSERT INTO public.match_players (match_id, user_id, side)
    VALUES (v_match_id, v_opp.user_id, 'pro'), (v_match_id, v_me.user_id, 'con');
  END IF;

  UPDATE public.matchmaking_tickets
  SET status = 'matched',
      matched_match_id = v_match_id,
      matched_at = now(),
      updated_at = now()
  WHERE id IN (v_me.id, v_opp.id);

  RETURN v_match_id;
END $$;

-- Server-only: block direct client RPC (otherwise any logged-in user could
-- pass someone else's p_user_id).
REVOKE EXECUTE ON FUNCTION public.try_matchmaking_1v1(uuid, text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.try_matchmaking_1v1(uuid, text, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.try_matchmaking_1v1(uuid, text, text) FROM authenticated;
GRANT  EXECUTE ON FUNCTION public.try_matchmaking_1v1(uuid, text, text) TO service_role;
