-- 1. Review against a brief, not just against physics.
--    A canvas can carry constraints the design must satisfy: text that must appear,
--    brand colours to stay near, things that must not appear.
ALTER TABLE public.canvases
  ADD COLUMN IF NOT EXISTS brief jsonb NOT NULL DEFAULT '{}'::jsonb;

-- 2. A share link is a link, not a login: the token is the only credential, and it can
--    be revoked without touching the canvas.
CREATE TABLE IF NOT EXISTS public.canvas_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  canvas_id uuid NOT NULL REFERENCES public.canvases(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  allow_comments boolean NOT NULL DEFAULT true,
  revoked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS canvas_shares_token_idx ON public.canvas_shares (token);

-- 3. Element-level comments. element_id is loose on purpose: a reviewer can pin a
--    comment to a spot on the canvas (x/y) when the element is an image they cannot name.
CREATE TABLE IF NOT EXISTS public.canvas_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  canvas_id uuid NOT NULL REFERENCES public.canvases(id) ON DELETE CASCADE,
  share_id uuid REFERENCES public.canvas_shares(id) ON DELETE SET NULL,
  element_id text,
  x double precision,
  y double precision,
  author_name text NOT NULL DEFAULT '访客',
  body text NOT NULL,
  resolved boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS canvas_comments_canvas_idx
  ON public.canvas_comments (canvas_id, created_at DESC);

ALTER TABLE public.canvas_shares ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.canvas_comments ENABLE ROW LEVEL SECURITY;

-- Owners manage their own shares.
DROP POLICY IF EXISTS canvas_shares_owner ON public.canvas_shares;
CREATE POLICY canvas_shares_owner ON public.canvas_shares
  FOR ALL USING (created_by = auth.uid()) WITH CHECK (created_by = auth.uid());

-- Everyone who can see the canvas can read its comments; only the canvas owner or the
-- share holder (via the token, checked server-side) can add one.
DROP POLICY IF EXISTS canvas_comments_read ON public.canvas_comments;
CREATE POLICY canvas_comments_read ON public.canvas_comments
  FOR SELECT USING (
    canvas_id IN (
      SELECT c.id FROM public.canvases c
      JOIN public.projects p ON p.id = c.project_id
      WHERE private.is_project_member(p.id)
    )
  );

DROP POLICY IF EXISTS canvas_comments_write_owner ON public.canvas_comments;
CREATE POLICY canvas_comments_write_owner ON public.canvas_comments
  FOR ALL USING (
    canvas_id IN (
      SELECT c.id FROM public.canvases c
      JOIN public.projects p ON p.id = c.project_id
      WHERE private.is_project_member(p.id)
    )
  ) WITH CHECK (
    canvas_id IN (
      SELECT c.id FROM public.canvases c
      JOIN public.projects p ON p.id = c.project_id
      WHERE private.is_project_member(p.id)
    )
  );