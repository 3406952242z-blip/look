-- Recurring design commissions: a prompt on a cadence, executed unattended.
--
-- Kept deliberately narrow: one prompt, one image, one row of state. A commission is
-- not an agent run — it fires the image provider directly and records the result, so
-- a failure is visible on the row instead of disappearing into a job queue.

CREATE TABLE IF NOT EXISTS public.design_commissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  prompt text NOT NULL,
  aspect_ratio text NOT NULL DEFAULT '1:1',
  cadence text NOT NULL DEFAULT 'weekly' CHECK (cadence IN ('daily', 'weekly')),
  brand_kit_id uuid REFERENCES public.brand_kits(id) ON DELETE SET NULL,
  enabled boolean NOT NULL DEFAULT true,
  next_run_at timestamptz NOT NULL DEFAULT now(),
  last_run_at timestamptz,
  last_image_url text,
  last_error text,
  run_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS design_commissions_workspace_idx
  ON public.design_commissions (workspace_id);
CREATE INDEX IF NOT EXISTS design_commissions_due_idx
  ON public.design_commissions (next_run_at) WHERE enabled;

ALTER TABLE public.design_commissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS design_commissions_select ON public.design_commissions;
CREATE POLICY design_commissions_select ON public.design_commissions
  FOR SELECT USING (
    created_by = auth.uid()
    OR workspace_id IN (
      SELECT workspace_id FROM public.workspace_members WHERE user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS design_commissions_write ON public.design_commissions;
CREATE POLICY design_commissions_write ON public.design_commissions
  FOR ALL USING (created_by = auth.uid()) WITH CHECK (created_by = auth.uid());