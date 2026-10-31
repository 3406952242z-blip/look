-- Commissions now spend credits, and say how much.
--
-- Until now a commission called the provider directly and recorded nothing: the workspace paid
-- upstream with no ledger entry anywhere, so "how much am I spending on automatic delivery" had no
-- answer. Every run that produces an image now deducts through the same credit service the job path
-- uses, and the amount lands on the run row so the历史 can be totalled per commission.

ALTER TABLE public.commission_runs
  ADD COLUMN IF NOT EXISTS credits_spent integer NOT NULL DEFAULT 0;

ALTER TABLE public.commission_runs
  ADD COLUMN IF NOT EXISTS model text;

-- 便于按委托统计消耗：画布/项目页要做"这个委托一个月花了多少"时不用扫全表
CREATE INDEX IF NOT EXISTS commission_runs_spend_idx
  ON public.commission_runs (commission_id, created_at DESC) INCLUDE (credits_spent);
