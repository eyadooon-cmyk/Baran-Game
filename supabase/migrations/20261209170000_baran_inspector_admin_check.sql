-- Read-only identity check for the in-app admin inspector.
-- Bind the check to auth.uid(); callers cannot nominate another user's ID.
create or replace function public.baran_inspector_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select auth.uid() is not null
     and exists (
       select 1
       from public.admin_users a
       where a.user_id = (select auth.uid())
     );
$function$;

revoke all on function public.baran_inspector_is_admin() from public, anon;
grant execute on function public.baran_inspector_is_admin() to authenticated;
