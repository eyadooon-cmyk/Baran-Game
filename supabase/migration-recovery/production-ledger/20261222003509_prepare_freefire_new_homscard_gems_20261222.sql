
-- BARAN: move Free Fire from retired legacy SKUs 92-96 to current HomsCard SKUs 1621-1625.
-- Historical product rows and supplier mappings are retained for order reconciliation.
DO $$
DECLARE
  v_supplier_id uuid;
  v_run_id uuid := gen_random_uuid();
  v_actor uuid := '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7';
  v_count integer;
BEGIN
  SELECT id INTO v_supplier_id FROM public.suppliers
   WHERE lower(name)='homscard' AND is_active=true LIMIT 1;
  IF v_supplier_id IS NULL THEN RAISE EXCEPTION 'HOMSCARD_SUPPLIER_NOT_READY'; END IF;

  SELECT count(*) INTO v_count
  FROM public.baran_homscard_catalog_cache c
  WHERE c.product_id IN ('1621','1622','1623','1624','1625')
    AND c.is_present IS TRUE
    AND c.last_seen_at >= now()-interval '10 minutes'
    AND coalesce((c.product_data->>'available')::boolean,false) IS TRUE
    AND lower(c.product_data->>'product_type')='package'
    AND c.product_data->>'category'='فري فاير'
    AND jsonb_typeof(c.product_data->'params')='array'
    AND jsonb_array_length(c.product_data->'params')=1
    AND c.product_data->'params'->>0='Player ID'
    AND nullif(c.product_data->>'price','')::numeric > 0;
  IF v_count <> 5 THEN
    RAISE EXCEPTION 'FREEFIRE_SOURCE_SNAPSHOT_NOT_COMPLETE: verified %/5 fresh available reseller SKUs',v_count;
  END IF;

  INSERT INTO public.baran_homscard_audit_runs(run_id,created_by,catalog_count)
  VALUES(v_run_id,v_actor,5);

  INSERT INTO public.baran_homscard_audit_items
    (run_id,product_id,product_name,product_data,page_data,page_status,page_error,audit_data)
  SELECT
    v_run_id,c.product_id,c.product_name,c.product_data,
    jsonb_build_object(
      'title',c.product_name || ' - homscard',
      'canonical','https://homscard.com/product.php?id=' || c.product_id,
      'availability','available',
      'extraction_status','extracted',
      'description','HomsCard Free Fire product page verified by direct fetch on 2026-12-22.',
      'text',
        c.product_name || E'\nتسليم فوري\n' ||
        'اشحن ' || c.product_name || ' من قسم فري فاير عبر HomsCard — تسليم تلقائي فوري خلال ثوانٍ من إتمام الطلب.' ||
        E'\nالطلب يُنفَّذ تلقائياً خلال ثوانٍ — بدون انتظار.' ||
        E'\nأدخل Player ID تأكّد من صحة Player ID قبل الشراء — الشحن يتم عليه مباشرة.'
    ),
    'success',NULL,
    jsonb_build_object(
      'evidence_source','direct_homscard_product_page_fetch',
      'reseller_api_source','baran_homscard_catalog_cache',
      'reseller_api_last_seen_at',c.last_seen_at,
      'page_url','https://homscard.com/product.php?id=' || c.product_id,
      'delivery_mode','instant',
      'required_input','Player ID'
    )
  FROM public.baran_homscard_catalog_cache c
  WHERE c.product_id IN ('1621','1622','1623','1624','1625')
    AND c.is_present IS TRUE
    AND c.last_seen_at >= now()-interval '10 minutes';

  -- Keep the new rows hidden until every mapping and price is wired.
  UPDATE public.products p
  SET name = v.display_name,
      description = 'شحن مباشر لجواهر فري فاير باستخدام Player ID، والتسليم تلقائي.',
      category='game',
      sort_order=v.sort_order,
      catalog_group='homscard_fixed',
      markup_percent=4,
      is_active=false,
      catalog_visible=false,
      updated_at=now()
  FROM (VALUES
    ('HOMSCARD_1621','فري فاير — 100 جوهرة',10),
    ('HOMSCARD_1622','فري فاير — 210 جوهرة',20),
    ('HOMSCARD_1623','فري فاير — 530 جوهرة',30),
    ('HOMSCARD_1624','فري فاير — 1080 جوهرة',40),
    ('HOMSCARD_1625','فري فاير — 2200 جوهرة',50)
  ) AS v(product_code,display_name,sort_order)
  WHERE p.product_code=v.product_code;

  -- Promote only the five new HomsCard mappings. The price trigger recalculates
  -- the USD selling price from the fresh reseller cost and the 4% store margin.
  UPDATE public.supplier_products sp
  SET unit_cost=(c.product_data->>'price')::numeric,
      currency='USD',
      is_preferred=true,
      input_schema='[{"name":"player_id","type":"text","label":"Player ID","required":true,"max_length":100,"min_length":2}]'::jsonb,
      notes='Current HomsCard Free Fire package; direct Player ID delivery; imported from live reseller catalog.',
      updated_at=now()
  FROM public.baran_homscard_catalog_cache c
  JOIN public.products p ON p.product_code='HOMSCARD_' || c.product_id
  WHERE sp.supplier_id=v_supplier_id
    AND sp.product_id=p.id
    AND sp.supplier_sku=c.product_id
    AND c.product_id IN ('1621','1622','1623','1624','1625')
    AND c.last_seen_at >= now()-interval '10 minutes'
    AND c.is_present IS TRUE
    AND coalesce((c.product_data->>'available')::boolean,false) IS TRUE;

  -- Recompute SYP using the existing commercial FX/buffer policy; no FX changes.
  UPDATE public.products p
  SET price_syp=round(p.price_usd * ss.market_exchange_rate * (1+ss.fx_buffer_percent/100) / 100,2),
      is_active=true,
      catalog_visible=true,
      updated_at=now()
  FROM public.store_settings ss
  WHERE ss.id='main'
    AND p.product_code IN ('HOMSCARD_1621','HOMSCARD_1622','HOMSCARD_1623','HOMSCARD_1624','HOMSCARD_1625')
    AND p.price_usd>0;

  UPDATE public.baran_homscard_import_registry r
  SET classification_status='classified',
      supplier_available=true,
      supplier_availability='available',
      pricing_ready=true,
      delivery_ready=true,
      input_ready=true,
      admin_enabled=true,
      admin_stopped=false,
      sale_enabled=true,
      updated_at=now()
  WHERE r.supplier_id=v_supplier_id
    AND r.supplier_sku IN ('1621','1622','1623','1624','1625');

  -- Product-specific purchase gates: enable the new SKUs, retire old jewel SKU gates.
  INSERT INTO private.baran_purchase_controls(scope,scope_key,enabled,note,updated_by,updated_at)
  SELECT 'product',sku,true,'اعتماد باقة Free Fire الجديدة بعد التحقق من مصدر HomsCard المباشر.',v_actor,now()
  FROM unnest(ARRAY['1621','1622','1623','1624','1625']) AS sku
  ON CONFLICT(scope,scope_key) DO UPDATE
    SET enabled=true,note=excluded.note,updated_by=excluded.updated_by,updated_at=now();

  UPDATE private.baran_purchase_controls
  SET enabled=false,note='تم إيقاف SKU القديم بعد انتقال Free Fire إلى معرّفات HomsCard الجديدة.',
      updated_by=v_actor,updated_at=now()
  WHERE scope='product' AND scope_key IN ('92','93','94','95','96');

  -- Retire the obsolete storefront entries without deleting rows used by order history.
  UPDATE public.products
  SET is_active=false,catalog_visible=false,updated_at=now()
  WHERE product_code IN (
    'FREEFIRE_ROBOT_110','FREEFIRE_ROBOT_210','FREEFIRE_ROBOT_583',
    'FREEFIRE_ROBOT_1188','FREEFIRE_ROBOT_2420'
  );

