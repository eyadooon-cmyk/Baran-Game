-- Launch only the five current HomsCard Free Fire diamond SKUs.
-- Legacy SKUs and the existing weekly/monthly memberships are deliberately untouched.
INSERT INTO private.baran_purchase_controls(scope,scope_key,enabled,note)
SELECT 'product', sku, false, 'Free Fire new HomsCard SKU — closed until direct supplier audit and pricing pass'
FROM (VALUES ('1621'),('1622'),('1623'),('1624'),('1625')) AS x(sku)
ON CONFLICT (scope,scope_key) DO NOTHING;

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
  v_old boolean;
  v_sku text;
  v_reason text := btrim(coalesce(p_reason,''));
  v_markup numeric;
  v_rate numeric;
  v_buffer numeric;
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
    ) OR NOT EXISTS (
      SELECT 1 FROM private.baran_purchase_controls
      WHERE scope='game' AND scope_key='freefire' AND enabled=true
    ) THEN
      RAISE EXCEPTION 'Launch blocked: store, HomsCard, and Free Fire controls must already be enabled independently'
        USING errcode='55000';
    END IF;

    -- The existing automatic supplier poll is the source of balance readiness.
    -- It runs every five minutes; allow two cycles for scheduler jitter.
    -- Do not require a separate manual health probe or create another schedule.
    IF NOT v_config.integration_enabled
       OR NOT v_config.execution_enabled
       OR v_config.adapter_key <> 'homscard'
       OR v_config.auth_secret_name <> 'HOMSCARD_API_TOKEN'
       OR v_config.connection_status <> 'ready'
       OR v_config.last_balance_check_at IS NULL
       OR v_config.last_balance_check_at < now()-interval '10 minutes'
       OR v_config.last_balance IS NULL
       OR v_config.balance_currency <> 'USD' THEN
      RAISE EXCEPTION 'Launch blocked: HomsCard integration or automatic balance poll is not ready'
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
      RAISE EXCEPTION 'Launch blocked: latest automatic HomsCard balance snapshot is not fresh and safely above threshold'
        USING errcode='55000';
    END IF;

    SELECT
      coalesce(nullif(ss.product_markup_percent,0),4),
      ss.market_exchange_rate,
      ss.fx_buffer_percent
    INTO v_markup,v_rate,v_buffer
    FROM public.store_settings ss
    WHERE ss.id='main';
    IF v_markup <= 0 OR v_rate <= 0 OR v_buffer < 0 THEN
      RAISE EXCEPTION 'Launch blocked: store pricing settings are invalid'
        USING errcode='55000';
    END IF;

    WITH approved(sku,product_code) AS (
      VALUES
        ('1621','HOMSCARD_1621'),
        ('1622','HOMSCARD_1622'),
        ('1623','HOMSCARD_1623'),
        ('1624','HOMSCARD_1624'),
        ('1625','HOMSCARD_1625')
    ), latest_audit AS (
      SELECT DISTINCT ON (ai.product_id)
        ai.product_id,ai.page_status,ai.updated_at,ai.product_data,ai.page_data
      FROM public.baran_homscard_audit_items ai
      WHERE ai.product_id IN ('1621','1622','1623','1624','1625')
      ORDER BY ai.product_id,ai.updated_at DESC
    )
    SELECT count(*) INTO v_verified_count
    FROM approved a
    JOIN latest_audit la ON la.product_id=a.sku
    JOIN public.supplier_products sp
      ON sp.supplier_id=v_supplier_id AND sp.supplier_sku=a.sku
    JOIN public.products p ON p.id=sp.product_id AND p.product_code=a.product_code
    WHERE la.page_status='success'
      AND la.updated_at >= now()-interval '30 minutes'
      AND la.product_data->>'product_type'='package'
      AND coalesce((la.product_data->>'available')::boolean,false)=true
      AND coalesce((la.product_data->>'price')::numeric,0)>0
      AND jsonb_typeof(la.product_data->'params')='array'
      AND jsonb_array_length(la.product_data->'params')=1
      AND EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(la.product_data->'params') x
        WHERE x ILIKE '%player id%'
      )
      AND coalesce(la.page_data->>'text','') ILIKE '%player id%'
      AND coalesce(la.page_data->>'text','') !~* '(كود جاهز|رمز شحن جاهز|قسيمة تسليم|تنفيذ يدوي|معالجة يدوية|manual[[:space:]]+(delivery|fulfillment)|redeem(able)?[[:space:]]+code)'
      AND p.category='game'
      AND p.catalog_group IN ('homscard_imported','homscard_fixed')
      AND sp.currency='USD'
      AND sp.unit_cost>0;

    IF v_verified_count <> 5 THEN
      RAISE EXCEPTION 'Launch blocked: all five new diamond SKUs need a fresh direct supplier/page audit and Player ID-only package delivery; verified %/5',
        v_verified_count USING errcode='55000';
    END IF;

    -- Promote only the five exact new SKU mappings after their latest direct audit.
    WITH latest_audit AS (
      SELECT DISTINCT ON (ai.product_id)
        ai.product_id,ai.product_data
      FROM public.baran_homscard_audit_items ai
      WHERE ai.product_id IN ('1621','1622','1623','1624','1625')
        AND ai.page_status='success'
        AND ai.updated_at >= now()-interval '30 minutes'
      ORDER BY ai.product_id,ai.updated_at DESC
    )
    UPDATE public.supplier_products sp
    SET unit_cost=(la.product_data->>'price')::numeric,
        currency='USD',
        is_preferred=true,
        input_schema=jsonb_build_array(jsonb_build_object(
          'name','player_id','type','text','label','Player ID',
          'required',true,'min_length',2,'max_length',100
        )),
        updated_at=now()
    FROM latest_audit la
    WHERE sp.supplier_id=v_supplier_id
      AND sp.supplier_sku=la.product_id;

    UPDATE public.products p
    SET markup_percent=v_markup,
        price_usd=greatest(
          coalesce(p.price_usd,0),
          round(sp.unit_cost*(1+v_markup/100),2)
        ),
        price_syp=greatest(
          coalesce(p.price_syp,0),
          round(
            greatest(coalesce(p.price_usd,0),round(sp.unit_cost*(1+v_markup/100),2))
            * v_rate*(1+v_buffer/100)/100,2
          )
        ),
        catalog_group='homscard_fixed',
        catalog_visible=true,
        is_active=true,
        updated_at=now()
    FROM public.supplier_products sp
    WHERE sp.supplier_id=v_supplier_id
      AND sp.supplier_sku IN ('1621','1622','1623','1624','1625')
      AND p.id=sp.product_id
      AND p.product_code='HOMSCARD_'||sp.supplier_sku;

    UPDATE private.baran_purchase_controls
    SET enabled=true,note=v_reason,updated_by=p_actor_id,updated_at=now()
    WHERE scope='product' AND scope_key IN ('1621','1622','1623','1624','1625');
  ELSE
    UPDATE public.products p
    SET is_active=false,catalog_visible=false,updated_at=now()
    FROM public.supplier_products sp
    WHERE sp.supplier_id=v_supplier_id
      AND sp.supplier_sku IN ('1621','1622','1623','1624','1625')
      AND p.id=sp.product_id
      AND p.product_code='HOMSCARD_'||sp.supplier_sku;

    UPDATE private.baran_purchase_controls
    SET enabled=false,note=v_reason,updated_by=p_actor_id,updated_at=now()
    WHERE scope='product' AND scope_key IN ('1621','1622','1623','1624','1625');
  END IF;

  FOR v_sku IN SELECT unnest(ARRAY['1621','1622','1623','1624','1625']) LOOP
    SELECT enabled INTO v_old
    FROM private.baran_purchase_controls
    WHERE scope='product' AND scope_key=v_sku;
    IF FOUND AND v_old IS DISTINCT FROM p_enabled THEN
      INSERT INTO private.baran_purchase_control_events(
        scope,scope_key,old_enabled,new_enabled,reason,actor_id
      ) VALUES ('product',v_sku,v_old,p_enabled,v_reason,p_actor_id);
    END IF;
  END LOOP;

  INSERT INTO private.baran_supplier_events(
    supplier_id,event_type,severity,message,details
  ) VALUES (
    v_supplier_id,'configuration',
    CASE WHEN p_enabled THEN 'warning' ELSE 'info' END,
    CASE WHEN p_enabled
      THEN 'تم اعتماد باقات جواهر Free Fire الخمس الجديدة بعد التحقق من HomsCard'
      ELSE 'تم إيقاف باقات جواهر Free Fire الخمس الجديدة فقط'
    END,
    jsonb_build_object(
      'enabled',p_enabled,'reason',v_reason,'actor_id',p_actor_id,
      'verified_products',CASE WHEN p_enabled THEN 5 ELSE 0 END,
      'supplier_execution_changed',false,
      'legacy_skus_changed',false,
      'memberships_changed',false,
      'balance_poll_schedule_changed',false
    )
  );

  INSERT INTO public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  VALUES(
    p_actor_id,
    CASE WHEN p_enabled THEN 'homscard_freefire_new_diamonds_launch' ELSE 'homscard_freefire_new_diamonds_stop' END,
    'supplier',v_supplier_id::text,
    jsonb_build_object(
      'enabled',p_enabled,'reason',v_reason,
      'supplier_skus',jsonb_build_array('1621','1622','1623','1624','1625'),
      'legacy_skus_changed',false,'memberships_changed',false,
      'store_checkout_changed',false,'supplier_execution_changed',false
    )
  );

  RETURN jsonb_build_object(
    'success',true,'enabled',p_enabled,'supplier_execution_enabled',v_config.execution_enabled,
    'freefire_new_diamond_products',5,'legacy_skus_changed',false,
    'memberships_changed',false,'balance_poll_schedule_changed',false,
    'reason',v_reason
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.baran_admin_set_freefire_launch(boolean,uuid,text)
  FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.baran_admin_set_freefire_launch(boolean,uuid,text)
  TO service_role;
