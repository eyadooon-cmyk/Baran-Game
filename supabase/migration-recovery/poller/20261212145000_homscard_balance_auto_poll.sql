-- Automated, read-only HomsCard profile balance monitoring.
-- This migration does not alter checkout, supplier dispatch, order settlement, prices, margins or wallets.

alter table private.baran_supplier_api_configs
  add column if not exists balance_poll_retry_after_until timestamptz,
  add column if not exists balance_poll_last_attempt_at timestamptz;

alter table private.baran_supplier_events
  drop constraint if exists baran_supplier_events_event_type_check;

alter table private.baran_supplier_events
  add constraint baran_supplier_events_event_type_check
  check (event_type = any (array[
    'configuration'::text,
    'health_check'::text,
    'balance_check'::text,
    'balance_check_failed'::text,
    'order_submit'::text,
    'order_status'::text,
    'refund'::text,
    'error'::text,
    'simulation'::text
  ]));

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
  v_expected text;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if p_timestamp is null or p_timestamp !~ '^[0-9]{10}$'
     or p_body is null or length(p_body) > 2000
     or p_signature is null or p_signature !~ '^[0-9a-fA-F]{64}$' then
    return false;
  end if;

  v_epoch := p_timestamp::bigint;
  if abs(extract(epoch from clock_timestamp())::bigint - v_epoch) > 300 then
    return false;
  end if;

  select decrypted_secret into v_secret
  from vault.decrypted_secrets
  where name = 'baran_homscard_reconcile_hmac'
  limit 1;

  if v_secret is null or length(v_secret) < 32 then
    return false;
  end if;

  v_expected := encode(
    extensions.hmac(
      convert_to(
        p_timestamp || chr(10) || 'POST' || chr(10) ||
        '/functions/v1/baran-homscard-balance-poll' || chr(10) || p_body,
        'UTF8'
      ),
      convert_to(v_secret, 'UTF8'),
      'sha256'
    ),
    'hex'
  );
  return lower(v_expected) = lower(p_signature);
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
  v_attempted_at timestamptz;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;

  select c.supplier_id,c.api_base_url,c.balance_path,c.auth_secret_name,
         c.auth_header_name,c.auth_prefix,c.balance_currency,
         c.integration_enabled,c.balance_poll_retry_after_until,
         c.balance_poll_last_attempt_at,s.is_active as supplier_active
    into v_config
  from private.baran_supplier_api_configs c
  join public.suppliers s on s.id=c.supplier_id
  where lower(s.name)='homscard'
  limit 1
  for update of c;

  if not found then
    return jsonb_build_object('success',false,'error','supplier_config_missing');
  end if;

  if v_config.integration_enabled is not true or v_config.supplier_active is not true then
    return jsonb_build_object('success',true,'claimed',false,
      'reason',case when v_config.integration_enabled is not true
        then 'supplier_integration_disabled' else 'supplier_inactive' end);
  end if;

  if v_config.balance_poll_retry_after_until is not null
     and v_config.balance_poll_retry_after_until>clock_timestamp() then
    return jsonb_build_object('success',true,'claimed',false,
      'reason','supplier_retry_after',
      'retry_at',v_config.balance_poll_retry_after_until);
  end if;

  if v_config.balance_poll_last_attempt_at is not null
     and v_config.balance_poll_last_attempt_at>clock_timestamp()-interval '4 minutes' then
    return jsonb_build_object('success',true,'claimed',false,
      'reason','poll_already_claimed',
      'last_attempt_at',v_config.balance_poll_last_attempt_at);
  end if;

  update private.baran_supplier_api_configs
     set balance_poll_last_attempt_at=clock_timestamp(),updated_at=now()
   where supplier_id=v_config.supplier_id
   returning balance_poll_last_attempt_at into v_attempted_at;

  return jsonb_build_object(
    'success',true,
    'claimed',true,
    'supplier_id',v_config.supplier_id,
    'api_base_url',v_config.api_base_url,
    'balance_path',v_config.balance_path,
    'auth_secret_name',v_config.auth_secret_name,
    'auth_header_name',v_config.auth_header_name,
    'auth_prefix',v_config.auth_prefix,
    'balance_currency',v_config.balance_currency,
    'poll_attempted_at',v_attempted_at
  );
