-- Public URL connectors and durable design research reports.
create table if not exists public.project_connectors (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 120),
  url text not null check (url ~* '^https://[^[:space:]]+$'),
  kind text not null default 'web' check (kind in ('web', 'notion', 'feishu')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, url)
);

create index if not exists project_connectors_workspace_idx
  on public.project_connectors (workspace_id, updated_at desc);

create table if not exists public.design_research_reports (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  query text not null check (char_length(trim(query)) between 1 and 500),
  sources jsonb not null default '[]'::jsonb,
  results jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists design_research_reports_project_idx
  on public.design_research_reports (project_id, created_at desc);

alter table public.project_connectors enable row level security;
alter table public.design_research_reports enable row level security;

drop policy if exists project_connectors_member_select on public.project_connectors;
create policy project_connectors_member_select on public.project_connectors
  for select to authenticated
  using ((select private.is_workspace_member(workspace_id)));

drop policy if exists project_connectors_member_insert on public.project_connectors;
create policy project_connectors_member_insert on public.project_connectors
  for insert to authenticated
  with check ((select private.is_workspace_member(workspace_id)));

drop policy if exists project_connectors_member_update on public.project_connectors;
create policy project_connectors_member_update on public.project_connectors
  for update to authenticated
  using ((select private.is_workspace_member(workspace_id)))
  with check ((select private.is_workspace_member(workspace_id)));

drop policy if exists project_connectors_member_delete on public.project_connectors;
create policy project_connectors_member_delete on public.project_connectors
  for delete to authenticated
  using ((select private.is_workspace_member(workspace_id)));

drop policy if exists design_research_reports_member_select on public.design_research_reports;
create policy design_research_reports_member_select on public.design_research_reports
  for select to authenticated
  using ((select private.is_project_member(project_id)));

drop policy if exists design_research_reports_member_insert on public.design_research_reports;
create policy design_research_reports_member_insert on public.design_research_reports
  for insert to authenticated
  with check (
    (select private.is_project_member(project_id))
    and created_by = (select auth.uid())
  );

drop policy if exists design_research_reports_member_delete on public.design_research_reports;
create policy design_research_reports_member_delete on public.design_research_reports
  for delete to authenticated
  using ((select private.is_project_member(project_id)));

drop trigger if exists project_connectors_set_updated_at on public.project_connectors;
create trigger project_connectors_set_updated_at
before update on public.project_connectors
for each row execute function public.set_updated_at();
