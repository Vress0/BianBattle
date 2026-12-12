-- ═══════════════════════════════════════════════════════════════════════════
-- BianBattle — direct messages (DM) tables. Part of the base schema.
-- This SQL was applied by hand in July 2026 but never saved in the repo;
-- restored here so a fresh project can be rebuilt. Idempotent tables/indexes;
-- the CREATE POLICY statements fail if the policies already exist (skip them
-- on an existing project).
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.direct_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_one_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  user_two_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_message_at timestamptz,
  last_message_preview text,
  CONSTRAINT dc_no_self CHECK (user_one_id <> user_two_id),
  CONSTRAINT dc_ordered CHECK (user_one_id < user_two_id),
  UNIQUE (user_one_id, user_two_id)
);

CREATE TABLE IF NOT EXISTS public.direct_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.direct_conversations(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.direct_conversation_reads (
  conversation_id uuid NOT NULL REFERENCES public.direct_conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  last_read_at timestamptz,
  PRIMARY KEY (conversation_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_dc_user_one ON public.direct_conversations(user_one_id);
CREATE INDEX IF NOT EXISTS idx_dc_user_two ON public.direct_conversations(user_two_id);
CREATE INDEX IF NOT EXISTS idx_dm_conversation ON public.direct_messages(conversation_id, created_at);

ALTER TABLE public.direct_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.direct_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.direct_conversation_reads ENABLE ROW LEVEL SECURITY;

CREATE POLICY "DC: participant select" ON public.direct_conversations FOR SELECT TO authenticated
  USING (auth.uid() = user_one_id OR auth.uid() = user_two_id);
CREATE POLICY "DC: participant insert" ON public.direct_conversations FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_one_id OR auth.uid() = user_two_id);

CREATE POLICY "DM: participant select" ON public.direct_messages FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.direct_conversations WHERE id = conversation_id AND (user_one_id = auth.uid() OR user_two_id = auth.uid())));
CREATE POLICY "DM: sender insert" ON public.direct_messages FOR INSERT TO authenticated
  WITH CHECK (sender_id = auth.uid() AND EXISTS (SELECT 1 FROM public.direct_conversations WHERE id = conversation_id AND (user_one_id = auth.uid() OR user_two_id = auth.uid())));
CREATE POLICY "DM: sender update" ON public.direct_messages FOR UPDATE TO authenticated
  USING (sender_id = auth.uid());

CREATE POLICY "DCR: own select" ON public.direct_conversation_reads FOR SELECT TO authenticated
  USING (user_id = auth.uid());
CREATE POLICY "DCR: own insert" ON public.direct_conversation_reads FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());
CREATE POLICY "DCR: own update" ON public.direct_conversation_reads FOR UPDATE TO authenticated
  USING (user_id = auth.uid());

GRANT ALL ON public.direct_conversations TO service_role;
GRANT ALL ON public.direct_messages TO service_role;
GRANT ALL ON public.direct_conversation_reads TO service_role;

-- Realtime (optional, enables live chat without relying on polling alone)
ALTER PUBLICATION supabase_realtime ADD TABLE public.direct_messages;
ALTER PUBLICATION supabase_realtime ADD TABLE public.direct_conversations;
