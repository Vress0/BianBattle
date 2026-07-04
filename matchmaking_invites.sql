-- ═══════════════════════════════════════════════════════════════════════════
-- BianBattle: invite-based quick match + consumed-ticket redirect fix
-- Safe to re-run. Adds consumed_at to tickets, lobby presence, the invite
-- table, and an atomic accept RPC (lock order: ticket → invite, so two
-- simultaneous accepts of the same ticket serialize instead of deadlocking).
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1. matchmaking_tickets.consumed_at ──────────────────────────────────────
-- A matched ticket is "consumed" the first time the status API hands its
-- matchId to the owner; consumed tickets never redirect again.
ALTER TABLE public.matchmaking_tickets
  ADD COLUMN IF NOT EXISTS consumed_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_mmt_user_status_consumed
  ON public.matchmaking_tickets (user_id, status, consumed_at);

-- ── 2. lobby_presence ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.lobby_presence (
  user_id          uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  mode             text NOT NULL,
  status           text NOT NULL DEFAULT 'available',
  current_match_id uuid REFERENCES public.matches(id) ON DELETE SET NULL,
  last_seen_at     timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lp_mode_check   CHECK (mode IN ('debate', 'banter')),
  CONSTRAINT lp_status_check CHECK (status IN ('available', 'searching', 'in_match', 'away'))
);

CREATE INDEX IF NOT EXISTS idx_lp_mode_status_seen
  ON public.lobby_presence (mode, status, last_seen_at);

ALTER TABLE public.lobby_presence ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "LP: own select" ON public.lobby_presence;
CREATE POLICY "LP: own select" ON public.lobby_presence
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());
-- Writes go through the presence API (service role) only.

GRANT ALL ON public.lobby_presence TO service_role;

