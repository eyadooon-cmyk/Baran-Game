-- Dedicated HomsCard balance-poll authentication and durable failure snapshots.
-- This migration does not change checkout, supplier orders, prices, or wallets.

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
  v_role text := coalesce(auth.jwt()->>'role','');
  v_secret text;
  v_epoch bigint;
  v_expected text;
begin
  if v_role <> 'service_role' then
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

revoke all on function public.baran_verify_homscard_balance_signature(text,text,text) from public, anon, authenticated;
grant execute on function public.baran_verify_homscard_balance_signature(text,text,text) to service_role;

create or replace function public.baran_supplier_record_balance_error(
  p_supplier_id uuid,
  p_error text,
  p_http_status integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_role text := coalesce(auth.jwt()->>'role','');
  v_currency text;
  v_message text;
begin
  if v_role <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if p_supplier_id is null then
    raise exception 'Supplier ID is required' using errcode='22023';
  end if;
  v_message := left(coalesce(nullif(btrim(p_error),''),'فشل فحص رصيد المورد'),300);
  select c.balance_currency into v_currency
  from private.baran_supplier_api_configs c
  where c.supplier_id=p_supplier_id and c.adapter_key='homscard';
  if not found then
    raise exception 'HomsCard supplier configuration not found' using errcode='P0002';
  end if;

  insert into private.baran_supplier_balance_snapshots(
    supplier_id,balance,currency,threshold,status,details
  )
  select p_supplier_id,null,v_currency,c.low_balance_threshold,'error',
    jsonb_build_object('source','homscard_balance_poll','http_status',p_http_status,'error',v_message)
  from private.baran_supplier_api_configs c
  where c.supplier_id=p_supplier_id;

  update private.baran_supplier_api_configs
  set last_balance_check_at=now(),last_error=v_message,updated_at=now()
  where supplier_id=p_supplier_id;

  insert into private.baran_supplier_events(
    supplier_id,event_type,severity,message,details
  ) values (
    p_supplier_id,'error','error','فشل فحص رصيد HomsCard',
    jsonb_build_object('source','homscard_balance_poll','http_status',p_http_status,'error',v_message)
  );

  return jsonb_build_object('success',true,'status','error');
end;
$function$;

revoke all on function public.baran_supplier_record_balance_error(uuid,text,integer) from public, anon, authenticated;
grant execute on function public.baran_supplier_record_balance_error(uuid,text,integer) to service_role;


create or replace function public.baran_supplier_balance_poll_config(p_supplier_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_role text := coalesce(auth.jwt()->>'role','');
  v_result jsonb;
begin
  if v_role <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  select jsonb_build_object(
    'integration_enabled',c.integration_enabled,
    'balance_currency',c.balance_currency
  ) into v_result
  from private.baran_supplier_api_configs c
  where c.supplier_id=p_supplier_id and c.adapter_key='homscard';
  return v_result;
end;
$function$;

revoke all on function public.baran_supplier_balance_poll_config(uuid) from public, anon, authenticated;
grant execute on function public.baran_supplier_balance_poll_config(uuid) to service_role;