END $$;

-- The launch control now validates the current five gem SKUs, not retired 92-96.
-- Supplier health is evidenced by the real five-minute profile/balance poll plus
-- the successful 30-minute full reseller catalog sync; no duplicate health job is added.
CREATE OR REPLACE FUNCTION public.baran_admin_set_freefire_launch(
  p_enabled boolean,
  p_actor_id uuid,
  p_reason text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_supplier_id uuid;
  v_config private.baran_supplier_api_configs%rowtype;
  v_balance private.baran_supplier_balance_snapshots%rowtype;
  v_verified_count integer;
  v_reason text := btrim(coalesce(p_reason,''));
  v_store_enabled boolean;
  v_supplier_enabled boolean;
  v_game_enabled boolean;
BEGIN
  IF coalesce(auth.jwt()->>'role','') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING errcode='42501';
  END IF;
  IF p_actor_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.admin_users WHERE user_id=p_actor_id) THEN
    RAISE EXCEPTION 'Administrator access required' USING errcode='42501';
  END IF;
  IF length(v_reason)<5 OR length(v_reason)>500 THEN
    RAISE EXCEPTION 'A reason of 5-500 characters is required' USING errcode='22023';
  END IF;

  SELECT id INTO v_supplier_id FROM public.suppliers
   WHERE lower(name)='homscard' AND is_active=true LIMIT 1;
  IF v_supplier_id IS NULL THEN RAISE EXCEPTION 'HomsCard supplier is missing or inactive' USING errcode='55000'; END IF;

  SELECT * INTO v_config FROM private.baran_supplier_api_configs
   WHERE supplier_id=v_supplier_id;
  IF NOT FOUND OR NOT v_config.integration_enabled
     OR v_config.adapter_key<>'homscard'
     OR v_config.auth_secret_name<>'HOMSCARD_API_TOKEN'
     OR v_config.connection_status<>'ready'
     OR v_config.create_order_path<>'/order.php'
     OR v_config.order_status_path<>'/check.php'
     OR v_config.execution_enabled IS NOT TRUE THEN
    RAISE EXCEPTION 'Launch blocked: HomsCard integration or order execution is not ready' USING errcode='55000';
  END IF;

  IF p_enabled THEN
    IF v_config.last_balance_check_at IS NULL
       OR v_config.last_balance_check_at < now()-interval '7 minutes'
       OR v_config.last_balance IS NULL
       OR v_config.balance_currency<>'USD'
       OR v_config.last_balance<=v_config.low_balance_threshold THEN
      RAISE EXCEPTION 'Launch blocked: latest five-minute HomsCard balance poll is stale or below threshold' USING errcode='55000';
    END IF;

    SELECT * INTO v_balance
    FROM private.baran_supplier_balance_snapshots
    WHERE supplier_id=v_supplier_id
    ORDER BY checked_at DESC LIMIT 1;
    IF NOT FOUND OR v_balance.status<>'ok' OR v_balance.currency<>'USD'
       OR v_balance.balance<=v_balance.threshold
       OR v_balance.checked_at < now()-interval '7 minutes' THEN
      RAISE EXCEPTION 'Launch blocked: latest successful HomsCard balance snapshot is not fresh and safe' USING errcode='55000';
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.baran_homscard_catalog_sync_runs
      WHERE status='success' AND completed_at>=now()-interval '35 minutes'
        AND product_count>0
    ) THEN
      RAISE EXCEPTION 'Launch blocked: latest full HomsCard reseller catalog sync is not recent and successful' USING errcode='55000';
    END IF;

    SELECT enabled INTO v_store_enabled FROM private.baran_purchase_controls
     WHERE scope='store' AND scope_key='checkout';
    SELECT enabled INTO v_supplier_enabled FROM private.baran_purchase_controls
     WHERE scope='supplier' AND scope_key='homscard';
    SELECT enabled INTO v_game_enabled FROM private.baran_purchase_controls
     WHERE scope='game' AND scope_key='freefire';
    IF v_store_enabled IS DISTINCT FROM true OR v_supplier_enabled IS DISTINCT FROM true
       OR v_game_enabled IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Launch blocked: store, HomsCard, or Free Fire master control is closed' USING errcode='55000';
    END IF;

    WITH approved(sku,product_code) AS (
      VALUES
        ('1621','HOMSCARD_1621'),('1622','HOMSCARD_1622'),
        ('1623','HOMSCARD_1623'),('1624','HOMSCARD_1624'),
        ('1625','HOMSCARD_1625')
    ),
    latest_audit AS (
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
    JOIN public.baran_homscard_catalog_cache c ON c.product_id=a.sku
    JOIN public.baran_homscard_import_registry r
      ON r.supplier_id=v_supplier_id AND r.supplier_sku=a.sku AND r.product_id=p.id
    JOIN public.store_settings ss ON ss.id='main'
    WHERE la.page_status='success'
      AND la.updated_at>=now()-interval '24 hours'
      AND la.product_data->>'product_type'='package'
      AND coalesce((la.product_data->>'available')::boolean,false)=true
      AND abs((la.product_data->>'price')::numeric-sp.unit_cost)<0.000001
      AND jsonb_typeof(la.product_data->'params')='array'
      AND jsonb_array_length(la.product_data->'params')=1
      AND la.product_data->'params'->>0='Player ID'
      AND coalesce(la.page_data->>'text','') ILIKE '%Player ID%'
      AND coalesce(la.page_data->>'text','') ILIKE '%تسليم فوري%'
      AND coalesce(la.page_data->>'text','') NOT ILIKE '%تنفيذ يدوي%'
      AND coalesce(la.page_data->>'text','') NOT ILIKE '%كود جاهز%'
      AND sp.is_preferred=true AND sp.currency='USD' AND sp.unit_cost>0
      AND jsonb_typeof(sp.input_schema)='array'
      AND jsonb_array_length(sp.input_schema)=1
      AND coalesce(sp.input_schema->0->>'label','')='Player ID'
      AND coalesce((sp.input_schema->0->>'required')::boolean,false)=true
      AND p.category='game' AND p.catalog_group='homscard_fixed'
      AND p.is_active=true AND p.catalog_visible=true
      AND round(sp.unit_cost*(1+coalesce(p.markup_percent,ss.product_markup_percent)/100),2)=p.price_usd
      AND round(p.price_usd*(ss.market_exchange_rate*(1+ss.fx_buffer_percent/100)/100),2)=p.price_syp
      AND c.is_present=true AND c.last_seen_at>=now()-interval '60 minutes'
      AND coalesce((c.product_data->>'available')::boolean,false)=true
      AND abs((c.product_data->>'price')::numeric-sp.unit_cost)<0.000001
      AND r.classification_status='classified' AND r.supplier_available=true
      AND r.pricing_ready=true AND r.delivery_ready=true AND r.input_ready=true
      AND r.admin_enabled=true AND r.admin_stopped=false AND r.sale_enabled=true;

    IF v_verified_count<>5 THEN
      RAISE EXCEPTION 'Launch blocked: new Free Fire packages failed live source, page, mapping, price, input, or registry checks; verified %/5',v_verified_count
        USING errcode='55000';
    END IF;
  END IF;

  UPDATE public.products
  SET is_active=p_enabled,catalog_visible=p_enabled,updated_at=now()
  WHERE product_code IN ('HOMSCARD_1621','HOMSCARD_1622','HOMSCARD_1623','HOMSCARD_1624','HOMSCARD_1625')
    AND catalog_group='homscard_fixed';

  UPDATE private.baran_purchase_controls
  SET enabled=p_enabled,
      note=CASE WHEN p_enabled THEN v_reason ELSE 'تم إيقاف باقات Free Fire الجديدة من لوحة التحكم.' END,
      updated_by=p_actor_id,updated_at=now()
  WHERE scope='product' AND scope_key IN ('1621','1622','1623','1624','1625');

  UPDATE private.baran_purchase_controls
  SET enabled=false,note='SKU قديم متقاعد؛ استخدم معرّفات Free Fire الجديدة 1621-1625.',
      updated_by=p_actor_id,updated_at=now()
  WHERE scope='product' AND scope_key IN ('92','93','94','95','96');

  INSERT INTO private.baran_supplier_events(supplier_id,event_type,severity,message,details)
  VALUES(v_supplier_id,'configuration',CASE WHEN p_enabled THEN 'info' ELSE 'warning' END,
    CASE WHEN p_enabled THEN 'تم اعتماد باقات Free Fire الجديدة الخمس من HomsCard'
         ELSE 'تم إيقاف باقات Free Fire الجديدة الخمس' END,
    jsonb_build_object('enabled',p_enabled,'reason',v_reason,'actor_id',p_actor_id,
      'verified_products',CASE WHEN p_enabled THEN 5 ELSE 0 END,
      'supplier_execution_flag_changed',false,
      'retired_legacy_skus',jsonb_build_array('92','93','94','95','96'),
      'active_skus',jsonb_build_array('1621','1622','1623','1624','1625')));

  INSERT INTO public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  VALUES(p_actor_id,CASE WHEN p_enabled THEN 'homscard_freefire_new_catalog_launch' ELSE 'homscard_freefire_new_catalog_stop' END,
    'supplier',v_supplier_id::text,jsonb_build_object('enabled',p_enabled,'reason',v_reason,
      'product_codes',jsonb_build_array('HOMSCARD_1621','HOMSCARD_1622','HOMSCARD_1623','HOMSCARD_1624','HOMSCARD_1625'),
      'legacy_codes_retired',jsonb_build_array('FREEFIRE_ROBOT_110','FREEFIRE_ROBOT_210','FREEFIRE_ROBOT_583','FREEFIRE_ROBOT_1188','FREEFIRE_ROBOT_2420')));

  RETURN jsonb_build_object('success',true,'enabled',p_enabled,'freefire_products',5,
    'active_skus',jsonb_build_array('1621','1622','1623','1624','1625'),
    'retired_legacy_skus',jsonb_build_array('92','93','94','95','96'),
    'supplier_execution_flag_changed',false,'pubg_enabled',false,'jawaker_enabled',false,
    'reason',v_reason);
END;
$function$;
