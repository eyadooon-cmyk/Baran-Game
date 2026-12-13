-- Fenced, replay-protected HomsCard read-only balance polling.
-- Additive only: preserves existing checkout, dispatch, settlement, health, and balance RPC bodies.
-- Polling is disabled by default. The separate scheduler migration creates an inactive cron job.

alter table private.baran_supplier_api_configs
  add column if not exists balance_poll_enabled boolean not null default false,
  add column if not exists balance_poll_last_attempt_at timestamptz,
  add column if not exists balance_poll_lease_expires_at timestamptz,
  add column if not exists balance_poll_claim_token text,
  add column if not exists balance_poll_retry_after_until timestamptz;

do $constraints$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='private.baran_supplier_api_configs'::regclass
      and conname='baran_supplier_api_configs_poll_claim_pair_check'
  ) then
    alter table private.baran_supplier_api_configs
      add constraint baran_supplier_api_configs_poll_claim_pair_check
      check (
        (balance_poll_claim_token is null and balance_poll_lease_expires_at is null)
        or (
          balance_poll_claim_token is not null
          and balance_poll_claim_token ~ '^[0-9a-f]{64}$'
          and balance_poll_lease_expires_at is not null
        )
      );
  end if;
end;
$constraints$;

create table if not exists private.baran_homscard_balance_poll_replays (
  request_hash bytea primary key,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  constraint baran_homscard_balance_poll_replays_hash_check
    check (octet_length(request_hash)=32)
);

create index if not exists baran_homscard_balance_poll_replays_expiry_idx
  on private.baran_homscard_balance_poll_replays(expires_at);

alter table private.baran_homscard_balance_poll_replays enable row level security;
revoke all on table private.baran_homscard_balance_poll_replays
  from public, anon, authenticated, service_role;

comment on column private.baran_supplier_api_configs.balance_poll_enabled is
  'Independent read-only HomsCard balance polling switch; defaults false and does not follow execution_enabled.';
comment on column private.baran_supplier_api_configs.balance_poll_claim_token is
  'Opaque one-use fencing token for the current scheduled profile poll claim.';

