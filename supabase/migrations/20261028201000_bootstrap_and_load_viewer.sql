-- Bootstrap and read the viewer in one round trip.
--
-- load_viewer removed three queries from the cold path; this removes the other
-- trip. ensureViewer is the first thing every authenticated request touches, so
-- its trip count is paid on session start by everyone.
create or replace function public.bootstrap_and_load_viewer(
  p_user_id uuid,
  p_email text,
  p_user_meta jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform private.bootstrap_user_foundation(p_user_id, p_email, p_user_meta);
  return public.load_viewer(p_user_id);
end;
$function$;

grant execute on function public.bootstrap_and_load_viewer(uuid, text, jsonb)
  to authenticated, service_role;
