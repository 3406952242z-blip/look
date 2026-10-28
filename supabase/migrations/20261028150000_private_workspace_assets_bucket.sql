-- Private per-workspace storage for user-generated assets.
--
-- Why: project-assets / canvases / deliverables are public buckets, so anyone
-- holding an object URL can read a user's uploads and generated images. That is
-- fine for the shared catalogue (discovery covers, showcase) but not for
-- per-user content, and this deployment is heading to multiple accounts.
--
-- Strategy (incremental): new uploads go to this private bucket under
-- "<workspace_id>/<file>"; the server hands out short-lived signed URLs. Rows
-- and buckets that already hold public URLs keep working untouched.
--
-- Applying this file twice is safe.

insert into storage.buckets (id, name, public, file_size_limit)
values ('workspace-assets', 'workspace-assets', false, 52428800)
on conflict (id) do update set public = false;

-- Path convention: the first folder segment is the owning workspace id.
create or replace function private.workspace_asset_workspace(name text)
returns uuid
language sql
stable
as $$
  select private.try_parse_uuid((storage.foldername(name))[1])
$$;

drop policy if exists workspace_assets_select_member on storage.objects;
create policy workspace_assets_select_member on storage.objects
  for select to authenticated
  using (
    bucket_id = 'workspace-assets'
    and private.is_workspace_member(private.workspace_asset_workspace(name))
  );

drop policy if exists workspace_assets_insert_member on storage.objects;
create policy workspace_assets_insert_member on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'workspace-assets'
    and private.is_workspace_member(private.workspace_asset_workspace(name))
  );

drop policy if exists workspace_assets_update_member on storage.objects;
create policy workspace_assets_update_member on storage.objects
  for update to authenticated
  using (
    bucket_id = 'workspace-assets'
    and private.is_workspace_member(private.workspace_asset_workspace(name))
  );

drop policy if exists workspace_assets_delete_admin on storage.objects;
create policy workspace_assets_delete_admin on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'workspace-assets'
    and private.is_workspace_admin_or_owner(private.workspace_asset_workspace(name))
  );

-- Service role (the worker and API server) bypasses RLS, but it must also be
-- able to read the bucket for signing; no extra policy is required for that.
-- (No comment on storage.buckets: that table is owned by supabase_storage_admin
--  and the migration role is not its owner.)