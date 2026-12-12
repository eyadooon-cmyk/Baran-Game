DO $baran$
DECLARE
  v_def text;
  v_new text;
  v_old_guard text := $old$
  v_cost:=nullif(v_audit.product_data->>'price','')::numeric;
  IF v_cost IS NULL OR v_cost<=0 OR abs(v_cost-v_mapping.unit_cost)>0.000001 THEN
    RAISE EXCEPTION 'تكلفة الربط لا تطابق آخر تدقيق للمورد' USING errcode='55000';
  END IF;
$old$;
  v_new_guard text := $new$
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
$new$;
BEGIN
  SELECT pg_get_functiondef('public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid)'::regprocedure)
    INTO v_def;
  IF position(v_old_guard in v_def)=0 THEN
    RAISE EXCEPTION 'Expected legacy audit-cost guard was not found exactly; no function changed';
  END IF;
  IF length(v_def)-length(replace(v_def,v_old_guard,'')) <> length(v_old_guard) THEN
    RAISE EXCEPTION 'Expected exactly one legacy guard; no function changed';
  END IF;
  v_new := replace(v_def,v_old_guard,v_new_guard);
  EXECUTE v_new;
END
$baran$;