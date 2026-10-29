-- What the agent remembers about a person, in four kinds, all editable.
--
-- Deliberately small and explicit: a memory is a sentence the user can read, edit,
-- disable or delete. No embeddings, no silent accumulation — the point is that the
-- user stays the authority on what the agent thinks it knows.

CREATE TABLE IF NOT EXISTS public.agent_memories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  workspace_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('background', 'aesthetic', 'collab', 'asset')),
  content text NOT NULL,
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'conversation', 'project')),
  scope text NOT NULL DEFAULT 'global' CHECK (scope IN ('global', 'project')),
  project_id uuid REFERENCES public.projects(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS agent_memories_user_idx ON public.agent_memories (user_id);
CREATE INDEX IF NOT EXISTS agent_memories_scope_idx
  ON public.agent_memories (user_id, scope, project_id) WHERE enabled;

ALTER TABLE public.agent_memories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS agent_memories_own ON public.agent_memories;
CREATE POLICY agent_memories_own ON public.agent_memories
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());