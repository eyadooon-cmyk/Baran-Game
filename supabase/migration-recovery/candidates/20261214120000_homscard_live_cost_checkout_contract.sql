-- Candidate only: not a deployable migration.
-- Bind the verified live HomsCard API unit cost to the same database transaction
-- that validates sale margin, checks supplier balance sufficiency, and reserves
-- the customer order. Never mutate supplier_products or customer prices here.
--
-- This intentionally adds overloads instead of replacing existing signatures.
-- Existing callers retain the old behavior until a separately reviewed cutover.
DO $baran$
DECLARE
  v_checkout text;
  v_prepare text;
  v_checkout_new text;
  v_prepare_new text;
  v_old_cache_guard text := $old$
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
$old$;
  v_new_live_cost_guard text := $new$
  IF p_verified_supplier_unit_cost IS NULL
     OR p_verified_supplier_unit_cost<=0
     OR p_verified_supplier_unit_cost::text IN ('NaN','Infinity','-Infinity') THEN
    RAISE EXCEPTION 'سعر HomsCard المباشر غير صالح' USING errcode='22023';
  END IF;
  v_cost:=p_verified_supplier_unit_cost;
$new$;
  v_old_prepare_estimate text := '  v_estimated_cost:=v_unit_cost*v_order.quantity;';
  v_new_prepare_estimate text := $new$
  IF p_verified_supplier_unit_cost IS NULL
     OR p_verified_supplier_unit_cost<=0
     OR p_verified_supplier_unit_cost::text IN ('NaN','Infinity','-Infinity') THEN
    RAISE EXCEPTION 'تكلفة المورد المباشرة غير صالحة' USING errcode='22023';
  END IF;
  v_estimated_cost:=p_verified_supplier_unit_cost*v_order.quantity;$new$;
BEGIN
  SELECT pg_get_functiondef(
    'public.baran_supplier_prepare_order(uuid)'::regprocedure
  ) INTO v_prepare;
  SELECT pg_get_functiondef(
    'public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid)'::regprocedure
  ) INTO v_checkout;

  IF v_prepare IS NULL OR v_checkout IS NULL THEN
    RAISE EXCEPTION 'Required HomsCard checkout functions are missing; no overload created';
  END IF;

  -- Create a service-role-only preparation overload that uses the same verified
  -- live unit cost for the supplier-balance sufficiency calculation.
  IF position('CREATE OR REPLACE FUNCTION public.baran_supplier_prepare_order(p_order_id uuid)' in v_prepare)=0
     OR position(v_old_prepare_estimate in v_prepare)=0
     OR length(v_prepare)-length(replace(v_prepare,v_old_prepare_estimate,''))<>length(v_old_prepare_estimate) THEN
    RAISE EXCEPTION 'Supplier preparation definition drifted; no overload created';
  END IF;
  v_prepare_new:=replace(
    v_prepare,
    'CREATE OR REPLACE FUNCTION public.baran_supplier_prepare_order(p_order_id uuid)',
    'CREATE OR REPLACE FUNCTION public.baran_supplier_prepare_order(p_order_id uuid, p_verified_supplier_unit_cost numeric)'
  );
  v_prepare_new:=replace(v_prepare_new,v_old_prepare_estimate,v_new_prepare_estimate);
  EXECUTE v_prepare_new;

  -- Create a selected-checkout overload. The live cost is supplied only by the
  -- service-role Edge Function after a successful signed HomsCard product read.
  IF position('CREATE OR REPLACE FUNCTION public.baran_create_homscard_selected_order(p_user_id uuid, p_product_code text, p_quantity integer, p_payment_currency text, p_player_id text, p_request_id uuid)' in v_checkout)=0
     OR position(v_old_cache_guard in v_checkout)=0
     OR length(v_checkout)-length(replace(v_checkout,v_old_cache_guard,''))<>length(v_old_cache_guard) THEN
    RAISE EXCEPTION 'Selected checkout definition drifted; no overload created';
  END IF;

  v_checkout_new:=replace(
    v_checkout,
    'CREATE OR REPLACE FUNCTION public.baran_create_homscard_selected_order(p_user_id uuid, p_product_code text, p_quantity integer, p_payment_currency text, p_player_id text, p_request_id uuid)',
    'CREATE OR REPLACE FUNCTION public.baran_create_homscard_selected_order(p_user_id uuid, p_product_code text, p_quantity integer, p_payment_currency text, p_player_id text, p_request_id uuid, p_verified_supplier_unit_cost numeric)'
  );

  v_checkout_new:=replace(
    v_checkout_new,
    '  v_player text := nullif(btrim(coalesce(p_player_id,'')),'');',
    '  v_player text := nullif(btrim(coalesce(p_player_id,'')),'');'
  );

  v_checkout_new:=replace(v_checkout_new,v_old_cache_guard,v_new_live_cost_guard);

  IF length(v_checkout_new)-length(replace(v_checkout_new,'v_mapping.unit_cost*(1+v_markup/100)','')) <> 2*length('v_mapping.unit_cost*(1+v_markup/100)') THEN
    RAISE EXCEPTION 'Expected two sale-margin uses of mapped cost; no checkout overload created';
  END IF;
  v_checkout_new:=replace(v_checkout_new,'v_mapping.unit_cost*(1+v_markup/100)','v_cost*(1+v_markup/100)');

  IF position('v_prepare:=public.baran_supplier_prepare_order(v_order.id);' in v_checkout_new)=0 THEN
    RAISE EXCEPTION 'Supplier preparation call drifted; no checkout overload created';
  END IF;
  v_checkout_new:=replace(
    v_checkout_new,
    'v_prepare:=public.baran_supplier_prepare_order(v_order.id);',
    'v_prepare:=public.baran_supplier_prepare_order(v_order.id,p_verified_supplier_unit_cost);'
  );

  EXECUTE v_checkout_new;

  REVOKE ALL ON FUNCTION public.baran_supplier_prepare_order(uuid,numeric)
    FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.baran_supplier_prepare_order(uuid,numeric)
    TO service_role;

  REVOKE ALL ON FUNCTION public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric)
    FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric)
    TO service_role;
END
$baran$;
