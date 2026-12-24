CREATE OR REPLACE FUNCTION public.baran_homscard_balance_poll_claim()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
     and v_config.balance_poll_last_attempt_at>v_now-interval '4 minutes 30 seconds' then
    return jsonb_build_object('success',true,'claimed',false,
      'reason','poll_throttled','retry_at',v_config.balance_poll_last_attempt_at+interval '4 minutes 30 seconds');
  end if;

  v_token := encode(extensions.gen_random_bytes(32),'hex');
  update private.baran_supplier_api_configs
     set balance_poll_last_attempt_at=v_now,
         balance_poll_lease_expires_at=v_now+interval '4 minutes 30 seconds',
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