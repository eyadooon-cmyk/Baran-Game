-- PROPOSAL ONLY — NOT A DEPLOYABLE MIGRATION.
-- Pair this with 20261220_homscard_checkout_global_lock_order_proposal.sql.
-- Source of the admin RPC is the exact live pg_get_functiondef capture from 2026-12-21;
-- the changes below scope it to Free Fire without changing global supplier/game controls.

CREATE OR REPLACE FUNCTION public.baran_homscard_selected_purchase_allows(p_product_sku text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_game_scope text;
  v_mapping_count integer := 0;
  v_controls_ok boolean := false;
BEGIN
  SELECT count(*),
         max(CASE
           WHEN p.category='game' AND (
             p.product_code LIKE 'FREEFIRE_ROBOT_%'
             OR coalesce(a.product_name,'') ~* '(free\s*fire|فري\s*فاير)'
             OR coalesce(a.product_data->>'category','') ~* '(free\s*fire|فري\s*فاير)'
             OR coalesce(a.page_data->>'text','') ~* '(free\s*fire|فري\s*فاير)'
           ) THEN 'freefire'
           WHEN p.category='game' AND (
             p.product_code LIKE 'PUBG_%'
             OR coalesce(a.product_name,'') ~* '(pubg|ببجي)'
             OR coalesce(a.product_data->>'category','') ~* '(pubg|ببجي)'
             OR coalesce(a.page_data->>'text','') ~* '(pubg|ببجي)'
           ) THEN 'pubg'
           WHEN p.category='game' AND (
             p.product_code LIKE 'JAWAKER_%'
             OR coalesce(a.product_name,'') ~* '(jawaker|جواكر)'
             OR coalesce(a.product_data->>'category','') ~* '(jawaker|جواكر)'
             OR coalesce(a.page_data->>'text','') ~* '(jawaker|جواكر)'
           ) THEN 'jawaker'
           ELSE NULL
         END)
    INTO v_mapping_count,v_game_scope
    FROM public.supplier_products sp
    JOIN public.products p ON p.id=sp.product_id
    JOIN public.suppliers s ON s.id=sp.supplier_id
    LEFT JOIN LATERAL (
      SELECT ai.product_name,ai.product_data,ai.page_data
        FROM public.baran_homscard_audit_items ai
       WHERE ai.product_id=sp.supplier_sku AND ai.page_status='success'
       ORDER BY ai.updated_at DESC LIMIT 1
    ) a ON true
   WHERE sp.supplier_sku=coalesce(p_product_sku,'')
     AND sp.is_preferred=true AND sp.currency='USD' AND sp.unit_cost>0
     AND lower(s.name)='homscard' AND s.is_active=true;

  IF v_mapping_count<>1 THEN
    RETURN false;
  END IF;

  SELECT coalesce(bool_and(c.enabled),false)
         AND count(*)=CASE WHEN v_game_scope IS NULL THEN 3 ELSE 4 END
    INTO v_controls_ok
    FROM private.baran_purchase_controls c
   WHERE (c.scope='store' AND c.scope_key='checkout')
      OR (c.scope='supplier' AND c.scope_key='homscard')
      OR (c.scope='product' AND c.scope_key=coalesce(p_product_sku,''))
      OR (v_game_scope IS NOT NULL AND c.scope='game' AND c.scope_key=v_game_scope);

  RETURN coalesce(v_controls_ok,false)
     AND EXISTS (
       SELECT 1
         FROM public.suppliers s
         JOIN private.baran_supplier_api_configs cfg ON cfg.supplier_id=s.id
        WHERE lower(s.name)='homscard' AND s.is_active=true
          AND cfg.integration_enabled=true AND cfg.execution_enabled=true
          AND cfg.connection_status='ready'
          AND cfg.create_order_path='/order.php'
          AND cfg.order_status_path='/check.php'
          AND cfg.auth_secret_name IS NOT NULL
     );
END;
$function$;

REVOKE ALL ON FUNCTION public.baran_homscard_selected_purchase_allows(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.baran_homscard_selected_purchase_allows(text) TO service_role;

CREATE OR REPLACE FUNCTION public.baran_admin_set_freefire_launch(p_enabled boolean, p_actor_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_supplier_id uuid;
  v_config private.baran_supplier_api_configs%rowtype;
  v_balance private.baran_supplier_balance_snapshots%rowtype;
  v_verified_count integer;
  v_scope record;
  v_old boolean;
  v_target boolean;
  v_reason text := btrim(coalesce(p_reason,''));
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'service role required' using errcode='42501';
  end if;
  if p_actor_id is null or not exists(select 1 from public.admin_users where user_id=p_actor_id) then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  if length(v_reason)<5 or length(v_reason)>500 then
    raise exception 'A reason of 5-500 characters is required' using errcode='22023';
  end if;

  select id into v_supplier_id from public.suppliers where lower(name)='homscard' and is_active=true limit 1;
  if v_supplier_id is null then raise exception 'HomsCard supplier is missing or inactive' using errcode='55000'; end if;
  select * into v_config from private.baran_supplier_api_configs where supplier_id=v_supplier_id for update;
  if not found then raise exception 'HomsCard API configuration is missing' using errcode='55000'; end if;

  if p_enabled then
    if not v_config.execution_enabled
       or not exists(select 1 from private.baran_purchase_controls where scope='store' and scope_key='checkout' and enabled=true)
       or not exists(select 1 from private.baran_purchase_controls where scope='supplier' and scope_key='homscard' and enabled=true) then
      raise exception 'Launch blocked: global store, HomsCard supplier, and supplier execution controls must already be enabled' using errcode='55000';
    end if;
    if not v_config.integration_enabled
       or v_config.adapter_key <> 'homscard'
       or v_config.auth_secret_name <> 'HOMSCARD_API_TOKEN'
       or not v_config.execution_enabled
       or v_config.connection_status <> 'ready'
       or v_config.last_health_check_at is null
       or v_config.last_health_check_at < now()-interval '10 minutes'
       or v_config.last_balance_check_at is null
       or v_config.last_balance_check_at < now()-interval '10 minutes'
       or v_config.last_balance is null
       or v_config.balance_currency <> 'USD'
       or v_config.last_balance <= v_config.low_balance_threshold then
      raise exception 'Launch blocked: HomsCard integration, live health check, or fresh safe balance is not ready' using errcode='55000';
    end if;

    select * into v_balance
    from private.baran_supplier_balance_snapshots
    where supplier_id=v_supplier_id
    order by checked_at desc limit 1;
    if not found or v_balance.status <> 'ok' or v_balance.currency <> 'USD'
       or v_balance.balance <= v_balance.threshold
       or v_balance.checked_at < now()-interval '10 minutes' then
      raise exception 'Launch blocked: a fresh successful HomsCard balance snapshot is required' using errcode='55000';
    end if;

    if not exists(
      select 1 from private.baran_supplier_events e
      where e.supplier_id=v_supplier_id and e.event_type='health_check'
        and e.created_at >= now()-interval '10 minutes'
        and e.severity='info' and (e.details->>'http_status')='200'
    ) then
      raise exception 'Launch blocked: no successful live HomsCard health event in the last 10 minutes' using errcode='55000';
    end if;

    with approved(sku,product_code) as (
      values ('95','FREEFIRE_ROBOT_110'),('96','FREEFIRE_ROBOT_210'),
             ('92','FREEFIRE_ROBOT_583'),('93','FREEFIRE_ROBOT_1188'),
             ('94','FREEFIRE_ROBOT_2420'),('483','HOMSCARD_483'),('484','HOMSCARD_484')
    ), latest_audit as (
      select distinct on (ai.product_id)
        ai.product_id,ai.page_status,ai.updated_at,ai.product_data,ai.page_data
      from public.baran_homscard_audit_items ai
      where ai.product_id in ('95','96','92','93','94','483','484')
      order by ai.product_id,ai.updated_at desc
    )
    select count(*) into v_verified_count
    from approved a
    join latest_audit la on la.product_id=a.sku
    join public.supplier_products sp
      on sp.supplier_id=v_supplier_id and sp.supplier_sku=a.sku
    join public.products p on p.id=sp.product_id and p.product_code=a.product_code
    join public.store_settings ss on ss.id='main'
    where la.page_status='success'
      and la.updated_at >= now()-interval '24 hours'
      and la.product_data->>'product_type'='package'
      and coalesce((la.product_data->>'available')::boolean,false)=true
      and la.product_data->>'price' is not null
      and abs((la.product_data->>'price')::numeric-sp.unit_cost)<0.000001
      and jsonb_typeof(la.product_data->'params')='array'
      and exists(select 1 from jsonb_array_elements_text(la.product_data->'params') x where x ilike '%player id%')
      and coalesce(la.page_data->>'text','') ilike '%player id%'
      and sp.is_preferred=true and sp.currency='USD' and sp.unit_cost>0
      and p.catalog_group='homscard_fixed'
      and round(sp.unit_cost*(1+coalesce(p.markup_percent,ss.product_markup_percent)/100),2)=p.price_usd
      and round(p.price_usd*(ss.market_exchange_rate*(1+ss.fx_buffer_percent/100)/100),2)=p.price_syp
      and ss.product_markup_percent>0 and ss.market_exchange_rate>0 and ss.fx_buffer_percent>=0;

    if v_verified_count <> 7 then
      raise exception 'Launch blocked: all five Free Fire fixed packages must pass fresh audit, mapping, Player ID, availability, and legacy-price checks; verified %/7',v_verified_count using errcode='55000';
    end if;

    -- Supplier execution is a global HomsCard switch; Free Fire must not turn it on.
    update public.products
       set is_active=true,catalog_visible=true,updated_at=now()
     where product_code in ('FREEFIRE_ROBOT_110','FREEFIRE_ROBOT_210','FREEFIRE_ROBOT_583','FREEFIRE_ROBOT_1188','FREEFIRE_ROBOT_2420','HOMSCARD_483','HOMSCARD_484')
       and catalog_group='homscard_fixed';
  else
    -- Do not disable global HomsCard execution when stopping Free Fire.
    update public.products
       set is_active=false,catalog_visible=false,updated_at=now()
     where product_code in ('FREEFIRE_ROBOT_110','FREEFIRE_ROBOT_210','FREEFIRE_ROBOT_583','FREEFIRE_ROBOT_1188','FREEFIRE_ROBOT_2420','HOMSCARD_483','HOMSCARD_484');
  end if;

  for v_scope in
    select * from (values
      ('game','freefire',true),
      ('product','95',true),('product','96',true),('product','92',true),
      ('product','93',true),('product','94',true),('product','483',true),('product','484',true)
    ) as x(scope,scope_key,allow_enable)
  loop
    select enabled into v_old from private.baran_purchase_controls
     where scope=v_scope.scope and scope_key=v_scope.scope_key for update;
    v_target := case when v_scope.allow_enable then p_enabled else false end;
    update private.baran_purchase_controls
       set enabled=v_target,note=case when v_scope.allow_enable then v_reason else 'مقفول: الإطلاق الحالي لفري فاير فقط' end,
           updated_by=p_actor_id,updated_at=now()
     where scope=v_scope.scope and scope_key=v_scope.scope_key;
    if found and v_old is distinct from v_target then
      insert into private.baran_purchase_control_events(scope,scope_key,old_enabled,new_enabled,reason,actor_id)
      values(v_scope.scope,v_scope.scope_key,v_old,v_target,
        case when v_scope.allow_enable then v_reason else 'إبقاء PUBG وJawaker مغلقين أثناء إطلاق Free Fire' end,p_actor_id);
    end if;
  end loop;


  insert into private.baran_supplier_events(supplier_id,event_type,severity,message,details)
  values(v_supplier_id,'configuration',case when p_enabled then 'warning' else 'info' end,
    case when p_enabled then 'تم اعتماد تشغيل الشراء لسبعة منتجات Free Fire الثابتة'
         else 'تم إيقاف الشراء والتنفيذ لمنتجات Free Fire الثابتة السبعة' end,
    jsonb_build_object('enabled',p_enabled,'reason',v_reason,'actor_id',p_actor_id,
      'verified_products',case when p_enabled then 7 else 0 end));

  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(p_actor_id,case when p_enabled then 'homscard_freefire_launch' else 'homscard_freefire_stop' end,
    'supplier',v_supplier_id::text,jsonb_build_object('enabled',p_enabled,'reason',v_reason,
      'product_codes',jsonb_build_array('FREEFIRE_ROBOT_110','FREEFIRE_ROBOT_210','FREEFIRE_ROBOT_583','FREEFIRE_ROBOT_1188','FREEFIRE_ROBOT_2420','HOMSCARD_483','HOMSCARD_484')));

  return jsonb_build_object('success',true,'enabled',p_enabled,
    'supplier_execution_enabled',v_config.execution_enabled,
    'freefire_products',7,
    'pubg_enabled',coalesce((select enabled from private.baran_purchase_controls where scope='game' and scope_key='pubg'),false),
    'jawaker_enabled',coalesce((select enabled from private.baran_purchase_controls where scope='game' and scope_key='jawaker'),false),
    'variable_checkout_enabled',v_config.execution_enabled
      AND coalesce((select enabled from private.baran_purchase_controls where scope='store' and scope_key='checkout'),false)
      AND coalesce((select enabled from private.baran_purchase_controls where scope='supplier' and scope_key='homscard'),false),
    'reason',v_reason);
end;
$function$
;

REVOKE ALL ON FUNCTION public.baran_admin_set_freefire_launch(boolean,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.baran_admin_set_freefire_launch(boolean,uuid,text) TO service_role;
