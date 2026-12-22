-- Additive telecom-only pricing alignment.
-- This candidate is validated on a disposable clone of the current production schema.
-- It intentionally does not alter any store-wide FX settings or non-telecom checkout rules.
DO $migration$
DECLARE
  v_signature text;
  v_definition text;
  v_old text;
  v_new text;
BEGIN
  FOREACH v_signature IN ARRAY ARRAY[
    'public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid)',
    'public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric)'
  ] LOOP
    SELECT pg_get_functiondef(v_signature::regprocedure) INTO v_definition;
    IF v_definition IS NULL THEN
      RAISE EXCEPTION 'Missing selected HomsCard checkout overload: %', v_signature;
    END IF;

    v_old := $old$
SELECT coalesce(v_product.markup_percent,CASE WHEN v_product.category='telecom' THEN 2 ELSE ss.product_markup_percent END),
         ss.market_exchange_rate*(1+ss.fx_buffer_percent/100)/100
    INTO v_markup,v_rate
$old$;
    v_new := $new$
SELECT coalesce(v_product.markup_percent,CASE WHEN v_product.category='telecom' THEN 2 ELSE ss.product_markup_percent END),
         CASE WHEN v_product.category='telecom' THEN 1.5
              ELSE ss.market_exchange_rate*(1+ss.fx_buffer_percent/100)/100 END
    INTO v_markup,v_rate
$new$;

    IF position(v_old IN v_definition)=0 THEN
      RAISE EXCEPTION 'Expected checkout pricing block not found in %; no partial rewrite accepted', v_signature;
    END IF;
    v_definition := replace(v_definition,v_old,v_new);
    EXECUTE v_definition;
  END LOOP;

  v_definition := pg_get_functiondef('public.set_order_price_snapshot()'::regprocedure);

  v_old := $old$  product_group text;
$old$;
  v_new := $new$  product_group text;
  product_category text;
$new$;
  IF position(v_old IN v_definition)=0 THEN
    RAISE EXCEPTION 'Snapshot declaration not found; no snapshot rewrite accepted';
  END IF;
  v_definition := replace(v_definition,v_old,v_new);

  v_old := $old$
SELECT p.price_usd, p.price_syp, p.catalog_group
    INTO current_price, current_price_syp, product_group
$old$;
  v_new := $new$
SELECT p.price_usd, p.price_syp, p.catalog_group, p.category
    INTO current_price, current_price_syp, product_group, product_category
$new$;
  IF position(v_old IN v_definition)=0 THEN
    RAISE EXCEPTION 'Snapshot product lookup not found; no snapshot rewrite accepted';
  END IF;
  v_definition := replace(v_definition,v_old,v_new);

  v_old := $old$
  IF product_group IN ('homscard_variable','homscard_fixed') THEN
    SELECT s.market_exchange_rate, s.fx_buffer_percent
      INTO market_rate, fx_buffer
      FROM public.store_settings s WHERE s.id = 'main';

    IF market_rate IS NULL OR market_rate <= 0 OR fx_buffer IS NULL OR fx_buffer < 0 THEN
      RAISE EXCEPTION 'Store commercial exchange rate is unavailable';
    END IF;

    current_rate := market_rate * (1 + fx_buffer / 100) / 100;
  ELSE
    SELECT s.exchange_rate INTO current_rate
      FROM public.store_settings s WHERE s.id = 'main';
  END IF;
$old$;
  v_new := $new$
  IF product_category = 'telecom' THEN
    current_rate := 1.5;
  ELSIF product_group IN ('homscard_variable','homscard_fixed') THEN
    SELECT s.market_exchange_rate, s.fx_buffer_percent
      INTO market_rate, fx_buffer
      FROM public.store_settings s WHERE s.id = 'main';

    IF market_rate IS NULL OR market_rate <= 0 OR fx_buffer IS NULL OR fx_buffer < 0 THEN
      RAISE EXCEPTION 'Store commercial exchange rate is unavailable';
    END IF;

    current_rate := market_rate * (1 + fx_buffer / 100) / 100;
  ELSE
    SELECT s.exchange_rate INTO current_rate
      FROM public.store_settings s WHERE s.id = 'main';
  END IF;
$new$;
  IF position(v_old IN v_definition)=0 THEN
    RAISE EXCEPTION 'Snapshot FX block not found; no snapshot rewrite accepted';
  END IF;
  v_definition := replace(v_definition,v_old,v_new);

  EXECUTE v_definition;

  -- Product-price trigger must not re-apply the store-wide 162.945 conversion
  -- when price_usd is aligned to cost + 2%; keep telecom on the approved 150 basis.
  v_definition := pg_get_functiondef('public.set_product_price_syp_new_currency()'::regprocedure);
  v_old := $old$SELECT (s.market_exchange_rate * (1 + s.fx_buffer_percent / 100)) / 100$old$;
  v_new := $new$SELECT CASE WHEN NEW.category = 'telecom' THEN 1.5
              ELSE (s.market_exchange_rate * (1 + s.fx_buffer_percent / 100)) / 100 END$new$;
  IF position(v_old IN v_definition)=0 THEN
    RAISE EXCEPTION 'Product pricing trigger FX expression not found; no trigger rewrite accepted';
  END IF;
  v_definition := replace(v_definition,v_old,v_new);
  EXECUTE v_definition;
END
$migration$;
