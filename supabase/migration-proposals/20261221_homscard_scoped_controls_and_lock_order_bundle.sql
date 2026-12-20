-- PROPOSAL ONLY — NOT A DEPLOYABLE MIGRATION.
-- Atomic release bundle for HomsCard game-scoped controls and checkout lock order.
-- Apply only after a matching Supabase staging rehearsal and explicit owner approval.
-- Keep outside supabase/migrations until approved.
-- Order: install game-aware gate/admin controls first, then both checkout overloads.
-- This bundle contains no seed data, supplier calls, purchases, wallet writes, or price changes.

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
  IF p_product_sku IS NULL OR length(p_product_sku)<1 OR length(p_product_sku)>10
     OR p_product_sku ~ '[^0-9]' THEN
    RETURN false;
  END IF;

  SELECT count(*),
         max(CASE
           WHEN p.category='game' AND (
             p.product_code LIKE 'FREEFIRE_ROBOT_%'
             OR p.product_code IN ('HOMSCARD_483','HOMSCARD_484')
             OR lower(p.name) ~* '(free[[:space:]]*fire|freefire|فري[[:space:]]*فاير|فريفاير)'
           ) THEN 'freefire'
           WHEN p.category='game' AND (
             p.product_code LIKE 'PUBG_%' OR lower(p.name) ~* '(pubg|ببجي|ببجى)'
           ) THEN 'pubg'
           WHEN p.category='game' AND (
             p.product_code LIKE 'JAWAKER_%' OR lower(p.name) ~* '(jawaker|جواكر)'
           ) THEN 'jawaker'
           ELSE NULL
         END)
    INTO v_mapping_count,v_game_scope
    FROM public.supplier_products sp
    JOIN public.products p ON p.id=sp.product_id
    JOIN public.suppliers s ON s.id=sp.supplier_id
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
  if p_enabled is null then
    raise exception 'A boolean Free Fire launch state is required' using errcode='22023';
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
    'variable_checkout_enabled',false,
    'reason',v_reason);
end;
$function$
;

REVOKE ALL ON FUNCTION public.baran_admin_set_freefire_launch(boolean,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.baran_admin_set_freefire_launch(boolean,uuid,text) TO service_role;


-- Explicit global HomsCard execution control. This is intentionally separate from
-- the supplier purchase-control row and every individual game/product switch.
CREATE OR REPLACE FUNCTION public.baran_admin_homscard_execution_snapshot()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_config private.baran_supplier_api_configs%rowtype;
BEGIN
  IF coalesce(auth.jwt()->>'role','') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING errcode='42501';
  END IF;

  SELECT c.* INTO v_config
    FROM public.suppliers s
    JOIN private.baran_supplier_api_configs c ON c.supplier_id=s.id
   WHERE lower(s.name)='homscard' AND s.is_active=true
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success',false,'available',false);
  END IF;

  RETURN jsonb_build_object(
    'success',true,'available',true,
    'integration_enabled',v_config.integration_enabled,
    'execution_enabled',v_config.execution_enabled,
    'connection_status',v_config.connection_status,
    'last_health_check_at',v_config.last_health_check_at,
    'last_balance_check_at',v_config.last_balance_check_at
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.baran_admin_homscard_execution_snapshot() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.baran_admin_homscard_execution_snapshot() TO service_role;

CREATE OR REPLACE FUNCTION public.baran_admin_set_homscard_execution(
  p_enabled boolean,
  p_actor_id uuid,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_supplier_id uuid;
  v_config private.baran_supplier_api_configs%rowtype;
  v_balance private.baran_supplier_balance_snapshots%rowtype;
  v_reason text := btrim(coalesce(p_reason,''));
BEGIN
  IF coalesce(auth.jwt()->>'role','') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING errcode='42501';
  END IF;
  IF p_enabled IS NULL THEN
    RAISE EXCEPTION 'A boolean execution state is required' USING errcode='22023';
  END IF;
  IF p_actor_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.admin_users WHERE user_id=p_actor_id
  ) THEN
    RAISE EXCEPTION 'Administrator access required' USING errcode='42501';
  END IF;
  IF length(v_reason)<5 OR length(v_reason)>500 THEN
    RAISE EXCEPTION 'A reason of 5-500 characters is required' USING errcode='22023';
  END IF;

  SELECT id INTO v_supplier_id
    FROM public.suppliers
   WHERE lower(name)='homscard' AND is_active=true
   LIMIT 1;
  IF v_supplier_id IS NULL THEN
    RAISE EXCEPTION 'HomsCard supplier is missing or inactive' USING errcode='55000';
  END IF;

  -- Shared global lock order: supplier config first, before product/control rows.
  SELECT * INTO v_config
    FROM private.baran_supplier_api_configs
   WHERE supplier_id=v_supplier_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'HomsCard API configuration is missing' USING errcode='55000';
  END IF;

  IF p_enabled THEN
    IF NOT v_config.integration_enabled
       OR v_config.adapter_key <> 'homscard'
       OR v_config.api_base_url IS NULL OR v_config.api_base_url NOT LIKE 'https://%'
       OR v_config.auth_secret_name <> 'HOMSCARD_API_TOKEN'
       OR v_config.auth_header_name <> 'api-token'
       OR v_config.create_order_path <> '/order.php'
       OR v_config.order_status_path <> '/check.php'
       OR v_config.connection_status <> 'ready'
       OR v_config.last_health_check_at IS NULL
       OR v_config.last_health_check_at < now()-interval '10 minutes'
       OR v_config.last_balance_check_at IS NULL
       OR v_config.last_balance_check_at < now()-interval '10 minutes'
       OR v_config.last_balance IS NULL
       OR v_config.balance_currency <> 'USD'
       OR v_config.last_balance <= v_config.low_balance_threshold THEN
      RAISE EXCEPTION 'Enable blocked: HomsCard integration, live health, or fresh safe balance is not ready'
        USING errcode='55000';
    END IF;

    SELECT * INTO v_balance
      FROM private.baran_supplier_balance_snapshots
     WHERE supplier_id=v_supplier_id
     ORDER BY checked_at DESC LIMIT 1;
    IF NOT FOUND OR v_balance.status <> 'ok' OR v_balance.currency <> 'USD'
       OR v_balance.balance <= v_balance.threshold
       OR v_balance.checked_at < now()-interval '10 minutes' THEN
      RAISE EXCEPTION 'Enable blocked: a fresh successful HomsCard balance snapshot is required'
        USING errcode='55000';
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM private.baran_supplier_events e
       WHERE e.supplier_id=v_supplier_id AND e.event_type='health_check'
         AND e.created_at >= now()-interval '10 minutes'
         AND e.severity='info' AND (e.details->>'http_status')='200'
    ) THEN
      RAISE EXCEPTION 'Enable blocked: no successful live HomsCard health event in the last 10 minutes'
        USING errcode='55000';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM private.baran_purchase_controls
      WHERE scope='store' AND scope_key='checkout' AND enabled=true)
       OR NOT EXISTS (SELECT 1 FROM private.baran_purchase_controls
      WHERE scope='supplier' AND scope_key='homscard' AND enabled=true) THEN
      RAISE EXCEPTION 'Enable blocked: store checkout and HomsCard supplier purchase controls must already be enabled'
        USING errcode='55000';
    END IF;
  END IF;

  UPDATE private.baran_supplier_api_configs
     SET execution_enabled=p_enabled,updated_by=p_actor_id,updated_at=now()
   WHERE supplier_id=v_supplier_id;

  INSERT INTO private.baran_supplier_events(supplier_id,event_type,severity,message,details)
  VALUES(v_supplier_id,'configuration',CASE WHEN p_enabled THEN 'warning' ELSE 'info' END,
    CASE WHEN p_enabled THEN 'تم تفعيل تنفيذ HomsCard العام بعد فحص الجاهزية'
         ELSE 'تم إيقاف تنفيذ HomsCard العام دون تغيير مفاتيح الألعاب أو المنتجات' END,
    jsonb_build_object('execution_enabled',p_enabled,'reason',v_reason,'actor_id',p_actor_id));

  INSERT INTO public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  VALUES(p_actor_id,CASE WHEN p_enabled THEN 'homscard_execution_enable' ELSE 'homscard_execution_disable' END,
    'supplier',v_supplier_id::text,
    jsonb_build_object('execution_enabled',p_enabled,'reason',v_reason));

  RETURN jsonb_build_object('success',true,'execution_enabled',p_enabled,
    'purchase_controls_changed',false,'reason',v_reason);
