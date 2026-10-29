-- Commissions grow up: one-off runs, monthly cadence, results that land in a project,
-- and a record of every run.
--
-- No per-run credit cap: a commission currently produces exactly one image, so a cap
-- would be a constant dressed up as a control. When runs can chain several steps, the
-- column goes in then.

ALTER TABLE public.design_commissions
  DROP CONSTRAINT IF EXISTS design_commissions_cadence_check;
ALTER TABLE public.design_commissions
  ADD CONSTRAINT design_commissions_cadence_check
  CHECK (cadence IN ('once', 'daily', 'weekly', 'monthly'));

ALTER TABLE public.design_commissions
  ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'recurring';
ALTER TABLE public.design_commissions
  DROP CONSTRAINT IF EXISTS design_commissions_mode_check;
ALTER TABLE public.design_commissions
  ADD CONSTRAINT design_commissions_mode_check CHECK (mode IN ('recurring', 'once'));

ALTER TABLE public.design_commissions
  ADD COLUMN IF NOT EXISTS project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.commission_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  commission_id uuid NOT NULL REFERENCES public.design_commissions(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('ok', 'failed', 'test')),
  image_url text,
  canvas_id uuid,
  element_id text,
  error text,
  duration_ms integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS commission_runs_commission_idx
  ON public.commission_runs (commission_id, created_at DESC);

ALTER TABLE public.commission_runs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS commission_runs_own ON public.commission_runs;
CREATE POLICY commission_runs_own ON public.commission_runs
  FOR SELECT USING (
    commission_id IN (SELECT id FROM public.design_commissions WHERE created_by = auth.uid())
  );