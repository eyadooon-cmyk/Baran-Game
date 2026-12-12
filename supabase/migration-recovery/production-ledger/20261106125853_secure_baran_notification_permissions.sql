
revoke all on function public.baran_emit_notifications() from public, anon, authenticated;

drop policy if exists baran_notifications_update_own_read_at on public.baran_notifications;
create policy baran_notifications_update_own_read_at
  on public.baran_notifications for update to authenticated
  using ((select auth.uid()) = recipient_id)
  with check ((select auth.uid()) = recipient_id);

grant update (read_at) on public.baran_notifications to authenticated;

create or replace function public.mark_baran_notifications_read(p_ids uuid[] default null)
returns integer
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  changed_count integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  update public.baran_notifications
  set read_at = now()
  where recipient_id = auth.uid()
    and read_at is null
    and (p_ids is null or id = any(p_ids));

  get diagnostics changed_count = row_count;
  return changed_count;
end;
$$;

revoke all on function public.mark_baran_notifications_read(uuid[]) from public, anon;
grant execute on function public.mark_baran_notifications_read(uuid[]) to authenticated;
