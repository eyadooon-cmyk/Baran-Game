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
    IF product_category = 'telecom' THEN
      new.unit_price_syp := greatest(ceil(current_price * 150), coalesce(current_price_syp, 0));
    ELSE
      new.unit_price_syp := greatest(round(current_price * current_rate), coalesce(current_price_syp, 0));
    END IF;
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