end;
$function$;

revoke all on function public.baran_homscard_balance_poll_claim()
  from public, anon, authenticated;
grant execute on function public.baran_homscard_balance_poll_claim()
  to service_role;

create or replace function public.baran_supplier_record_balance_failure(
  p_supplier_id uuid,
  p_http_status integer default null,
  p_error_code text default null,
  p_retry_after_seconds integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_retry integer := greatest(0,least(coalesce(p_retry_after_seconds,0),3600));
  v_code text := left(regexp_replace(coalesce(p_error_code,''),'[^A-Za-z0-9_.-]','','g'),80);
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if p_supplier_id is null then
    raise exception 'Supplier id is required' using errcode='22023';
  end if;

  update private.baran_supplier_api_configs
     set last_error=left('فشل تحديث رصيد المورد آلياً' ||
           case when v_code<>'' then ' ('||v_code||')' else '' end,500),
         balance_poll_retry_after_until=case
           when p_http_status=429 and v_retry>0 then now()+make_interval(secs=>v_retry)
           else null
         end,
         updated_at=now()
   where supplier_id=p_supplier_id;

  if not found then
    raise exception 'Supplier API configuration not found' using errcode='P0002';
  end if;

  insert into private.baran_supplier_events(
    supplier_id,event_type,severity,message,details
  ) values (
    p_supplier_id,
    'balance_check_failed',
    case when p_http_status=429 then 'warning' else 'error' end,
    'فشل فحص رصيد المورد آلياً؛ لم يتم اعتماد الرصيد القديم كتحديث جديد.',
    jsonb_build_object(
      'source','homscard_scheduled_profile_poll',
      'http_status',p_http_status,
      'error_code',nullif(v_code,''),
      'retry_after_seconds',v_retry
    )
  );

  return jsonb_build_object(
    'success',true,
    'recorded',true,
    'retry_after_until',case when p_http_status=429 and v_retry>0
      then now()+make_interval(secs=>v_retry) else null end
  );
end;
$function$;

revoke all on function public.baran_supplier_record_balance_failure(uuid,integer,text,integer)
  from public, anon, authenticated;
grant execute on function public.baran_supplier_record_balance_failure(uuid,integer,text,integer)
  to service_role;

-- A successful balance read clears a prior poll error and any Retry-After pause.
create or replace function public.baran_supplier_record_balance(
  p_supplier_id uuid,
  p_balance numeric,
  p_currency text,
  p_details jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_config private.baran_supplier_api_configs%rowtype;
  v_old_status text;
  v_new_status text;
  v_name text;
begin
  if p_balance is null or p_balance<0 or p_currency not in ('USD','SYP') then
    raise exception 'بيانات رصيد المورد غير صحيحة' using errcode='22023';
  end if;
  select * into v_config from private.baran_supplier_api_configs
   where supplier_id=p_supplier_id for update;
  if not found then raise exception 'Supplier API configuration not found' using errcode='P0002'; end if;
  select name into v_name from public.suppliers where id=p_supplier_id;
  select status into v_old_status from private.baran_supplier_balance_snapshots
   where supplier_id=p_supplier_id order by checked_at desc limit 1;
  v_new_status:=case when v_config.low_balance_threshold>0 and p_balance<=v_config.low_balance_threshold
                     then 'low' else 'ok' end;

  insert into private.baran_supplier_balance_snapshots(supplier_id,balance,currency,threshold,status,details)
  values(p_supplier_id,p_balance,p_currency,v_config.low_balance_threshold,v_new_status,
    case when jsonb_typeof(coalesce(p_details,'{}'::jsonb))='object' then p_details else '{}'::jsonb end);

  update private.baran_supplier_api_configs
     set last_balance=p_balance,balance_currency=p_currency,last_balance_check_at=now(),
         last_error=case when v_new_status='low' then 'رصيد المورد أقل من الحد المحدد' else null end,
         balance_poll_retry_after_until=null,
         updated_at=now()
   where supplier_id=p_supplier_id;

  insert into private.baran_supplier_events(supplier_id,event_type,severity,message,details)
  values(p_supplier_id,'balance_check',case when v_new_status='low' then 'warning' else 'info' end,
    case when v_new_status='low' then 'رصيد المورد منخفض' else 'تم تحديث رصيد المورد' end,
    jsonb_build_object('balance',p_balance,'currency',p_currency,'threshold',v_config.low_balance_threshold));

  if v_new_status='low' and v_old_status is distinct from 'low' then
    insert into public.baran_notifications(recipient_id,audience,kind,title,body,entity_type,entity_id)
    select a.user_id,'admin','admin_monitor','انخفاض رصيد المورد',
      left(coalesce(v_name,'المورد')||': الرصيد الحالي '||p_balance::text||' '||p_currency||
        '، وحد التنبيه '||v_config.low_balance_threshold::text||' '||p_currency,500),
      'supplier',p_supplier_id
    from public.admin_users a;
  elsif v_new_status='ok' and v_old_status='low' then
    insert into public.baran_notifications(recipient_id,audience,kind,title,body,entity_type,entity_id)
    select a.user_id,'admin','admin_monitor','تحسن رصيد المورد',
      left(coalesce(v_name,'المورد')||': عاد الرصيد إلى مستوى آمن ('||p_balance::text||' '||p_currency||').',500),
      'supplier',p_supplier_id
    from public.admin_users a;
  end if;

  return jsonb_build_object('success',true,'balance',p_balance,'currency',p_currency,
    'threshold',v_config.low_balance_threshold,'status',v_new_status);
end;
$function$;

revoke all on function public.baran_supplier_record_balance(uuid,numeric,text,jsonb)
  from public, anon, authenticated;
grant execute on function public.baran_supplier_record_balance(uuid,numeric,text,jsonb)
  to service_role;

-- Create the poll schedule only when the dedicated HMAC secret exists.
-- Keep it paused until the Edge Function is deployed and verified.
do $schedule$
declare
  v_job_id bigint;
  v_secret text;
begin
  for v_job_id in
    select jobid from cron.job where jobname='baran-homscard-balance-poll-every-five-minutes'
  loop
    perform cron.unschedule(v_job_id);
  end loop;

  select decrypted_secret into v_secret
  from vault.decrypted_secrets
  where name='baran_homscard_reconcile_hmac'
  limit 1;

  if v_secret is null or length(v_secret)<32 then
    raise warning 'HomsCard balance poll HMAC secret is missing; schedule was not created';
    return;
  end if;

  v_job_id := cron.schedule(
    'baran-homscard-balance-poll-every-five-minutes',
    '*/5 * * * *',
    $job$
    do $run$
    declare
      v_timestamp text := extract(epoch from clock_timestamp())::bigint::text;
      v_body text := jsonb_build_object('source','cron')::text;
      v_secret text;
      v_signature text;
    begin
      select decrypted_secret into v_secret
      from vault.decrypted_secrets
      where name='baran_homscard_reconcile_hmac'
      limit 1;

      if v_secret is null or length(v_secret)<32 then
        raise warning 'HomsCard balance poll HMAC secret is missing; no request sent';
        return;
      end if;

      v_signature := encode(
        extensions.hmac(
          convert_to(
            v_timestamp || chr(10) || 'POST' || chr(10) ||
            '/functions/v1/baran-homscard-balance-poll' || chr(10) || v_body,
            'UTF8'
          ),
          convert_to(v_secret,'UTF8'),
          'sha256'
        ),
        'hex'
      );

      perform net.http_post(
        url := 'https://yabpmdzsiuyxxkcqakfs.supabase.co/functions/v1/baran-homscard-balance-poll',
        headers := jsonb_build_object(
          'Content-Type','application/json',
          'x-baran-timestamp',v_timestamp,
          'x-baran-signature',v_signature
        ),
        body := v_body::jsonb,
        timeout_milliseconds := 25000
      );
    end;
    $run$;
    $job$
  );

  update cron.job set active=false where jobid=v_job_id;
end;
$schedule$;