create or replace function public.baran_verify_homscard_balance_signature(
  p_timestamp text,
  p_body text,
  p_signature text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_secret text;
  v_epoch bigint;
  v_expected bytea;
  v_actual bytea;
  v_diff integer := 0;
  v_consumed boolean := false;
  v_replay_hash bytea;
  v_i integer;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;

  if p_timestamp is null or p_timestamp !~ '^[0-9]{10}$'
     or p_body is distinct from '{"source": "cron"}'
     or p_signature is null or p_signature !~ '^[0-9a-fA-F]{64}$' then
    return false;
  end if;

  v_epoch := p_timestamp::bigint;
  if abs(extract(epoch from clock_timestamp())::bigint - v_epoch) > 300 then
    return false;
  end if;

  select decrypted_secret into v_secret
  from vault.decrypted_secrets
  where name='baran_homscard_balance_poll_hmac'
  limit 1;

  if v_secret is null or length(v_secret)<32 then
    return false;
  end if;

  v_expected := extensions.hmac(
    convert_to(
      p_timestamp || chr(10) || 'POST' || chr(10) ||
      '/functions/v1/baran-homscard-balance-poll' || chr(10) || p_body,
      'UTF8'
    ),
    convert_to(v_secret,'UTF8'),
    'sha256'
  );
  v_actual := decode(lower(p_signature),'hex');

  -- Compare all 32 bytes; do not return on the first mismatch.
  for v_i in 0..31 loop
    v_diff := v_diff | (get_byte(v_expected,v_i) # get_byte(v_actual,v_i));
  end loop;
  if v_diff<>0 then
    return false;
  end if;

  v_replay_hash := extensions.digest(
    convert_to(p_timestamp || chr(10) || p_body || chr(10) || lower(p_signature),'UTF8'),
    'sha256'
  );

  delete from private.baran_homscard_balance_poll_replays
  where expires_at<=clock_timestamp();

  insert into private.baran_homscard_balance_poll_replays(request_hash,expires_at)
  values(v_replay_hash,clock_timestamp()+interval '10 minutes')
  on conflict(request_hash) do nothing
  returning true into v_consumed;

  return coalesce(v_consumed,false);
exception
  when others then
    -- Fail closed on Vault, replay-ledger, or cryptographic errors.
    raise warning 'HomsCard balance signature verification failed closed';
    return false;
end;
$function$;

revoke all on function public.baran_verify_homscard_balance_signature(text,text,text)
  from public, anon, authenticated;
grant execute on function public.baran_verify_homscard_balance_signature(text,text,text)
  to service_role;

create or replace function public.baran_homscard_balance_poll_claim()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_config record;
  v_token text;
  v_now timestamptz := clock_timestamp();
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;

  select c.supplier_id,c.api_base_url,c.balance_path,c.auth_secret_name,
         c.auth_header_name,c.auth_prefix,c.balance_currency,
         c.integration_enabled,c.balance_poll_enabled,
         c.balance_poll_retry_after_until,c.balance_poll_last_attempt_at,
         c.balance_poll_lease_expires_at,s.is_active as supplier_active
    into v_config
  from private.baran_supplier_api_configs c
  join public.suppliers s on s.id=c.supplier_id
  where c.adapter_key='homscard'
  order by c.created_at desc
  limit 1
  for update of c;

  if not found then
    return jsonb_build_object('success',false,'error','supplier_config_missing');
  end if;

  if v_config.balance_poll_enabled is not true then
    return jsonb_build_object('success',true,'claimed',false,'reason','poll_disabled');
  end if;
  if v_config.integration_enabled is not true or v_config.supplier_active is not true then
    return jsonb_build_object(
      'success',true,'claimed',false,
      'reason',case when v_config.integration_enabled is not true
        then 'supplier_integration_disabled' else 'supplier_inactive' end
    );
  end if;
  if v_config.balance_poll_retry_after_until is not null
     and v_config.balance_poll_retry_after_until>v_now then
    return jsonb_build_object('success',true,'claimed',false,
      'reason','supplier_retry_after','retry_at',v_config.balance_poll_retry_after_until);
  end if;
  if v_config.balance_poll_lease_expires_at is not null
     and v_config.balance_poll_lease_expires_at>v_now then
    return jsonb_build_object('success',true,'claimed',false,
      'reason','poll_lease_active','retry_at',v_config.balance_poll_lease_expires_at);
  end if;
  if v_config.balance_poll_last_attempt_at is not null
     and v_config.balance_poll_last_attempt_at>v_now-interval '5 minutes' then
    return jsonb_build_object('success',true,'claimed',false,
      'reason','poll_throttled','retry_at',v_config.balance_poll_last_attempt_at+interval '5 minutes');
  end if;

  v_token := encode(extensions.gen_random_bytes(32),'hex');
  update private.baran_supplier_api_configs
     set balance_poll_last_attempt_at=v_now,
         balance_poll_lease_expires_at=v_now+interval '2 minutes',
         balance_poll_claim_token=v_token,
         updated_at=now()
   where supplier_id=v_config.supplier_id;

  return jsonb_build_object(
    'success',true,'claimed',true,
    'supplier_id',v_config.supplier_id,
    'claim_token',v_token,
    'api_base_url',v_config.api_base_url,
    'balance_path',v_config.balance_path,
    'auth_secret_name',v_config.auth_secret_name,
    'auth_header_name',v_config.auth_header_name,
    'auth_prefix',v_config.auth_prefix,
    'balance_currency',v_config.balance_currency
  );
end;
$function$;

revoke all on function public.baran_homscard_balance_poll_claim()
  from public, anon, authenticated;
grant execute on function public.baran_homscard_balance_poll_claim()
  to service_role;

create or replace function public.baran_supplier_commit_balance_poll_success(
  p_supplier_id uuid,
  p_claim_token text,
  p_balance numeric,
  p_currency text,
  p_http_status integer,
  p_details jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_config private.baran_supplier_api_configs%rowtype;
  v_balance_result jsonb;
  v_details jsonb;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if p_supplier_id is null or p_claim_token is null
     or p_http_status is null or p_http_status<200 or p_http_status>299
     or p_balance is null or p_balance<0
     or p_balance::text in ('NaN','Infinity','-Infinity')
     or p_currency is null or p_currency not in ('USD','SYP') then
    raise exception 'Invalid HomsCard balance poll success payload' using errcode='22023';
  end if;

  select * into v_config
  from private.baran_supplier_api_configs
  where supplier_id=p_supplier_id
  for update;

  if not found then
    raise exception 'Supplier API configuration not found' using errcode='P0002';
  end if;
  if v_config.balance_poll_claim_token is distinct from p_claim_token
     or v_config.balance_poll_lease_expires_at is null
     or v_config.balance_poll_lease_expires_at<=clock_timestamp() then
    raise exception 'HomsCard balance poll claim is stale or expired' using errcode='40001';
  end if;
  if v_config.integration_enabled is not true
     or v_config.balance_currency is distinct from p_currency then
    raise exception 'HomsCard balance poll configuration changed during request' using errcode='22023';
  end if;

  v_details := case
    when jsonb_typeof(coalesce(p_details,'{}'::jsonb))='object'
      and length(coalesce(p_details,'{}'::jsonb)::text)<=2000
    then coalesce(p_details,'{}'::jsonb)
    else jsonb_build_object('source','homscard_scheduled_profile_poll','http_status',p_http_status)
  end;

  -- Both established RPCs execute in this transaction; a failure rolls both back.
  perform public.baran_supplier_record_health_check(
    p_supplier_id,true,p_http_status,null
  );
  v_balance_result := public.baran_supplier_record_balance(
    p_supplier_id,p_balance,p_currency,v_details
  );
  if coalesce((v_balance_result->>'success')::boolean,false) is not true then
    raise exception 'Existing supplier balance RPC did not confirm success' using errcode='P0001';
  end if;

  update private.baran_supplier_api_configs
     set balance_poll_claim_token=null,
         balance_poll_lease_expires_at=null,
         updated_at=now()
   where supplier_id=p_supplier_id;

  return jsonb_build_object(
    'success',true,
    'status',coalesce(v_balance_result->>'status','recorded')
  );
end;
$function$;

revoke all on function public.baran_supplier_commit_balance_poll_success(uuid,text,numeric,text,integer,jsonb)
  from public, anon, authenticated;
grant execute on function public.baran_supplier_commit_balance_poll_success(uuid,text,numeric,text,integer,jsonb)
  to service_role;

do $legacy_rpc$
begin
  if to_regprocedure('public.baran_supplier_record_balance_failure(uuid,integer,text,integer)') is not null then
    execute 'revoke all on function public.baran_supplier_record_balance_failure(uuid,integer,text,integer) from public, anon, authenticated, service_role';
  end if;
end;
$legacy_rpc$;

create or replace function public.baran_supplier_record_balance_failure(
  p_supplier_id uuid,
  p_claim_token text,
  p_http_status integer,
  p_error_code text,
  p_retry_after_seconds integer,
  p_transport_failed boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_config private.baran_supplier_api_configs%rowtype;
  v_retry integer := greatest(0,least(coalesce(p_retry_after_seconds,0),3600));
  v_code text := left(regexp_replace(coalesce(p_error_code,''),'[^A-Za-z0-9_.-]','','g'),80);
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if p_supplier_id is null or p_claim_token is null
     or (p_http_status is not null and (p_http_status<100 or p_http_status>599)) then
    raise exception 'Invalid HomsCard balance poll failure payload' using errcode='22023';
  end if;

  select * into v_config
  from private.baran_supplier_api_configs
  where supplier_id=p_supplier_id
  for update;

  if not found then
    raise exception 'Supplier API configuration not found' using errcode='P0002';
  end if;
  if v_config.balance_poll_claim_token is distinct from p_claim_token
     or v_config.balance_poll_lease_expires_at is null
     or v_config.balance_poll_lease_expires_at<=clock_timestamp() then
    return jsonb_build_object('recorded',false,'error','stale_or_expired_claim');
  end if;

  if p_transport_failed is true then
    perform public.baran_supplier_record_health_check(
      p_supplier_id,false,p_http_status,
      left('HomsCard profile balance poll failed: '||coalesce(nullif(v_code,''),'upstream_failure'),500)
    );
  end if;

  insert into private.baran_supplier_events(
    supplier_id,event_type,severity,message,details
  ) values (
    p_supplier_id,'error',
    case when p_http_status=429 then 'warning' else 'error' end,
    'فشل فحص رصيد المورد آلياً؛ لم يتم اعتماد الرصيد القديم كتحديث جديد.',
    jsonb_build_object(
      'source','homscard_scheduled_profile_poll',
      'http_status',p_http_status,
      'error_code',nullif(v_code,''),
      'retry_after_seconds',v_retry,
      'transport_failed',coalesce(p_transport_failed,false)
    )
  );

  update private.baran_supplier_api_configs
     set balance_poll_retry_after_until=case
           when p_http_status=429 and v_retry>0 then clock_timestamp()+make_interval(secs=>v_retry)
           else null
         end,
         balance_poll_claim_token=null,
         balance_poll_lease_expires_at=null,
         updated_at=now()
   where supplier_id=p_supplier_id;

  return jsonb_build_object(
    'recorded',true,
    'retry_after_until',case when p_http_status=429 and v_retry>0
      then clock_timestamp()+make_interval(secs=>v_retry) else null end
  );
end;
$function$;

revoke all on function public.baran_supplier_record_balance_failure(uuid,text,integer,text,integer,boolean)
  from public, anon, authenticated;
grant execute on function public.baran_supplier_record_balance_failure(uuid,text,integer,text,integer,boolean)
  to service_role;

          and balance_poll_lease_expires_at is not null
        )
      );
  end if;
end;
$constraints$;

create table if not exists private.baran_homscard_balance_poll_replays (
  request_hash bytea primary key,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  constraint baran_homscard_balance_poll_replays_hash_check
    check (octet_length(request_hash)=32)
);

create index if not exists baran_homscard_balance_poll_replays_expiry_idx
  on private.baran_homscard_balance_poll_replays(expires_at);

alter table private.baran_homscard_balance_poll_replays enable row level security;
revoke all on table private.baran_homscard_balance_poll_replays
  from public, anon, authenticated, service_role;

comment on column private.baran_supplier_api_configs.balance_poll_enabled is
  'Independent read-only HomsCard balance polling switch; defaults false and does not follow execution_enabled.';
comment on column private.baran_supplier_api_configs.balance_poll_claim_token is
  'Opaque one-use fencing token for the current scheduled profile poll claim.';

create or replace function public.baran_verify_homscard_balance_signature(
  p_timestamp text,
  p_body text,
  p_signature text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_secret text;
  v_epoch bigint;
  v_expected bytea;
  v_actual bytea;
  v_diff integer := 0;
  v_consumed boolean := false;
  v_replay_hash bytea;
  v_i integer;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;

  if p_timestamp is null or p_timestamp !~ '^[0-9]{10}$'
     or p_body is distinct from '{"source": "cron"}'
     or p_signature is null or p_signature !~ '^[0-9a-fA-F]{64}$' then
    return false;
  end if;

  v_epoch := p_timestamp::bigint;
  if abs(extract(epoch from clock_timestamp())::bigint - v_epoch) > 300 then
    return false;
  end if;

  select decrypted_secret into v_secret
  from vault.decrypted_secrets
  where name='baran_homscard_balance_poll_hmac'
  limit 1;

  if v_secret is null or length(v_secret)<32 then
    return false;
  end if;

  v_expected := extensions.hmac(
    convert_to(
      p_timestamp || chr(10) || 'POST' || chr(10) ||
      '/functions/v1/baran-homscard-balance-poll' || chr(10) || p_body,
      'UTF8'
    ),
    convert_to(v_secret,'UTF8'),
    'sha256'
  );
  v_actual := decode(lower(p_signature),'hex');

  -- Compare all 32 bytes; do not return on the first mismatch.
  for v_i in 0..31 loop
    v_diff := v_diff | (get_byte(v_expected,v_i) # get_byte(v_actual,v_i));
  end loop;
  if v_diff<>0 then
    return false;
  end if;

  v_replay_hash := extensions.digest(
    convert_to(p_timestamp || chr(10) || p_body || chr(10) || lower(p_signature),'UTF8'),
    'sha256'
  );

  delete from private.baran_homscard_balance_poll_replays
  where expires_at<=clock_timestamp();

  insert into private.baran_homscard_balance_poll_replays(request_hash,expires_at)
  values(v_replay_hash,clock_timestamp()+interval '10 minutes')
  on conflict(request_hash) do nothing
  returning true into v_consumed;

  return coalesce(v_consumed,false);
exception
  when others then
    -- Fail closed on Vault, replay-ledger, or cryptographic errors.
    raise warning 'HomsCard balance signature verification failed closed';
    return false;
end;
$function$;

revoke all on function public.baran_verify_homscard_balance_signature(text,text,text)
  from public, anon, authenticated;
grant execute on function public.baran_verify_homscard_balance_signature(text,text,text)
  to service_role;

create or replace function public.baran_homscard_balance_poll_claim()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_config record;
  v_token text;
  v_now timestamptz := clock_timestamp();
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;

  select c.supplier_id,c.api_base_url,c.balance_path,c.auth_secret_name,
         c.auth_header_name,c.auth_prefix,c.balance_currency,
         c.integration_enabled,c.balance_poll_enabled,
         c.balance_poll_retry_after_until,c.balance_poll_last_attempt_at,
         c.balance_poll_lease_expires_at,s.is_active as supplier_active
    into v_config
  from private.baran_supplier_api_configs c
  join public.suppliers s on s.id=c.supplier_id
  where c.adapter_key='homscard'
  order by c.created_at desc
  limit 1
  for update of c;

  if not found then
    return jsonb_build_object('success',false,'error','supplier_config_missing');
  end if;

  if v_config.balance_poll_enabled is not true then
    return jsonb_build_object('success',true,'claimed',false,'reason','poll_disabled');
  end if;
  if v_config.integration_enabled is not true or v_config.supplier_active is not true then
    return jsonb_build_object(
      'success',true,'claimed',false,
      'reason',case when v_config.integration_enabled is not true
        then 'supplier_integration_disabled' else 'supplier_inactive' end
    );
  end if;
  if v_config.balance_poll_retry_after_until is not null
     and v_config.balance_poll_retry_after_until>v_now then
    return jsonb_build_object('success',true,'claimed',false,
      'reason','supplier_retry_after','retry_at',v_config.balance_poll_retry_after_until);
  end if;
  if v_config.balance_poll_lease_expires_at is not null
     and v_config.balance_poll_lease_expires_at>v_now then
    return jsonb_build_object('success',true,'claimed',false,
      'reason','poll_lease_active','retry_at',v_config.balance_poll_lease_expires_at);
  end if;
  if v_config.balance_poll_last_attempt_at is not null
     and v_config.balance_poll_last_attempt_at>v_now-interval '5 minutes' then
    return jsonb_build_object('success',true,'claimed',false,
      'reason','poll_throttled','retry_at',v_config.balance_poll_last_attempt_at+interval '5 minutes');
  end if;

  v_token := encode(extensions.gen_random_bytes(32),'hex');
  update private.baran_supplier_api_configs
     set balance_poll_last_attempt_at=v_now,
         balance_poll_lease_expires_at=v_now+interval '2 minutes',
         balance_poll_claim_token=v_token,
         updated_at=now()
   where supplier_id=v_config.supplier_id;

  return jsonb_build_object(
    'success',true,'claimed',true,
    'supplier_id',v_config.supplier_id,
    'claim_token',v_token,
    'api_base_url',v_config.api_base_url,
    'balance_path',v_config.balance_path,
    'auth_secret_name',v_config.auth_secret_name,
    'auth_header_name',v_config.auth_header_name,
    'auth_prefix',v_config.auth_prefix,
    'balance_currency',v_config.balance_currency
  );
end;
$function$;

revoke all on function public.baran_homscard_balance_poll_claim()
  from public, anon, authenticated;
grant execute on function public.baran_homscard_balance_poll_claim()
  to service_role;

create or replace function public.baran_supplier_commit_balance_poll_success(
  p_supplier_id uuid,
  p_claim_token text,
  p_balance numeric,
  p_currency text,
  p_http_status integer,
  p_details jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_config private.baran_supplier_api_configs%rowtype;
  v_balance_result jsonb;
  v_details jsonb;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if p_supplier_id is null or p_claim_token is null
     or p_http_status is null or p_http_status<200 or p_http_status>299
     or p_balance is null or p_balance<0
     or p_balance::text in ('NaN','Infinity','-Infinity')
     or p_currency not in ('USD','SYP') then
    raise exception 'Invalid HomsCard balance poll success payload' using errcode='22023';
  end if;

  select * into v_config
  from private.baran_supplier_api_configs
  where supplier_id=p_supplier_id
  for update;

  if not found then
    raise exception 'Supplier API configuration not found' using errcode='P0002';
  end if;
  if v_config.balance_poll_claim_token is distinct from p_claim_token
     or v_config.balance_poll_lease_expires_at is null
     or v_config.balance_poll_lease_expires_at<=clock_timestamp() then
    raise exception 'HomsCard balance poll claim is stale or expired' using errcode='40001';
  end if;
  if v_config.integration_enabled is not true
     or v_config.balance_currency is distinct from p_currency then
    raise exception 'HomsCard balance poll configuration changed during request' using errcode='22023';
  end if;

  v_details := case
    when jsonb_typeof(coalesce(p_details,'{}'::jsonb))='object'
      and length(coalesce(p_details,'{}'::jsonb)::text)<=2000
    then coalesce(p_details,'{}'::jsonb)
    else jsonb_build_object('source','homscard_scheduled_profile_poll','http_status',p_http_status)
  end;

  -- Both established RPCs execute in this transaction; a failure rolls both back.
  perform public.baran_supplier_record_health_check(
    p_supplier_id,true,p_http_status,null
  );
  v_balance_result := public.baran_supplier_record_balance(
    p_supplier_id,p_balance,p_currency,v_details
  );
  if coalesce((v_balance_result->>'success')::boolean,false) is not true then
    raise exception 'Existing supplier balance RPC did not confirm success' using errcode='P0001';
  end if;

  update private.baran_supplier_api_configs
     set balance_poll_claim_token=null,
         balance_poll_lease_expires_at=null,
         updated_at=now()
   where supplier_id=p_supplier_id;

  return jsonb_build_object(
    'success',true,
    'status',coalesce(v_balance_result->>'status','recorded')
  );
end;
$function$;

revoke all on function public.baran_supplier_commit_balance_poll_success(uuid,text,numeric,text,integer,jsonb)
  from public, anon, authenticated;
grant execute on function public.baran_supplier_commit_balance_poll_success(uuid,text,numeric,text,integer,jsonb)
  to service_role;

create or replace function public.baran_supplier_record_balance_failure(
  p_supplier_id uuid,
  p_claim_token text,
  p_http_status integer,
  p_error_code text,
  p_retry_after_seconds integer,
  p_transport_failed boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_config private.baran_supplier_api_configs%rowtype;
  v_retry integer := greatest(0,least(coalesce(p_retry_after_seconds,0),3600));
  v_code text := left(regexp_replace(coalesce(p_error_code,''),'[^A-Za-z0-9_.-]','','g'),80);
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if p_supplier_id is null or p_claim_token is null
     or (p_http_status is not null and (p_http_status<100 or p_http_status>599)) then
    raise exception 'Invalid HomsCard balance poll failure payload' using errcode='22023';
  end if;

  select * into v_config
  from private.baran_supplier_api_configs
  where supplier_id=p_supplier_id
  for update;

  if not found then
    raise exception 'Supplier API configuration not found' using errcode='P0002';
  end if;
  if v_config.balance_poll_claim_token is distinct from p_claim_token
     or v_config.balance_poll_lease_expires_at is null
     or v_config.balance_poll_lease_expires_at<=clock_timestamp() then
    return jsonb_build_object('recorded',false,'error','stale_or_expired_claim');
  end if;

  if p_transport_failed is true then
    perform public.baran_supplier_record_health_check(
      p_supplier_id,false,p_http_status,
      left('HomsCard profile balance poll failed: '||coalesce(nullif(v_code,''),'upstream_failure'),500)
    );
  end if;

  insert into private.baran_supplier_events(
    supplier_id,event_type,severity,message,details
  ) values (
    p_supplier_id,'error',
    case when p_http_status=429 then 'warning' else 'error' end,
    'فشل فحص رصيد المورد آلياً؛ لم يتم اعتماد الرصيد القديم كتحديث جديد.',
    jsonb_build_object(
      'source','homscard_scheduled_profile_poll',
      'http_status',p_http_status,
      'error_code',nullif(v_code,''),
      'retry_after_seconds',v_retry,
      'transport_failed',coalesce(p_transport_failed,false)
    )
  );

  update private.baran_supplier_api_configs
     set balance_poll_retry_after_until=case
           when p_http_status=429 and v_retry>0 then clock_timestamp()+make_interval(secs=>v_retry)
           else null
         end,
         balance_poll_claim_token=null,
         balance_poll_lease_expires_at=null,
         updated_at=now()
   where supplier_id=p_supplier_id;

  return jsonb_build_object(
    'recorded',true,
    'retry_after_until',case when p_http_status=429 and v_retry>0
      then clock_timestamp()+make_interval(secs=>v_retry) else null end
  );
end;
$function$;

revoke all on function public.baran_supplier_record_balance_failure(uuid,text,integer,text,integer,boolean)
  from public, anon, authenticated;
grant execute on function public.baran_supplier_record_balance_failure(uuid,text,integer,text,integer,boolean)
  to service_role;
