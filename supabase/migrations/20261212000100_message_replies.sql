-- 回覆 (reply to a specific line) for match messages.
--
-- Banter is free-form and both sides can fire at the same time (邊發邊回),
-- so a line needs to say which earlier line it answers. Players pick a line
-- to reply to; 天機劍靈 records the player line it is answering.
--
-- Safe to run before or after deploying the code: the app reads with
-- select("*") and, if this column is missing, posts messages without the
-- reply link instead of failing.
--
-- Rollback:
--   DROP INDEX IF EXISTS public.match_messages_reply_to_id_idx;
--   ALTER TABLE public.match_messages DROP COLUMN IF EXISTS reply_to_id;

ALTER TABLE public.match_messages
  ADD COLUMN IF NOT EXISTS reply_to_id uuid
  REFERENCES public.match_messages (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS match_messages_reply_to_id_idx
  ON public.match_messages (reply_to_id)
  WHERE reply_to_id IS NOT NULL;

-- Verify:
--   SELECT column_name, data_type FROM information_schema.columns
--   WHERE table_schema = 'public' AND table_name = 'match_messages' AND column_name = 'reply_to_id';
