-- ═══════════════════════════════════════════════════════════════════════════
-- BianBattle T3 — 天機判官 rubric v2 (六項評分 + 爭點 + 引用 + 改善建議)
-- NOT APPLIED AUTOMATICALLY. Review, then run in the Supabase SQL editor.
-- Additive only (nullable columns); safe to re-run; no data is modified.
--
-- The app keeps working before this runs: v2 details are also stored in
-- raw_result.output and the API falls back to them when these columns are
-- missing. Running it makes the data queryable (e.g. coach / progress).
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

ALTER TABLE public.match_judgements ADD COLUMN IF NOT EXISTS rubric_version   text;
-- { pro: { argument_evidence: {score, reason}, … }, con: { … } }
ALTER TABLE public.match_judgements ADD COLUMN IF NOT EXISTS dimension_scores jsonb;
-- [{ issue, pro_view, con_view, verdict, analysis, evidence_seqs[] }]
ALTER TABLE public.match_judgements ADD COLUMN IF NOT EXISTS key_clashes      jsonb;
-- [{ seq, side, quote, usage }] — verified against the transcript server-side
ALTER TABLE public.match_judgements ADD COLUMN IF NOT EXISTS citations        jsonb;
-- { pro: string[], con: string[] }
ALTER TABLE public.match_judgements ADD COLUMN IF NOT EXISTS improvements     jsonb;

COMMIT;

-- Rollback (manual):
--   ALTER TABLE public.match_judgements
--     DROP COLUMN IF EXISTS improvements, DROP COLUMN IF EXISTS citations,
--     DROP COLUMN IF EXISTS key_clashes, DROP COLUMN IF EXISTS dimension_scores,
--     DROP COLUMN IF EXISTS rubric_version;
