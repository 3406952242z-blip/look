-- Global asset library metadata and tagging.
-- Bytes remain in Storage; the database only stores object paths + metadata.

alter table public.asset_objects
  add column if not exists name text,
  add column if not exists source text not null default 'generated',
  add column if not exists tags text[] not null default '{}',
  add column if not exists width integer,
  add column if not exists height integer,
  add column if not exists metadata jsonb not null default '{}',
  add column if not exists updated_at timestamptz not null default timezone('utc', now());

update public.asset_objects
set name = coalesce(nullif(name, ''), regexp_replace(object_path, '^.*/', ''))
where name is null or btrim(name) = '';

alter table public.asset_objects
  alter column name set default 'untitled';
alter table public.asset_objects
  alter column name set not null;

-- Generated images already use the private workspace-assets bucket; keep them
-- addressable by the same library row instead of failing the metadata insert.
alter table public.asset_objects
  drop constraint if exists asset_objects_bucket_check;
alter table public.asset_objects
  add constraint asset_objects_bucket_check
  check (bucket in ('project-assets', 'workspace-assets', 'user-avatars'));

alter table public.asset_objects
  drop constraint if exists asset_objects_source_check;
alter table public.asset_objects
  add constraint asset_objects_source_check
  check (source in ('upload', 'generated', 'tool', 'brand'));

alter table public.asset_objects
  drop constraint if exists asset_objects_dimensions_check;
alter table public.asset_objects
  add constraint asset_objects_dimensions_check
  check ((width is null or width > 0) and (height is null or height > 0));

create index if not exists asset_objects_tags_gin_idx
  on public.asset_objects using gin (tags);
create index if not exists asset_objects_workspace_created_idx
  on public.asset_objects (workspace_id, created_at desc);

drop trigger if exists asset_objects_set_updated_at on public.asset_objects;
create trigger asset_objects_set_updated_at
before update on public.asset_objects
for each row execute function public.set_updated_at();
