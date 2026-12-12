create or replace function public.baran_claim_push_delivery(
  p_notification_id uuid,
  p_subscription_id uuid,
  p_max_attempts integer default 3
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  claimed boolean := false;
  jwt_role text;
begin
  jwt_role := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
  );

  if jwt_role is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;

  insert into public.baran_push_delivery_logs (
    notification_id, subscription_id, status, attempt_count, updated_at
  ) values (
    p_notification_id, p_subscription_id, 'processing', 1, now()
  )
  on conflict (notification_id, subscription_id) do update
    set status = 'processing',
        attempt_count = public.baran_push_delivery_logs.attempt_count + 1,
        http_status = null,
        error_code = null,
        last_error = null,
        updated_at = now()
    where public.baran_push_delivery_logs.status not in ('sent','expired')
      and public.baran_push_delivery_logs.attempt_count < greatest(1, least(p_max_attempts, 5))
      and (
        public.baran_push_delivery_logs.status <> 'processing'
        or public.baran_push_delivery_logs.updated_at < now() - interval '2 minutes'
      )
  returning true into claimed;

  return coalesce(claimed, false);
end;
$function$;

revoke all on function public.baran_claim_push_delivery(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.baran_claim_push_delivery(uuid, uuid, integer) to service_role;