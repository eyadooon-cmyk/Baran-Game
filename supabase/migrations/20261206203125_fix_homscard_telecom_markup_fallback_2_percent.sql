-- Keep the database fallback aligned with the approved telecom 2% markup.
DO $migration$
DECLARE
  v_definition text;
  v_old text := 'CASE WHEN v_product.category=''telecom'' THEN 1 ELSE ss.product_markup_percent END';
  v_new text := 'CASE WHEN v_product.category=''telecom'' THEN 2 ELSE ss.product_markup_percent END';
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_definition
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public'
     AND p.proname='baran_create_homscard_selected_order';
  IF v_definition IS NULL THEN
    RAISE EXCEPTION 'Selected HomsCard checkout function is missing';
  END IF;
  IF position(v_new IN v_definition)>0 THEN
    RETURN;
  END IF;
  IF position(v_old IN v_definition)=0 THEN
    RAISE EXCEPTION 'Expected telecom markup fallback was not found';
  END IF;
  EXECUTE replace(v_definition,v_old,v_new);
END;
$migration$;
