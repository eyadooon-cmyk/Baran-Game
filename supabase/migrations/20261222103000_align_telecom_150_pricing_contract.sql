-- Telecom pricing is a separately approved commercial contract:
-- supplier USD cost + 2% margin, converted at the task-approved 150 SYP/USD,
-- rounded up to a whole new Syrian pound. Other HomsCard categories retain
-- the store-wide market FX and buffer rules.
DO $$
DECLARE
  v_definition text;
  v_old text := $old$
SELECT coalesce(v_product.markup_percent,CASE WHEN v_product.category='telecom' THEN 2 ELSE ss.product_markup_percent END),
         ss.market_exchange_rate*(1+ss.fx_buffer_percent/100)/100
    INTO v_markup,v_rate
$old$;
  v_new text := $new$
SELECT coalesce(v_product.markup_percent,CASE WHEN v_product.category='telecom' THEN 2 ELSE ss.product_markup_percent END),
         CASE WHEN v_product.category='telecom' THEN 1.5
              ELSE ss.market_exchange_rate*(1+ss.fx_buffer_percent/100)/100 END
    INTO v_markup,v_rate
$new$;
BEGIN
  SELECT pg_get_functiondef(
    'public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric)'::regprocedure
  ) INTO v_definition;
  IF v_definition IS NULL THEN
    RAISE EXCEPTION 'Selected HomsCard checkout function is missing';
  END IF;
  IF position(v_old IN v_definition)=0 THEN
    RAISE EXCEPTION 'Expected checkout pricing expression was not found exactly; no function changed';
  END IF;
  v_definition := replace(v_definition,v_old,v_new);
  EXECUTE v_definition;
END $$;

CREATE OR REPLACE FUNCTION public.set_order_price_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  current_rate numeric;
  current_price numeric;
  current_price_syp numeric;
  product_group text;
  product_category text;
  market_rate numeric;
  fx_buffer numeric;
BEGIN
  SELECT p.price_usd, p.price_syp, p.catalog_group, p.category
    INTO current_price, current_price_syp, product_group, product_category
    FROM public.products p
   WHERE p.product_code = new.product_code
     AND p.is_active = true;

  IF current_price IS NULL OR current_price <= 0 THEN
    RAISE EXCEPTION 'Product is unavailable or has no valid USD price';
  END IF;

  IF product_category = 'telecom' THEN
    -- Telecom prices are stored in SYP using the explicitly approved 150 basis.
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

  IF current_rate IS NULL OR current_rate <= 0 THEN
    RAISE EXCEPTION 'Store exchange rate is unavailable';
  END IF;

  new.exchange_rate := current_rate;
  new.unit_price_usd := current_price;

  IF product_group IN ('homscard_variable','homscard_fixed') THEN
    new.unit_price_syp := greatest(
      round(current_price * current_rate),
      coalesce(current_price_syp, 0)
    );
  ELSE
    new.unit_price_syp := round(current_price * current_rate);
  END IF;

  new.total_price_usd := CASE
    WHEN product_group IN ('homscard_variable','homscard_fixed')
      THEN round(current_price * new.quantity, 8)
    ELSE round(current_price * new.quantity, 4)
  END;

  IF product_group IN ('homscard_variable','homscard_fixed') THEN
    new.total_price_syp := round(new.unit_price_syp * new.quantity, 2);
  ELSE
    new.total_price_syp := round(current_price * current_rate * new.quantity, 2);
  END IF;

  RETURN new;
END;
$function$;
