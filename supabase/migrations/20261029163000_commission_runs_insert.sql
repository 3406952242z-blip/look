-- Runs are written by the user's own client, so the table needs an INSERT policy.
-- Without it the rows were silently rejected and the execution history stayed empty
-- while every run reported success.

DROP POLICY IF EXISTS commission_runs_insert ON public.commission_runs;
CREATE POLICY commission_runs_insert ON public.commission_runs
  FOR INSERT WITH CHECK (
    commission_id IN (SELECT id FROM public.design_commissions WHERE created_by = auth.uid())
  );