-- Keep the Free Fire launch/stop action isolated from the store, HomsCard supplier,
-- PUBG, and Jawaker controls. Global controls must be managed independently.
CREATE OR REPLACE FUNCTION public.baran_admin_set_freefire_launch(
  p_enabled boolean,
  p_actor_id uuid,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_supplier_id uuid;
  v_config private.baran_supplier_api_configs%rowtype;
  v_balance private.baran_supplier_balance_snapshots%rowtype;
  v_verified_count integer;
  v_scope record;
  v_old boolean;
  v_reason text := btrim(coalesce(p_reason,''));
  v_pubg_enabled boolean := false;
  v_jawaker_enabled boolean := false;
BEGIN
  IF coalesce(auth.jwt()->>'role','') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING errcode='42501';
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

  SELECT * INTO v_config
  FROM private.baran_supplier_api_configs
  WHERE supplier_id=v_supplier_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'HomsCard API configuration is missing' USING errcode='55000';
  END IF;

  IF p_enabled THEN
    IF NOT EXISTS (
      SELECT 1 FROM private.baran_purchase_controls
      WHERE scope='store' AND scope_key='checkout' AND enabled=true
    ) OR NOT EXISTS (
      SELECT 1 FROM private.baran_purchase_controls
      WHERE scope='supplier' AND scope_key='homscard' AND enabled=true
    ) THEN
      RAISE EXCEPTION 'Launch blocked: enable the store and HomsCard supplier controls independently first'
        USING errcode='55000';
    END IF;

    IF NOT v_config.integration_enabled
       OR NOT v_config.execution_enabled
       OR v_config.adapter_key <> 'homscard'
       OR v_config.auth_secret_name <> 'HOMSCARD_API_TOKEN'
       OR v_config.connection_status <> 'ready'
       OR v_config.last_health_check_at IS NULL
       OR v_config.last_health_check_at < now()-interval '10 minutes'
       OR v_config.last_balance_check_at IS NULL
       OR v_config.last_balance_check_at < now()-interval '10 minutes'
       OR v_config.last_balance IS NULL
       OR v_config.balance_currency <> 'USD' THEN
      RAISE EXCEPTION 'Launch blocked: HomsCard integration, execution, health check, or balance check is not ready'
        USING errcode='55000';
    END IF;

    SELECT * INTO v_balance
    FROM private.baran_supplier_balance_snapshots
    WHERE supplier_id=v_supplier_id
    ORDER BY checked_at DESC
    LIMIT 1;
    IF NOT FOUND
       OR v_balance.status <> 'ok'
       OR v_balance.currency <> 'USD'
       OR v_balance.balance <= greatest(
         coalesce(v_config.low_balance_threshold,0),
         coalesce(v_balance.threshold,0)
       )
       OR v_balance.checked_at < now()-interval '10 minutes'
       OR v_config.last_balance <= greatest(
         coalesce(v_config.low_balance_threshold,0),
         coalesce(v_balance.threshold,0)
       ) THEN
      RAISE EXCEPTION 'Launch blocked: a fresh successful HomsCard balance above the recorded threshold is required'
        USING errcode='55000';
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM private.baran_supplier_events e
      WHERE e.supplier_id=v_supplier_id
        AND e.event_type='health_check'
        AND e.created_at >= now()-interval '10 minutes'
        AND e.severity='info'
        AND (e.details->>'http_status')='200'
    ) THEN
      RAISE EXCEPTION 'Launch blocked: no successful live HomsCard health event in the last 10 minutes'
        USING errcode='55000';
    END IF;

    WITH approved(sku,product_code) AS (
      VALUES
        ('95','FREEFIRE_ROBOT_110'),
        ('96','FREEFIRE_ROBOT_210'),
        ('92','FREEFIRE_ROBOT_583'),
        ('93','FREEFIRE_ROBOT_1188'),
        ('94','FREEFIRE_ROBOT_2420'),
        ('483','HOMSCARD_483'),
        ('484','HOMSCARD_484')
    ), latest_audit AS (
      SELECT DISTINCT ON (ai.product_id)
        ai.product_id,ai.page_status,ai.updated_at,ai.product_data,ai.page_data
      FROM public.baran_homscard_audit_items ai
      WHERE ai.product_id IN ('95','96','92','93','94','483','484')
      ORDER BY ai.product_id,ai.updated_at DESC
    )
    SELECT count(*) INTO v_verified_count
    FROM approved a
    JOIN latest_audit la ON la.product_id=a.sku
    JOIN public.supplier_products sp
      ON sp.supplier_id=v_supplier_id AND sp.supplier_sku=a.sku
    JOIN public.products p ON p.id=sp.product_id AND p.product_code=a.product_code
    JOIN public.store_settings ss ON ss.id='main'
    WHERE la.page_status='success'
      AND la.updated_at >= now()-interval '24 hours'
      AND la.product_data->>'product_type'='package'
      AND coalesce((la.product_data->>'available')::boolean,false)=true
      AND la.product_data->>'price' IS NOT NULL
      AND abs((la.product_data->>'price')::numeric-sp.unit_cost)<0.000001
      AND jsonb_typeof(la.product_data->'params')='array'
      AND EXISTS (
        SELECT 1
        FROM jsonb_array_elements_text(la.product_data->'params') x
        WHERE x ILIKE '%player id%'
      )
      AND coalesce(la.page_data->>'text','') ILIKE '%player id%'
      AND sp.is_preferred=true
      AND sp.currency='USD'
      AND sp.unit_cost>0
      AND p.catalog_group='homscard_fixed'
      AND round(sp.unit_cost*(1+coalesce(p.markup_percent,ss.product_markup_percent)/100),2)=p.price_usd
      AND round(p.price_usd*(ss.market_exchange_rate*(1+ss.fx_buffer_percent/100)/100),2)=p.price_syp
      AND ss.product_markup_percent>0
      AND ss.market_exchange_rate>0
      AND ss.fx_buffer_percent>=0;

    IF v_verified_count <> 7 THEN
      RAISE EXCEPTION 'Launch blocked: all seven Free Fire packages and memberships must pass fresh audit, mapping, Player ID, availability, and price checks; verified %/7',
        v_verified_count USING errcode='55000';
    END IF;

    UPDATE public.products
    SET is_active=true,catalog_visible=true,updated_at=now()
    WHERE product_code IN (
      'FREEFIRE_ROBOT_110','FREEFIRE_ROBOT_210','FREEFIRE_ROBOT_583',
      'FREEFIRE_ROBOT_1188','FREEFIRE_ROBOT_2420','HOMSCARD_483','HOMSCARD_484'
    )
      AND catalog_group='homscard_fixed';
  ELSE
    UPDATE public.products
    SET is_active=false,catalog_visible=false,updated_at=now()
    WHERE product_code IN (
      'FREEFIRE_ROBOT_110','FREEFIRE_ROBOT_210','FREEFIRE_ROBOT_583',
      'FREEFIRE_ROBOT_1188','FREEFIRE_ROBOT_2420','HOMSCARD_483','HOMSCARD_484'
    );
  END IF;

  FOR v_scope IN
    SELECT * FROM (VALUES
      ('game','freefire'),
      ('product','95'),('product','96'),('product','92'),
      ('product','93'),('product','94'),('product','483'),('product','484')
    ) AS x(scope,scope_key)
  LOOP
    SELECT enabled INTO v_old
    FROM private.baran_purchase_controls
    WHERE scope=v_scope.scope AND scope_key=v_scope.scope_key
    FOR UPDATE;

    UPDATE private.baran_purchase_controls
    SET enabled=p_enabled,
        note=v_reason,
        updated_by=p_actor_id,
        updated_at=now()
    WHERE scope=v_scope.scope AND scope_key=v_scope.scope_key;

    IF FOUND AND v_old IS DISTINCT FROM p_enabled THEN
      INSERT INTO private.baran_purchase_control_events(
        scope,scope_key,old_enabled,new_enabled,reason,actor_id
      ) VALUES (
        v_scope.scope,v_scope.scope_key,v_old,p_enabled,v_reason,p_actor_id
      );
    END IF;
  END LOOP;

  SELECT coalesce(bool_or(enabled),false) INTO v_pubg_enabled
  FROM private.baran_purchase_controls
  WHERE scope='game' AND scope_key='pubg';
  SELECT coalesce(bool_or(enabled),false) INTO v_jawaker_enabled
  FROM private.baran_purchase_controls
  WHERE scope='game' AND scope_key='jawaker';

  INSERT INTO private.baran_supplier_events(supplier_id,event_type,severity,message,details)
  VALUES(
    v_supplier_id,
    'configuration',
    CASE WHEN p_enabled THEN 'warning' ELSE 'info' END,
    CASE WHEN p_enabled
      THEN 'تم اعتماد تشغيل منتجات Free Fire السبعة فقط دون تغيير مفاتيح المتجر أو المورد أو الألعاب الأخرى'
      ELSE 'تم إيقاف منتجات Free Fire السبعة فقط دون إيقاف المورد أو الألعاب الأخرى'
    END,
    jsonb_build_object(
      'enabled',p_enabled,
      'reason',v_reason,
      'actor_id',p_actor_id,
      'verified_products',CASE WHEN p_enabled THEN 7 ELSE 0 END,
      'supplier_execution_enabled',v_config.execution_enabled
    )
  );

  INSERT INTO public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  VALUES(
    p_actor_id,
    CASE WHEN p_enabled THEN 'homscard_freefire_launch' ELSE 'homscard_freefire_stop' END,
    'supplier',
    v_supplier_id::text,
    jsonb_build_object(
      'enabled',p_enabled,
      'reason',v_reason,
      'product_codes',jsonb_build_array(
        'FREEFIRE_ROBOT_110','FREEFIRE_ROBOT_210','FREEFIRE_ROBOT_583',
        'FREEFIRE_ROBOT_1188','FREEFIRE_ROBOT_2420','HOMSCARD_483','HOMSCARD_484'
      ),
      'store_checkout_changed',false,
      'supplier_execution_changed',false,
      'pubg_changed',false,
      'jawaker_changed',false
    )
  );

  RETURN jsonb_build_object(
    'success',true,
    'enabled',p_enabled,
    'supplier_execution_enabled',v_config.execution_enabled,
    'freefire_products',7,
    'pubg_enabled',v_pubg_enabled,
    'jawaker_enabled',v_jawaker_enabled,
    'variable_checkout_enabled',false,
    'reason',v_reason
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.baran_admin_set_freefire_launch(boolean,uuid,text)
  FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.baran_admin_set_freefire_launch(boolean,uuid,text)
  TO service_role;
