-- One call instead of four.
--
-- ensureViewer used to do: bootstrap RPC -> workspace query -> (profile query in
-- parallel) -> membership query. From here to ap-southeast-1 each round trip is
-- ~500-900ms, so the first authenticated request of a session cost 3-4s before a
-- single byte of product data was read.
--
-- This function returns the three rows as one jsonb payload, so the cold path is
-- bootstrap (1 trip) + this (1 trip). SECURITY DEFINER because the server calls it
-- with the service role and the rows belong to a user whose JWT is not in play.
create or replace function public.load_viewer(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  with ws as (
    select id, name, type, owner_user_id
    from public.workspaces
    where owner_user_id = p_user_id and type = 'personal'
    order by created_at
    limit 1
  )
  select jsonb_build_object(
    'workspace',
    (select jsonb_build_object(
       'id', ws.id, 'name', ws.name, 'type', ws.type, 'ownerUserId', ws.owner_user_id)
     from ws),
    'profile',
    (select jsonb_build_object(
       'id', p.id, 'email', coalesce(p.email, ''),
       'displayName', coalesce(p.display_name, 'Personal'),
       'avatarUrl', p.avatar_url)
     from public.profiles p where p.id = p_user_id),
    'membership',
    (select jsonb_build_object(
       'role', m.role, 'userId', m.user_id, 'workspaceId', m.workspace_id)
     from public.workspace_members m
     join ws on ws.id = m.workspace_id
     where m.user_id = p_user_id
     limit 1)
  );
$function$;

grant execute on function public.load_viewer(uuid) to authenticated, service_role;