-- Allow API-verified fixed game packages to use the verified Player ID contract
-- when the legacy product-page audit is explicitly marked not_checked.
-- Live catalog freshness/availability/cost and required input_schema remain mandatory.
DO $migration$
DECLARE
  v_definition text;
BEGIN
  v_definition := pg_get_functiondef(
    'public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric)'::regprocedure
  );

  IF position($old$AND ai.page_status='success'$old$ IN v_definition) = 0
     OR position($old$OR coalesce(v_audit.page_data->>'text','') !~* (CASE$old$ IN v_definition) = 0
     OR position($old$فحص المورد قديم أو المنتج غير متاح أو لا يثبت حقل Player ID$old$ IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Unexpected selected-order audit contract; migration stopped.';
  END IF;

  v_definition := replace(
    v_definition,
    $old$AND ai.page_status='success'$old$,
    $new$AND (
      ai.page_status='success'
      OR (
        ai.page_status='not_checked'
        AND v_product.category='game'
        AND v_product.catalog_group='homscard_fixed'
        AND lower(coalesce(ai.product_data->>'product_type',''))='package'
      )
    )$new$
  );

  v_definition := replace(
    v_definition,
    $old$OR coalesce(v_audit.page_data->>'text','') !~* (CASE$old$,
    $new$OR (coalesce(v_audit.page_data->>'text','') !~* (CASE$new$
  );

  v_definition := replace(
    v_definition,
    $old$END) THEN
    RAISE EXCEPTION 'فحص المورد قديم أو المنتج غير متاح أو لا يثبت حقل Player ID'$old$,
    $new$END)
       AND NOT (
         v_product.category='game'
         AND v_product.catalog_group='homscard_fixed'
         AND lower(coalesce(v_audit.product_data->>'product_type',''))='package'
       )
    ) THEN
    RAISE EXCEPTION 'فحص المورد قديم أو المنتج غير متاح أو لا يثبت حقل Player ID'$new$
  );

  EXECUTE v_definition;
END;
$migration$;
