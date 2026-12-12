
create or replace function public.baran_receive_shamcash_webhook(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_role text := current_setting('request.jwt.claim.role', true);
  v_enabled boolean;
  v_total integer;
  v_inserted integer := 0;
begin
  if coalesce(v_role, '') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;

  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'invalid_event_batch' using errcode = '22023';
  end if;

  v_total := jsonb_array_length(p_rows);
  if v_total < 1 or v_total > 500 then
    raise exception 'invalid_event_count' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_rows) as x(
      provider_event_id text,
      event_type text,
      payload_sha256 text,
      safe_details jsonb
    )
    where coalesce(length(x.provider_event_id), 0) not between 1 and 200
       or x.event_type not in ('transactions', 'invoice')
       or x.payload_sha256 !~ '^[a-f0-9]{64}$'
       or jsonb_typeof(x.safe_details) <> 'object'
  ) then
    raise exception 'invalid_event_row' using errcode = '22023';
  end if;

  select c.integration_enabled
    into v_enabled
  from private.baran_payment_provider_controls as c
  where c.provider_key = 'sham_cash';

  if coalesce(v_enabled, false) is not true then
    raise exception 'provider_integration_disabled' using errcode = '55000';
  end if;

  insert into private.baran_payment_events (
    provider_key,
    provider_event_id,
    event_type,
    processing_status,
    payload_sha256,
    safe_details
  )
  select
    'sham_cash',
    x.provider_event_id,
    x.event_type,
    'review_required',
    x.payload_sha256,
    x.safe_details
  from jsonb_to_recordset(p_rows) as x(
    provider_event_id text,
    event_type text,
    payload_sha256 text,
    safe_details jsonb
  )
  on conflict (provider_key, provider_event_id) do nothing;

  get diagnostics v_inserted = row_count;

  return jsonb_build_object(
    'received', v_total,
    'newly_recorded', v_inserted,
    'duplicates', v_total - v_inserted,
    'automatic_credit', false
  );
end;
$function$;

revoke all on function public.baran_receive_shamcash_webhook(jsonb) from public;
revoke all on function public.baran_receive_shamcash_webhook(jsonb) from anon, authenticated;
grant execute on function public.baran_receive_shamcash_webhook(jsonb) to service_role;