-- ── 3. matchmaking_invites ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.matchmaking_invites (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id        uuid REFERENCES public.matchmaking_tickets(id) ON DELETE CASCADE,
  inviter_user_id  uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  invitee_user_id  uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  mode             text NOT NULL,
  format           text NOT NULL DEFAULT '1v1',
  inviter_mmr      integer NOT NULL DEFAULT 1000,
  invitee_mmr      integer NOT NULL DEFAULT 1000,
  status           text NOT NULL DEFAULT 'pending',
  matched_match_id uuid REFERENCES public.matches(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  responded_at     timestamptz,
  expires_at       timestamptz NOT NULL DEFAULT now() + interval '30 seconds',
  CONSTRAINT mmi_mode_check   CHECK (mode IN ('debate', 'banter')),
  CONSTRAINT mmi_format_check CHECK (format IN ('1v1')),
  CONSTRAINT mmi_status_check CHECK (status IN ('pending', 'accepted', 'declined', 'expired', 'cancelled')),
  CONSTRAINT mmi_ticket_invitee_unique UNIQUE (ticket_id, invitee_user_id)
);

CREATE INDEX IF NOT EXISTS idx_mmi_invitee ON public.matchmaking_invites (invitee_user_id, status, expires_at);
CREATE INDEX IF NOT EXISTS idx_mmi_inviter ON public.matchmaking_invites (inviter_user_id, status);
CREATE INDEX IF NOT EXISTS idx_mmi_ticket  ON public.matchmaking_invites (ticket_id, status);
CREATE INDEX IF NOT EXISTS idx_mmi_mode    ON public.matchmaking_invites (mode, status, expires_at);
-- One pending invite per invitee at a time
CREATE UNIQUE INDEX IF NOT EXISTS uq_mmi_one_pending_per_invitee
  ON public.matchmaking_invites (invitee_user_id) WHERE status = 'pending';

ALTER TABLE public.matchmaking_invites ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "MMI: own select" ON public.matchmaking_invites;
CREATE POLICY "MMI: own select" ON public.matchmaking_invites
  FOR SELECT TO authenticated
  USING (inviter_user_id = auth.uid() OR invitee_user_id = auth.uid());
-- INSERT / UPDATE via server API (service role) only.

GRANT ALL ON public.matchmaking_invites TO service_role;

-- ── 4. Atomic accept RPC ─────────────────────────────────────────────────────
-- Locks the inviter's TICKET first, then the invite. Two invitees accepting
-- two invites of the same ticket both queue on the ticket lock; the winner
-- creates the match, the loser re-reads its invite (already cancelled by the
-- winner) and returns NULL. No second match, no deadlock.
CREATE OR REPLACE FUNCTION public.accept_matchmaking_invite(
  p_invite_id uuid,
  p_user_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ticket_id uuid;
  v_invite public.matchmaking_invites%ROWTYPE;
  v_ticket public.matchmaking_tickets%ROWTYPE;
  v_match_id uuid;
BEGIN
  -- Peek (no lock) to learn the ticket id
  SELECT ticket_id INTO v_ticket_id
  FROM public.matchmaking_invites
  WHERE id = p_invite_id AND invitee_user_id = p_user_id;

  IF v_ticket_id IS NULL THEN
    RETURN NULL;
  END IF;

  -- Lock the ticket FIRST (serialization point for this ticket)
  SELECT * INTO v_ticket
  FROM public.matchmaking_tickets
  WHERE id = v_ticket_id
  FOR UPDATE;

  -- Now lock and re-validate the invite
  SELECT * INTO v_invite
  FROM public.matchmaking_invites
  WHERE id = p_invite_id
    AND invitee_user_id = p_user_id
    AND status = 'pending'
    AND expires_at > now()
  FOR UPDATE;

  IF v_invite.id IS NULL THEN
    RETURN NULL;
  END IF;

  -- Inviter must still be searching with this live ticket
  IF v_ticket.id IS NULL
     OR v_ticket.status <> 'queued'
     OR v_ticket.expires_at <= now() THEN
    UPDATE public.matchmaking_invites
    SET status = 'cancelled', responded_at = now()
    WHERE id = p_invite_id;
    RETURN NULL;
  END IF;

  INSERT INTO public.matches (title, mode, format, created_by, is_rated)
  VALUES (
    CASE WHEN v_invite.mode = 'debate' THEN '快速匹配・辯論' ELSE '快速匹配・嘴砲' END,
    v_invite.mode,
    v_invite.format,
    v_invite.inviter_user_id,
    true
  )
  RETURNING id INTO v_match_id;

  -- Random side assignment; second row fires auto_activate_match (phase init)
  IF random() < 0.5 THEN
    INSERT INTO public.match_players (match_id, user_id, side)
    VALUES (v_match_id, v_invite.inviter_user_id, 'pro'),
           (v_match_id, v_invite.invitee_user_id, 'con');
  ELSE
    INSERT INTO public.match_players (match_id, user_id, side)
    VALUES (v_match_id, v_invite.invitee_user_id, 'pro'),
           (v_match_id, v_invite.inviter_user_id, 'con');
  END IF;

  -- Inviter's ticket: matched, unconsumed (their status poll redirects once)
  UPDATE public.matchmaking_tickets
  SET status = 'matched',
      matched_match_id = v_match_id,
      matched_at = now(),
      consumed_at = NULL,
      updated_at = now()
  WHERE id = v_ticket.id;

  -- This invite: accepted
  UPDATE public.matchmaking_invites
  SET status = 'accepted', matched_match_id = v_match_id, responded_at = now()
  WHERE id = p_invite_id;

  -- Other pending invites of the same ticket: cancelled
  UPDATE public.matchmaking_invites
  SET status = 'cancelled', responded_at = now()
  WHERE ticket_id = v_ticket.id AND status = 'pending' AND id <> p_invite_id;

  -- Invitee's other incoming pending invites: declined
  UPDATE public.matchmaking_invites
  SET status = 'declined', responded_at = now()
  WHERE invitee_user_id = p_user_id AND status = 'pending' AND id <> p_invite_id;

  -- If the invitee was also searching: retire their own ticket + its invites,
  -- so nobody can accept into a second match.
  UPDATE public.matchmaking_invites
  SET status = 'cancelled', responded_at = now()
  WHERE inviter_user_id = p_user_id AND status = 'pending';

  UPDATE public.matchmaking_tickets
  SET status = 'cancelled', cancelled_at = now(), updated_at = now()
  WHERE user_id = p_user_id AND status = 'queued';

  -- Both players are now in a match
  INSERT INTO public.lobby_presence (user_id, mode, status, current_match_id, last_seen_at, updated_at)
  VALUES
    (v_invite.inviter_user_id, v_invite.mode, 'in_match', v_match_id, now(), now()),
    (v_invite.invitee_user_id, v_invite.mode, 'in_match', v_match_id, now(), now())
  ON CONFLICT (user_id) DO UPDATE
  SET mode = EXCLUDED.mode,
      status = 'in_match',
      current_match_id = EXCLUDED.current_match_id,
      last_seen_at = now(),
      updated_at = now();

  RETURN v_match_id;
END $$;

REVOKE EXECUTE ON FUNCTION public.accept_matchmaking_invite(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.accept_matchmaking_invite(uuid, uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.accept_matchmaking_invite(uuid, uuid) FROM authenticated;
GRANT  EXECUTE ON FUNCTION public.accept_matchmaking_invite(uuid, uuid) TO service_role;