END;
$function$;

REVOKE ALL ON FUNCTION public.baran_admin_set_homscard_execution(boolean,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.baran_admin_set_homscard_execution(boolean,uuid,text) TO service_role;


-- Checkout overloads now use the game-aware helper and the common supplier-first lock order.
-- PROPOSAL ONLY — NOT A DEPLOYABLE MIGRATION.
-- Generated from the two live production checkout overloads on 2026-12-20.
-- Do not move into supabase/migrations or apply to production until the
-- exact-source isolated PostgreSQL tests, full regression, and mobile smoke pass.

CREATE OR REPLACE FUNCTION public.baran_create_homscard_selected_order(p_user_id uuid, p_product_code text, p_quantity integer, p_payment_currency text, p_player_id text, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_product public.products%rowtype;
  v_supplier_id uuid;
  v_mapping public.supplier_products%rowtype;
  v_audit record;
  v_config private.baran_supplier_api_configs%rowtype;
  v_existing public.orders%rowtype;
  v_order public.orders%rowtype;
  v_player text := nullif(btrim(coalesce(p_player_id,'')),'');
  v_params jsonb;
  v_input jsonb;
  v_product_type text;
  v_min integer;
  v_max integer;
  v_cost numeric;
  v_markup numeric;
  v_rate numeric;
  v_expected_sale numeric;
  v_sale_unit numeric;
  v_amount numeric;
  v_balance numeric;
  v_prepare jsonb;
  v_attempt_id uuid;
  v_supplier_uuid uuid;
  v_supplier_sku text;
  v_transaction_id uuid;
  v_scope record;
  v_game_scope text;
  v_product_id uuid;
BEGIN
  IF p_user_id IS NULL OR p_request_id IS NULL
     OR p_product_code IS NULL OR p_product_code !~ '^[A-Z0-9_]{3,100}$'
     OR p_quantity IS NULL OR p_quantity<1 OR p_quantity>100000000
     OR p_payment_currency IS NULL OR p_payment_currency NOT IN ('USD','SYP')
     OR v_player IS NULL OR length(v_player)<2 OR length(v_player)>100 THEN
    RAISE EXCEPTION 'بيانات الطلب غير صالحة' USING errcode='22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text||':'||p_request_id::text,0));

  SELECT * INTO v_existing
    FROM public.orders
   WHERE user_id=p_user_id AND client_request_id=p_request_id
   FOR UPDATE;
  IF FOUND THEN
    IF v_existing.product_code<>p_product_code OR v_existing.quantity<>p_quantity
       OR v_existing.payment_currency<>p_payment_currency
       OR coalesce(v_existing.player_id,'')<>v_player THEN
      RAISE EXCEPTION 'معرّف الطلب مستخدم لطلب مختلف.' USING errcode='22023';
    END IF;
    SELECT a.id,a.supplier_order_uuid,sp.supplier_sku
      INTO v_attempt_id,v_supplier_uuid,v_supplier_sku
      FROM private.baran_supplier_order_attempts a
      JOIN public.order_fulfillment f ON f.order_id=a.order_id
      JOIN public.supplier_products sp ON sp.product_id=(
        SELECT p.id FROM public.products p WHERE p.product_code=v_existing.product_code
      ) AND sp.supplier_id=f.supplier_id AND sp.is_preferred=true
     WHERE a.order_id=v_existing.id
     ORDER BY a.attempt_number DESC LIMIT 1;
    IF v_attempt_id IS NULL OR v_supplier_uuid IS NULL OR v_supplier_sku IS NULL THEN
      RAISE EXCEPTION 'محاولة المورد السابقة غير مكتملة؛ أوقفنا التكرار للمراجعة' USING errcode='55000';
    END IF;
    RETURN jsonb_build_object('success',true,'duplicate',true,'order_id',v_existing.id,
      'status',v_existing.status,'supplier_order_uuid',v_supplier_uuid,
      'supplier_sku',v_supplier_sku,'quantity',v_existing.quantity);
  END IF;

  -- Global lock order: supplier config -> supplier mapping -> product -> purchase controls.
  -- This matches the Free Fire launch/stop path (config -> products -> controls)
  -- and the HomsCard cost-sync trigger (mapping -> product).

  SELECT s.id INTO v_supplier_id
    FROM public.suppliers s
   WHERE lower(s.name)='homscard' AND s.is_active=true
   LIMIT 1;
  IF v_supplier_id IS NULL THEN
    RAISE EXCEPTION 'مورد HomsCard غير مفعّل' USING errcode='55000';
  END IF;

  SELECT * INTO v_config
    FROM private.baran_supplier_api_configs c
   WHERE c.supplier_id=v_supplier_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'إعدادات تنفيذ HomsCard غير موجودة' USING errcode='55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.suppliers s WHERE s.id=v_supplier_id AND s.is_active=true) THEN
    RAISE EXCEPTION 'مورد HomsCard غير مفعّل' USING errcode='55000';
  END IF;

  -- Resolve the product identifier without a row lock; acquire the mapping
  -- lock before the product lock to serialize safely with the cost-sync trigger.
  SELECT p.id INTO v_product_id
    FROM public.products p
   WHERE p.product_code=p_product_code
     AND p.is_active=true
     AND p.catalog_visible=true
     AND p.category IN ('game','app','ai','vpn','gift_card','subscription','wallet','telecom')
     AND p.catalog_group IN ('homscard_fixed','homscard_variable')
     AND p.price_usd>0 AND p.price_syp>0;
  IF v_product_id IS NULL THEN
    RAISE EXCEPTION 'المنتج غير معتمد أو غير ظاهر للبيع حالياً' USING errcode='55000';
  END IF;

  SELECT * INTO v_mapping
    FROM public.supplier_products sp
   WHERE sp.supplier_id=v_supplier_id AND sp.product_id=v_product_id
     AND sp.is_preferred=true AND sp.currency='USD' AND sp.unit_cost>0
   FOR SHARE;
  IF NOT FOUND OR v_mapping.supplier_sku !~ '^[0-9]{1,10}$' THEN
    RAISE EXCEPTION 'ربط المورد أو رمز SKU غير صالح' USING errcode='55000';
  END IF;

  SELECT * INTO v_product
    FROM public.products p
   WHERE p.id=v_product_id
     AND p.product_code=p_product_code
     AND p.is_active=true
     AND p.catalog_visible=true
     AND p.category IN ('game','app','ai','vpn','gift_card','subscription','wallet','telecom')
     AND p.catalog_group IN ('homscard_fixed','homscard_variable')
     AND p.price_usd>0 AND p.price_syp>0
   FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'المنتج غير معتمد أو غير ظاهر للبيع حالياً' USING errcode='55000';
  END IF;

  -- Game scope is derived only from BARAN-owned product codes, never supplier-controlled names.
  -- Free Fire memberships 483/484 use HOMSCARD_483 and HOMSCARD_484.
  v_game_scope := CASE
    WHEN v_product.category='game' AND (
      v_product.product_code LIKE 'FREEFIRE_ROBOT_%'
      OR v_product.product_code IN ('HOMSCARD_483','HOMSCARD_484')
      OR lower(v_product.name) ~* '(free[[:space:]]*fire|freefire|فري[[:space:]]*فاير|فريفاير)'
    ) THEN 'freefire'
    WHEN v_product.category='game' AND (
      v_product.product_code LIKE 'PUBG_%' OR lower(v_product.name) ~* '(pubg|ببجي|ببجى)'
    ) THEN 'pubg'
    WHEN v_product.category='game' AND (
      v_product.product_code LIKE 'JAWAKER_%' OR lower(v_product.name) ~* '(jawaker|جواكر)'
    ) THEN 'jawaker'
    ELSE NULL
  END;

  -- Lock game controls in the same global order as the scoped admin stop RPC.
  FOR v_scope IN
    SELECT c.scope,c.scope_key
      FROM private.baran_purchase_controls c
     WHERE (c.scope='store' AND c.scope_key='checkout')
        OR (c.scope='supplier' AND c.scope_key='homscard')
        OR (v_game_scope IS NOT NULL AND c.scope='game' AND c.scope_key=v_game_scope)
        OR (c.scope='product' AND c.scope_key=v_mapping.supplier_sku)
     ORDER BY CASE c.scope
       WHEN 'store' THEN 1
       WHEN 'supplier' THEN 2
       WHEN 'game' THEN 3
       WHEN 'product' THEN 4
       ELSE 5
     END,c.scope_key
     FOR SHARE
  LOOP
    NULL;
  END LOOP;

  IF NOT public.baran_homscard_selected_purchase_allows(v_mapping.supplier_sku) THEN
    RAISE EXCEPTION 'الشراء متوقف: يلزم فتح مفاتيح المتجر والمورد والمنتج المحدد' USING errcode='42501';
  END IF;

  SELECT ai.product_id,ai.product_name,ai.product_data,ai.page_data,ai.updated_at
    INTO v_audit
    FROM public.baran_homscard_audit_items ai
   WHERE ai.product_id=v_mapping.supplier_sku AND ai.page_status='success'
   ORDER BY ai.updated_at DESC LIMIT 1;
  IF NOT FOUND
     OR coalesce((v_audit.product_data->>'available')::boolean,false) IS NOT TRUE
     OR coalesce(v_audit.page_data->>'text','') !~* (CASE WHEN v_product.category='telecom' THEN 'player\s*id|phone|mobile|telephone|رقم\s*الهاتف|رقم\s*الموبايل|رقم\s*الجوال' ELSE 'player\s*id' END) THEN
    RAISE EXCEPTION 'فحص المورد قديم أو المنتج غير متاح أو لا يثبت حقل Player ID' USING errcode='55000';
  END IF;

  v_product_type:=lower(coalesce(v_audit.product_data->>'product_type',''));
  v_params:=CASE WHEN jsonb_typeof(v_audit.product_data->'params')='array'
    THEN v_audit.product_data->'params' ELSE '[]'::jsonb END;
  IF jsonb_array_length(v_params)<>1 OR coalesce(v_params->>0,'') !~* (CASE WHEN v_product.category='telecom' THEN 'player\s*id|phone|mobile|telephone|رقم\s*الهاتف|رقم\s*الموبايل|رقم\s*الجوال' ELSE 'player\s*id' END) THEN
    RAISE EXCEPTION 'هذا المنتج لا يطابق حالياً عقد الشحن المدعوم (حقل Player ID واحد فقط)' USING errcode='55000';
  END IF;

  IF v_product_type='package' THEN
    IF p_quantity<>1 OR v_product.catalog_group<>'homscard_fixed' THEN
      RAISE EXCEPTION 'هذه باقة ثابتة والكمية الصحيحة لها 1' USING errcode='22023';
    END IF;
  ELSIF v_product_type='quantity' THEN
    IF v_product.catalog_group<>'homscard_variable' THEN
      RAISE EXCEPTION 'تصنيف نوع المنتج لا يطابق إعداد الشراء' USING errcode='55000';
    END IF;
    v_min:=nullif(v_audit.product_data#>>'{qty_values,min}','')::integer;
    v_max:=nullif(v_audit.product_data#>>'{qty_values,max}','')::integer;
    IF v_min IS NULL OR v_max IS NULL OR v_min<1 OR v_max<v_min
       OR p_quantity<v_min OR p_quantity>v_max THEN
      RAISE EXCEPTION 'الكمية خارج حدود المورد المحددة' USING errcode='22023';
    END IF;
  ELSE
    RAISE EXCEPTION 'نوع المنتج لدى المورد غير مدعوم للشراء الآلي' USING errcode='55000';
  END IF;

  SELECT nullif(c.product_data->>'price','')::numeric
    INTO v_cost
    FROM public.baran_homscard_catalog_cache c
   WHERE c.product_id=v_mapping.supplier_sku
     AND c.is_present IS TRUE
     AND c.last_seen_at IS NOT NULL
     AND c.last_seen_at >= now()-interval '60 minutes'
     AND coalesce((c.product_data->>'available')::boolean,false) IS TRUE
   ORDER BY c.last_seen_at DESC
   LIMIT 1;
  IF v_cost IS NULL OR v_cost<=0 OR abs(v_cost-v_mapping.unit_cost)>0.000001 THEN
    RAISE EXCEPTION 'تكلفة الربط لا تطابق آخر سعر في كتالوج المورد' USING errcode='55000';
  END IF;

  v_input:=v_mapping.input_schema;
  IF v_input IS NULL OR jsonb_typeof(v_input)<>'array' OR jsonb_array_length(v_input)<>1
     OR (coalesce(v_input->0->>'label','')||' '||coalesce(v_input->0->>'name','')) !~* (CASE WHEN v_product.category='telecom' THEN 'player\s*id|معرف اللاعب|ايدي اللاعب|phone|mobile|telephone|رقم\s*الهاتف|رقم\s*الموبايل|رقم\s*الجوال|معرف الهاتف' ELSE 'player\s*id|معرف اللاعب|ايدي اللاعب' END)
     OR coalesce((v_input->0->>'required')::boolean,false) IS NOT TRUE THEN
    RAISE EXCEPTION 'حقل Player ID في ربط المورد غير معتمد أو غير إلزامي' USING errcode='55000';
  END IF;

  SELECT coalesce(v_product.markup_percent,CASE WHEN v_product.category='telecom' THEN 2 ELSE ss.product_markup_percent END),
         ss.market_exchange_rate*(1+ss.fx_buffer_percent/100)/100
    INTO v_markup,v_rate
    FROM public.store_settings ss WHERE ss.id='main';
  IF v_markup IS NULL OR v_markup<0 OR v_rate IS NULL OR v_rate<=0 THEN
    RAISE EXCEPTION 'إعدادات التسعير غير صالحة' USING errcode='22023';
  END IF;
  v_expected_sale:=CASE WHEN v_product_type='quantity' OR v_product.category='telecom'
    THEN round(v_mapping.unit_cost*(1+v_markup/100),8)
    ELSE round(v_mapping.unit_cost*(1+v_markup/100),2) END;
  IF v_product.price_usd+0.00000001<v_expected_sale
     OR v_product.price_syp+0.001<round(v_expected_sale*v_rate,2) THEN
    RAISE EXCEPTION 'سعر البيع أقل من تكلفة المورد والهامش واحتياط الصرف؛ أوقفنا الطلب قبل الخصم' USING errcode='55000';
  END IF;
  IF v_product.category='telecom' AND (
       abs(v_markup-2)>0.000001 OR abs(v_product.price_usd-v_expected_sale)>0.0000001
     ) THEN
    RAISE EXCEPTION 'منتجات الاتصالات يجب أن تبقى على هامش 2%% محسوب بدقة قبل الشراء' USING errcode='55000';
  END IF;
  v_sale_unit:=greatest(v_product.price_usd,v_expected_sale);

  IF NOT v_config.integration_enabled OR NOT v_config.execution_enabled
     OR v_config.connection_status<>'ready'
     OR v_config.create_order_path<>'/order.php'
     OR v_config.order_status_path<>'/check.php'
     OR v_config.auth_secret_name IS NULL THEN
    RAISE EXCEPTION 'تنفيذ HomsCard غير مفعّل أو غير جاهز؛ لم يتم إنشاء طلب أو خصم رصيد' USING errcode='55000';
  END IF;

  INSERT INTO public.wallets(user_id,balance_usd,balance_syp)
  VALUES(p_user_id,0,0) ON CONFLICT(user_id) DO NOTHING;

  INSERT INTO public.orders(
    user_id,product_code,player_id,quantity,payment_currency,client_request_id
  ) VALUES(p_user_id,p_product_code,v_player,p_quantity,p_payment_currency,p_request_id)
  RETURNING * INTO v_order;

  v_amount:=CASE WHEN p_payment_currency='USD' THEN v_order.total_price_usd ELSE v_order.total_price_syp END;
  SELECT CASE WHEN p_payment_currency='USD' THEN w.balance_usd ELSE w.balance_syp END
    INTO v_balance FROM public.wallets w WHERE w.user_id=p_user_id FOR UPDATE;
  IF v_amount IS NULL OR v_amount<=0 OR v_balance IS NULL OR v_balance<v_amount THEN
    RAISE EXCEPTION 'رصيد محفظتك غير كافٍ لإتمام الطلب';
  END IF;

  UPDATE public.wallets SET
    balance_usd=CASE WHEN p_payment_currency='USD' THEN balance_usd-v_amount ELSE balance_usd END,
    balance_syp=CASE WHEN p_payment_currency='SYP' THEN balance_syp-v_amount ELSE balance_syp END
   WHERE user_id=p_user_id;

  INSERT INTO public.wallet_transactions(user_id,amount,currency,transaction_type,description,order_id)
  VALUES(p_user_id,v_amount,p_payment_currency,'order_payment',
    'دفع منتج HomsCard محدد #'||left(v_order.id::text,8),v_order.id)
  RETURNING id INTO v_transaction_id;

  INSERT INTO public.order_fulfillment(order_id,supplier_status,dispatch_state)
  VALUES(v_order.id,'not_sent','not_queued') ON CONFLICT(order_id) DO NOTHING;

  v_prepare:=public.baran_supplier_prepare_order(v_order.id);
  IF nullif(v_prepare->>'supplier_id','')::uuid IS DISTINCT FROM v_supplier_id THEN
    RAISE EXCEPTION 'اختيار المورد داخل مسار التجهيز لا يطابق HomsCard؛ ألغينا الطلب والخصم';
  END IF;
  IF coalesce((v_prepare->>'queued')::boolean,false) IS NOT TRUE THEN
    RAISE EXCEPTION 'تعذر تجهيز الطلب لدى HomsCard: %',coalesce(v_prepare->>'message','unknown');
  END IF;

  v_attempt_id:=nullif(v_prepare->>'attempt_id','')::uuid;
  SELECT a.supplier_order_uuid INTO v_supplier_uuid
    FROM private.baran_supplier_order_attempts a WHERE a.id=v_attempt_id;
  IF v_attempt_id IS NULL OR v_supplier_uuid IS NULL THEN
    RAISE EXCEPTION 'تعذر إنشاء محاولة مورد أو UUID صالح؛ ألغينا الطلب والخصم' USING errcode='55000';
  END IF;

  UPDATE public.order_fulfillment SET supplier_order_uuid=v_supplier_uuid,updated_at=now()
   WHERE order_id=v_order.id;

  RETURN jsonb_build_object('success',true,'duplicate',false,'order_id',v_order.id,
    'status','awaiting_supplier','amount_charged',v_amount,'payment_currency',p_payment_currency,
    'supplier_order_uuid',v_supplier_uuid,'supplier_sku',v_mapping.supplier_sku,
    'attempt_id',v_attempt_id,'quantity',p_quantity,'product_name',v_product.name,
    'wallet_transaction_id',v_transaction_id);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.baran_create_homscard_selected_order(p_user_id uuid, p_product_code text, p_quantity integer, p_payment_currency text, p_player_id text, p_request_id uuid, p_verified_supplier_unit_cost numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_product public.products%rowtype;
  v_supplier_id uuid;
  v_mapping public.supplier_products%rowtype;
  v_audit record;
  v_config private.baran_supplier_api_configs%rowtype;
  v_existing public.orders%rowtype;
  v_order public.orders%rowtype;
  v_player text := nullif(btrim(coalesce(p_player_id,'')),'');
  v_params jsonb;
  v_input jsonb;
  v_product_type text;
  v_min integer;
  v_max integer;
  v_cost numeric;
  v_markup numeric;
  v_rate numeric;
  v_expected_sale numeric;
  v_sale_unit numeric;
  v_amount numeric;
  v_balance numeric;
  v_prepare jsonb;
  v_attempt_id uuid;
  v_supplier_uuid uuid;
  v_supplier_sku text;
  v_transaction_id uuid;
  v_scope record;
  v_game_scope text;
  v_product_id uuid;
BEGIN
  IF p_user_id IS NULL OR p_request_id IS NULL
     OR p_product_code IS NULL OR p_product_code !~ '^[A-Z0-9_]{3,100}$'
     OR p_quantity IS NULL OR p_quantity<1 OR p_quantity>100000000
     OR p_payment_currency IS NULL OR p_payment_currency NOT IN ('USD','SYP')
     OR v_player IS NULL OR length(v_player)<2 OR length(v_player)>100 THEN
    RAISE EXCEPTION 'بيانات الطلب غير صالحة' USING errcode='22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text||':'||p_request_id::text,0));

  SELECT * INTO v_existing
    FROM public.orders
   WHERE user_id=p_user_id AND client_request_id=p_request_id
   FOR UPDATE;
  IF FOUND THEN
    IF v_existing.product_code<>p_product_code OR v_existing.quantity<>p_quantity
       OR v_existing.payment_currency<>p_payment_currency
       OR coalesce(v_existing.player_id,'')<>v_player THEN
      RAISE EXCEPTION 'معرّف الطلب مستخدم لطلب مختلف.' USING errcode='22023';
    END IF;
    SELECT a.id,a.supplier_order_uuid,sp.supplier_sku
      INTO v_attempt_id,v_supplier_uuid,v_supplier_sku
      FROM private.baran_supplier_order_attempts a
      JOIN public.order_fulfillment f ON f.order_id=a.order_id
      JOIN public.supplier_products sp ON sp.product_id=(
        SELECT p.id FROM public.products p WHERE p.product_code=v_existing.product_code
      ) AND sp.supplier_id=f.supplier_id AND sp.is_preferred=true
     WHERE a.order_id=v_existing.id
     ORDER BY a.attempt_number DESC LIMIT 1;
    IF v_attempt_id IS NULL OR v_supplier_uuid IS NULL OR v_supplier_sku IS NULL THEN
      RAISE EXCEPTION 'محاولة المورد السابقة غير مكتملة؛ أوقفنا التكرار للمراجعة' USING errcode='55000';
    END IF;
    RETURN jsonb_build_object('success',true,'duplicate',true,'order_id',v_existing.id,
      'status',v_existing.status,'supplier_order_uuid',v_supplier_uuid,
      'supplier_sku',v_supplier_sku,'quantity',v_existing.quantity);
  END IF;

  -- Global lock order: supplier config -> supplier mapping -> product -> purchase controls.
  -- This matches the Free Fire launch/stop path (config -> products -> controls)
  -- and the HomsCard cost-sync trigger (mapping -> product).

  SELECT s.id INTO v_supplier_id
    FROM public.suppliers s
   WHERE lower(s.name)='homscard' AND s.is_active=true
   LIMIT 1;
  IF v_supplier_id IS NULL THEN
    RAISE EXCEPTION 'مورد HomsCard غير مفعّل' USING errcode='55000';
  END IF;

  SELECT * INTO v_config
    FROM private.baran_supplier_api_configs c
   WHERE c.supplier_id=v_supplier_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'إعدادات تنفيذ HomsCard غير موجودة' USING errcode='55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.suppliers s WHERE s.id=v_supplier_id AND s.is_active=true) THEN
    RAISE EXCEPTION 'مورد HomsCard غير مفعّل' USING errcode='55000';
  END IF;

  -- Resolve the product identifier without a row lock; acquire the mapping
  -- lock before the product lock to serialize safely with the cost-sync trigger.
  SELECT p.id INTO v_product_id
    FROM public.products p
   WHERE p.product_code=p_product_code
     AND p.is_active=true
     AND p.catalog_visible=true
     AND p.category IN ('game','app','ai','vpn','gift_card','subscription','wallet','telecom')
     AND p.catalog_group IN ('homscard_fixed','homscard_variable')
     AND p.price_usd>0 AND p.price_syp>0;
  IF v_product_id IS NULL THEN
    RAISE EXCEPTION 'المنتج غير معتمد أو غير ظاهر للبيع حالياً' USING errcode='55000';
  END IF;

  SELECT * INTO v_mapping
    FROM public.supplier_products sp
   WHERE sp.supplier_id=v_supplier_id AND sp.product_id=v_product_id
     AND sp.is_preferred=true AND sp.currency='USD' AND sp.unit_cost>0
   FOR SHARE;
  IF NOT FOUND OR v_mapping.supplier_sku !~ '^[0-9]{1,10}$' THEN
    RAISE EXCEPTION 'ربط المورد أو رمز SKU غير صالح' USING errcode='55000';
  END IF;

  SELECT * INTO v_product
    FROM public.products p
   WHERE p.id=v_product_id
     AND p.product_code=p_product_code
     AND p.is_active=true
     AND p.catalog_visible=true
     AND p.category IN ('game','app','ai','vpn','gift_card','subscription','wallet','telecom')
     AND p.catalog_group IN ('homscard_fixed','homscard_variable')
     AND p.price_usd>0 AND p.price_syp>0
   FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'المنتج غير معتمد أو غير ظاهر للبيع حالياً' USING errcode='55000';
  END IF;

  -- Game scope is derived only from BARAN-owned product codes, never supplier-controlled names.
  -- Free Fire memberships 483/484 use HOMSCARD_483 and HOMSCARD_484.
  v_game_scope := CASE
    WHEN v_product.category='game' AND (
      v_product.product_code LIKE 'FREEFIRE_ROBOT_%'
      OR v_product.product_code IN ('HOMSCARD_483','HOMSCARD_484')
    ) THEN 'freefire'
    WHEN v_product.category='game' AND v_product.product_code LIKE 'PUBG_%' THEN 'pubg'
    WHEN v_product.category='game' AND v_product.product_code LIKE 'JAWAKER_%' THEN 'jawaker'
    ELSE NULL
  END;

  -- Lock game controls in the same global order as the scoped admin stop RPC.
  FOR v_scope IN
    SELECT c.scope,c.scope_key
      FROM private.baran_purchase_controls c
     WHERE (c.scope='store' AND c.scope_key='checkout')
        OR (c.scope='supplier' AND c.scope_key='homscard')
        OR (v_game_scope IS NOT NULL AND c.scope='game' AND c.scope_key=v_game_scope)
        OR (c.scope='product' AND c.scope_key=v_mapping.supplier_sku)
     ORDER BY CASE c.scope
       WHEN 'store' THEN 1
       WHEN 'supplier' THEN 2
       WHEN 'game' THEN 3
       WHEN 'product' THEN 4
       ELSE 5
     END,c.scope_key
     FOR SHARE
  LOOP
    NULL;
  END LOOP;

  IF NOT public.baran_homscard_selected_purchase_allows(v_mapping.supplier_sku) THEN
    RAISE EXCEPTION 'الشراء متوقف: يلزم فتح مفاتيح المتجر والمورد والمنتج المحدد' USING errcode='42501';
  END IF;

  SELECT ai.product_id,ai.product_name,ai.product_data,ai.page_data,ai.updated_at
    INTO v_audit
    FROM public.baran_homscard_audit_items ai
   WHERE ai.product_id=v_mapping.supplier_sku AND ai.page_status='success'
   ORDER BY ai.updated_at DESC LIMIT 1;
  IF NOT FOUND
     OR coalesce((v_audit.product_data->>'available')::boolean,false) IS NOT TRUE
     OR coalesce(v_audit.page_data->>'text','') !~* (CASE WHEN v_product.category='telecom' THEN 'player\s*id|phone|mobile|telephone|رقم\s*الهاتف|رقم\s*الموبايل|رقم\s*الجوال' ELSE 'player\s*id' END) THEN
    RAISE EXCEPTION 'فحص المورد قديم أو المنتج غير متاح أو لا يثبت حقل Player ID' USING errcode='55000';
  END IF;

  v_product_type:=lower(coalesce(v_audit.product_data->>'product_type',''));
  v_params:=CASE WHEN jsonb_typeof(v_audit.product_data->'params')='array'
    THEN v_audit.product_data->'params' ELSE '[]'::jsonb END;
  IF jsonb_array_length(v_params)<>1 OR coalesce(v_params->>0,'') !~* (CASE WHEN v_product.category='telecom' THEN 'player\s*id|phone|mobile|telephone|رقم\s*الهاتف|رقم\s*الموبايل|رقم\s*الجوال' ELSE 'player\s*id' END) THEN
    RAISE EXCEPTION 'هذا المنتج لا يطابق حالياً عقد الشحن المدعوم (حقل Player ID واحد فقط)' USING errcode='55000';
  END IF;

  IF v_product_type='package' THEN
    IF p_quantity<>1 OR v_product.catalog_group<>'homscard_fixed' THEN
      RAISE EXCEPTION 'هذه باقة ثابتة والكمية الصحيحة لها 1' USING errcode='22023';
    END IF;
  ELSIF v_product_type='quantity' THEN
    IF v_product.catalog_group<>'homscard_variable' THEN
      RAISE EXCEPTION 'تصنيف نوع المنتج لا يطابق إعداد الشراء' USING errcode='55000';
    END IF;
    v_min:=nullif(v_audit.product_data#>>'{qty_values,min}','')::integer;
    v_max:=nullif(v_audit.product_data#>>'{qty_values,max}','')::integer;
    IF v_min IS NULL OR v_max IS NULL OR v_min<1 OR v_max<v_min
       OR p_quantity<v_min OR p_quantity>v_max THEN
      RAISE EXCEPTION 'الكمية خارج حدود المورد المحددة' USING errcode='22023';
    END IF;
  ELSE
    RAISE EXCEPTION 'نوع المنتج لدى المورد غير مدعوم للشراء الآلي' USING errcode='55000';
  END IF;

  IF p_verified_supplier_unit_cost IS NULL
     OR p_verified_supplier_unit_cost<=0
     OR p_verified_supplier_unit_cost::text IN ('NaN','Infinity','-Infinity') THEN
    RAISE EXCEPTION 'سعر HomsCard المباشر غير صالح' USING errcode='22023';
  END IF;
  v_cost:=p_verified_supplier_unit_cost;

  v_input:=v_mapping.input_schema;
  IF v_input IS NULL OR jsonb_typeof(v_input)<>'array' OR jsonb_array_length(v_input)<>1
     OR (coalesce(v_input->0->>'label','')||' '||coalesce(v_input->0->>'name','')) !~* (CASE WHEN v_product.category='telecom' THEN 'player\s*id|معرف اللاعب|ايدي اللاعب|phone|mobile|telephone|رقم\s*الهاتف|رقم\s*الموبايل|رقم\s*الجوال|معرف الهاتف' ELSE 'player\s*id|معرف اللاعب|ايدي اللاعب' END)
     OR coalesce((v_input->0->>'required')::boolean,false) IS NOT TRUE THEN
    RAISE EXCEPTION 'حقل Player ID في ربط المورد غير معتمد أو غير إلزامي' USING errcode='55000';
  END IF;

  SELECT coalesce(v_product.markup_percent,CASE WHEN v_product.category='telecom' THEN 2 ELSE ss.product_markup_percent END),
         ss.market_exchange_rate*(1+ss.fx_buffer_percent/100)/100
    INTO v_markup,v_rate
    FROM public.store_settings ss WHERE ss.id='main';
  IF v_markup IS NULL OR v_markup<0 OR v_rate IS NULL OR v_rate<=0 THEN
    RAISE EXCEPTION 'إعدادات التسعير غير صالحة' USING errcode='22023';
  END IF;
  v_expected_sale:=CASE WHEN v_product_type='quantity' OR v_product.category='telecom'
    THEN round(v_cost*(1+v_markup/100),8)
    ELSE round(v_cost*(1+v_markup/100),2) END;
  IF v_product.price_usd+0.00000001<v_expected_sale
     OR v_product.price_syp+0.001<round(v_expected_sale*v_rate,2) THEN
    RAISE EXCEPTION 'سعر البيع أقل من تكلفة المورد والهامش واحتياط الصرف؛ أوقفنا الطلب قبل الخصم' USING errcode='55000';
  END IF;
  IF v_product.category='telecom' AND (
       abs(v_markup-2)>0.000001 OR abs(v_product.price_usd-v_expected_sale)>0.0000001
     ) THEN
    RAISE EXCEPTION 'منتجات الاتصالات يجب أن تبقى على هامش 2%% محسوب بدقة قبل الشراء' USING errcode='55000';
  END IF;
  v_sale_unit:=greatest(v_product.price_usd,v_expected_sale);

  IF NOT v_config.integration_enabled OR NOT v_config.execution_enabled
     OR v_config.connection_status<>'ready'
     OR v_config.create_order_path<>'/order.php'
     OR v_config.order_status_path<>'/check.php'
     OR v_config.auth_secret_name IS NULL THEN
    RAISE EXCEPTION 'تنفيذ HomsCard غير مفعّل أو غير جاهز؛ لم يتم إنشاء طلب أو خصم رصيد' USING errcode='55000';
  END IF;

  INSERT INTO public.wallets(user_id,balance_usd,balance_syp)
  VALUES(p_user_id,0,0) ON CONFLICT(user_id) DO NOTHING;

  INSERT INTO public.orders(
    user_id,product_code,player_id,quantity,payment_currency,client_request_id
  ) VALUES(p_user_id,p_product_code,v_player,p_quantity,p_payment_currency,p_request_id)
  RETURNING * INTO v_order;

  v_amount:=CASE WHEN p_payment_currency='USD' THEN v_order.total_price_usd ELSE v_order.total_price_syp END;
  SELECT CASE WHEN p_payment_currency='USD' THEN w.balance_usd ELSE w.balance_syp END
    INTO v_balance FROM public.wallets w WHERE w.user_id=p_user_id FOR UPDATE;
  IF v_amount IS NULL OR v_amount<=0 OR v_balance IS NULL OR v_balance<v_amount THEN
    RAISE EXCEPTION 'رصيد محفظتك غير كافٍ لإتمام الطلب';
  END IF;

  UPDATE public.wallets SET
    balance_usd=CASE WHEN p_payment_currency='USD' THEN balance_usd-v_amount ELSE balance_usd END,
    balance_syp=CASE WHEN p_payment_currency='SYP' THEN balance_syp-v_amount ELSE balance_syp END
   WHERE user_id=p_user_id;

  INSERT INTO public.wallet_transactions(user_id,amount,currency,transaction_type,description,order_id)
  VALUES(p_user_id,v_amount,p_payment_currency,'order_payment',
    'دفع منتج HomsCard محدد #'||left(v_order.id::text,8),v_order.id)
  RETURNING id INTO v_transaction_id;

  INSERT INTO public.order_fulfillment(order_id,supplier_status,dispatch_state)
  VALUES(v_order.id,'not_sent','not_queued') ON CONFLICT(order_id) DO NOTHING;

  v_prepare:=public.baran_supplier_prepare_order(v_order.id,p_verified_supplier_unit_cost);
  IF nullif(v_prepare->>'supplier_id','')::uuid IS DISTINCT FROM v_supplier_id THEN
    RAISE EXCEPTION 'اختيار المورد داخل مسار التجهيز لا يطابق HomsCard؛ ألغينا الطلب والخصم';
  END IF;
  IF coalesce((v_prepare->>'queued')::boolean,false) IS NOT TRUE THEN
    RAISE EXCEPTION 'تعذر تجهيز الطلب لدى HomsCard: %',coalesce(v_prepare->>'message','unknown');
  END IF;

  v_attempt_id:=nullif(v_prepare->>'attempt_id','')::uuid;
  SELECT a.supplier_order_uuid INTO v_supplier_uuid
    FROM private.baran_supplier_order_attempts a WHERE a.id=v_attempt_id;
  IF v_attempt_id IS NULL OR v_supplier_uuid IS NULL THEN
    RAISE EXCEPTION 'تعذر إنشاء محاولة مورد أو UUID صالح؛ ألغينا الطلب والخصم' USING errcode='55000';
  END IF;

  UPDATE public.order_fulfillment SET supplier_order_uuid=v_supplier_uuid,updated_at=now()
   WHERE order_id=v_order.id;

  RETURN jsonb_build_object('success',true,'duplicate',false,'order_id',v_order.id,
    'status','awaiting_supplier','amount_charged',v_amount,'payment_currency',p_payment_currency,
    'supplier_order_uuid',v_supplier_uuid,'supplier_sku',v_mapping.supplier_sku,
    'attempt_id',v_attempt_id,'quantity',p_quantity,'product_name',v_product.name,
    'wallet_transaction_id',v_transaction_id);
END;
$function$
;

-- Intentionally preserves existing function signatures, security-definer
-- settings, search_path, return shape, wallet/order logic, supplier prep
-- overload selection, cost checks, and existing grants.

-- Preserve the production service-role-only RPC boundary explicitly in the candidate.
REVOKE ALL ON FUNCTION public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid)
  TO service_role;

REVOKE ALL ON FUNCTION public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric)
  TO service_role;

