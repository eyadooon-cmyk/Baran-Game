-- Additive telecom-only pricing alignment.
-- Validate this candidate on a disposable clone of the current production schema.
-- Store-wide FX behavior for every non-telecom category remains unchanged.
DO $migration$
DECLARE
  v_signature text;
  v_definition text;
  v_rewritten text;
  v_pattern text;
  v_replacement text;
BEGIN
  -- Selected checkout has two deployed overloads; keep both consistent.
  FOREACH v_signature IN ARRAY ARRAY[
    'public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid)',
    'public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric)'
  ] LOOP
    SELECT pg_get_functiondef(v_signature::regprocedure) INTO v_definition;
    IF v_definition IS NULL THEN
      RAISE EXCEPTION 'Missing selected HomsCard checkout overload: %', v_signature;
    END IF;

    -- Accept the already-approved telecom branch when present in production.
    -- Otherwise transform only the known legacy expressions; unknown definitions fail closed.
    IF position('CASE WHEN v_product.category=''telecom'' THEN 1.5' in v_definition)=0 THEN
      v_pattern := 'ss[.]market_exchange_rate[[:space:]]*[*][[:space:]]*[(][[:space:]]*1[[:space:]]*[+][[:space:]]*ss[.]fx_buffer_percent[[:space:]]*[/][[:space:]]*100[[:space:]]*[)][[:space:]]*[/][[:space:]]*100';
      v_replacement := 'CASE WHEN v_product.category=''telecom'' THEN 1.5 ELSE ss.market_exchange_rate*(1+ss.fx_buffer_percent/100)/100 END';
      v_rewritten := regexp_replace(v_definition,v_pattern,v_replacement,'');
      IF v_rewritten=v_definition THEN
        RAISE EXCEPTION 'Checkout FX expression is neither legacy nor approved telecom form in %', v_signature;
      END IF;
      v_definition := v_rewritten;
    END IF;

    IF position('ceil(v_expected_sale*150)' in v_definition)=0 THEN
      v_pattern := 'v_product[.]price_syp[[:space:]]*[+][[:space:]]*0[.]001[[:space:]]*<[[:space:]]*round[[:space:]]*[(][[:space:]]*v_expected_sale[[:space:]]*[*][[:space:]]*v_rate[[:space:]]*,[[:space:]]*2[[:space:]]*[)]';
      v_replacement := 'v_product.price_syp+0.001 < (CASE WHEN v_product.category=''telecom'' THEN ceil(v_expected_sale*150) ELSE round(v_expected_sale*v_rate,2) END)';
      v_rewritten := regexp_replace(v_definition,v_pattern,v_replacement,'');
      IF v_rewritten=v_definition THEN
        RAISE EXCEPTION 'Checkout SYP floor is neither legacy nor approved telecom form in %', v_signature;
      END IF;
      v_definition := v_rewritten;
    END IF;

    IF position('abs(v_product.price_usd-v_expected_sale)>0.0000001' in v_definition)>0 THEN
      v_pattern := 'IF[[:space:]]+v_product[.]category[[:space:]]*=[[:space:]]*''telecom''[[:space:]]+AND[[:space:]]*[(][[:space:]]*abs[[:space:]]*[(][[:space:]]*v_markup[[:space:]]*-[[:space:]]*2[[:space:]]*[)][[:space:]]*>[[:space:]]*0[.]000001[[:space:]]+OR[[:space:]]+abs[[:space:]]*[(][[:space:]]*v_product[.]price_usd[[:space:]]*-[[:space:]]*v_expected_sale[[:space:]]*[)][[:space:]]*>[[:space:]]*0[.]0000001[[:space:]]*[)][[:space:]]+THEN';
      v_replacement := 'IF v_product.category=''telecom'' AND abs(v_markup-2)>0.000001 THEN';
      v_rewritten := regexp_replace(v_definition,v_pattern,v_replacement,'');
      IF v_rewritten=v_definition THEN
        RAISE EXCEPTION 'Checkout telecom margin condition is not in the known legacy form in %', v_signature;
      END IF;
      v_definition := v_rewritten;
    ELSIF position('abs(v_markup-2)>0.000001' in v_definition)=0 THEN
      RAISE EXCEPTION 'Checkout telecom margin guard missing in %', v_signature;
    END IF;

    IF v_definition IS DISTINCT FROM pg_get_functiondef(v_signature::regprocedure) THEN
      EXECUTE v_definition;
    END IF;
  END LOOP;

  -- Replace the snapshot function explicitly. Keep rate selection, unit price,
  -- and total price in distinct branches so telecom fields are always assigned.
  v_rewritten := $snapshot$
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
   WHERE p.product_code = new.product_code AND p.is_active = true;

  IF current_price IS NULL OR current_price <= 0 THEN
    RAISE EXCEPTION 'Product is unavailable or has no valid USD price';
  END IF;

  IF product_category = 'telecom' THEN
    current_rate := 1.5;
  ELSIF product_group IN ('homscard_variable','homscard_fixed') THEN
    SELECT s.market_exchange_rate, s.fx_buffer_percent
      INTO market_rate, fx_buffer FROM public.store_settings s WHERE s.id = 'main';
    IF market_rate IS NULL OR market_rate <= 0 OR fx_buffer IS NULL OR fx_buffer < 0 THEN
      RAISE EXCEPTION 'Store commercial exchange rate is unavailable';
    END IF;
    current_rate := market_rate * (1 + fx_buffer / 100) / 100;
  ELSE
    SELECT s.exchange_rate INTO current_rate FROM public.store_settings s WHERE s.id = 'main';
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
    WHEN product_group IN ('homscard_variable','homscard_fixed') THEN round(current_price * new.quantity, 8)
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
  $snapshot$;
  EXECUTE v_rewritten;

  -- The product price trigger also runs for price_usd updates; preserve upward-only
  -- SYP pricing but use ceil(USD * 150) for telecom instead of store-wide FX.
  v_definition := pg_get_functiondef('public.set_product_price_syp_new_currency()'::regprocedure);
  IF position('CASE WHEN NEW.category = ''telecom'' THEN 1.5' in v_definition)=0 THEN
    v_pattern := '[(][[:space:]]*s[.]market_exchange_rate[[:space:]]*[*][[:space:]]*[(][[:space:]]*1[[:space:]]*[+][[:space:]]*s[.]fx_buffer_percent[[:space:]]*[/][[:space:]]*100[[:space:]]*[)][[:space:]]*[)][[:space:]]*[/][[:space:]]*100';
    v_replacement := 'CASE WHEN NEW.category = ''telecom'' THEN 1.5 ELSE (s.market_exchange_rate * (1 + s.fx_buffer_percent / 100)) / 100 END';
    v_rewritten := regexp_replace(v_definition,v_pattern,v_replacement,'');
    IF v_rewritten=v_definition THEN RAISE EXCEPTION 'Product pricing trigger FX expression is neither legacy nor approved'; END IF;
    v_definition := v_rewritten;
  END IF;

  IF position('calculated_price_syp := CASE WHEN NEW.category = ''telecom'' THEN ceil(NEW.price_usd * 150)' in v_definition)=0 THEN
    v_rewritten := replace(v_definition,
      'calculated_price_syp := round(NEW.price_usd * commercial_rate_new, 2);',
      'calculated_price_syp := CASE WHEN NEW.category = ''telecom'' THEN ceil(NEW.price_usd * 150) ELSE round(NEW.price_usd * commercial_rate_new, 2) END;');
    IF v_rewritten=v_definition THEN RAISE EXCEPTION 'Product pricing trigger rounding expression is neither legacy nor approved'; END IF;
    v_definition := v_rewritten;
  END IF;
  IF v_definition IS DISTINCT FROM pg_get_functiondef('public.set_product_price_syp_new_currency()'::regprocedure) THEN
    EXECUTE v_definition;
  END IF;

  -- Supplier-cost sync already preserves higher prices. Correct its telecom target
  -- from store FX to the same approved 150 basis so future cost increases stay safe.
  v_definition := pg_get_functiondef('public.sync_homscard_product_usd_price()'::regprocedure);
  IF position('ceil(greatest(coalesce(p.price_usd,0),round(NEW.unit_cost*1.02,8))*150)' in v_definition)=0 THEN
    v_rewritten := replace(v_definition,
    'WHEN p.category = ''telecom'' THEN greatest('||E'\n'||
    '          coalesce(p.price_syp, 0),'||E'\n'||
    '          round('||E'\n'||
    '            greatest('||E'\n'||
    '              coalesce(p.price_usd, 0),'||E'\n'||
    '              round(NEW.unit_cost * 1.02, 8)'||E'\n'||
    '            )'||E'\n'||
    '            * ss.market_exchange_rate'||E'\n'||
    '            * (1 + ss.fx_buffer_percent / 100) / 100,'||E'\n'||
    '            2'||E'\n'||
    '          )'||E'\n'||
    '        )',
    'WHEN p.category = ''telecom'' THEN greatest(coalesce(p.price_syp,0),ceil(greatest(coalesce(p.price_usd,0),round(NEW.unit_cost*1.02,8))*150))');
    IF v_rewritten=v_definition THEN RAISE EXCEPTION 'Supplier-cost sync telecom SYP expression is neither legacy nor approved'; END IF;
    v_definition := v_rewritten;
  END IF;
  IF v_definition IS DISTINCT FROM pg_get_functiondef('public.sync_homscard_product_usd_price()'::regprocedure) THEN
    EXECUTE v_definition;
  END IF;
END
$migration$;
