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

    v_pattern := 'ss[.]market_exchange_rate[[:space:]]*[ *][[:space:]]*[(][[:space:]]*1[[:space:]]*[+][[:space:]]*ss[.]fx_buffer_percent[[:space:]]*[/][[:space:]]*100[[:space:]]*[)][[:space:]]*[/][[:space:]]*100';
    v_replacement := 'CASE WHEN v_product.category=''telecom'' THEN 1.5 ELSE ss.market_exchange_rate*(1+ss.fx_buffer_percent/100)/100 END';
    v_rewritten := regexp_replace(v_definition,v_pattern,v_replacement,'');
    IF v_rewritten=v_definition THEN
      RAISE EXCEPTION 'Checkout FX expression not found in %', v_signature;
    END IF;
    v_definition := v_rewritten;

    v_rewritten := replace(v_definition,
      'v_product.price_syp+0.001<round(v_expected_sale*v_rate,2)',
      'v_product.price_syp+0.001 < CASE WHEN v_product.category=''telecom'' THEN ceil(v_expected_sale*150) ELSE round(v_expected_sale*v_rate,2) END');
    IF v_rewritten=v_definition THEN
      RAISE EXCEPTION 'Checkout SYP floor expression not found in %', v_signature;
    END IF;
    v_definition := v_rewritten;

    v_rewritten := replace(v_definition,
      'IF v_product.category=''telecom'' AND ('||E'\n'||
      '       abs(v_markup-2)>0.000001 OR abs(v_product.price_usd-v_expected_sale)>0.0000001'||E'\n'||
      '     ) THEN',
      'IF v_product.category=''telecom'' AND abs(v_markup-2)>0.000001 THEN');
    IF v_rewritten=v_definition THEN
      RAISE EXCEPTION 'Checkout telecom margin condition not found in %', v_signature;
    END IF;
    EXECUTE v_rewritten;
  END LOOP;

  -- Keep the live order snapshot function; isolate telecom to its fixed SYP basis.
  v_definition := pg_get_functiondef('public.set_order_price_snapshot()'::regprocedure);
  v_rewritten := replace(v_definition,
    '  product_group text;',
    '  product_group text;'||E'\n'||'  product_category text;');
  IF v_rewritten=v_definition THEN RAISE EXCEPTION 'Snapshot category declaration not added'; END IF;
  v_definition := v_rewritten;

  v_rewritten := replace(v_definition,
    'SELECT p.price_usd, p.price_syp, p.catalog_group',
    'SELECT p.price_usd, p.price_syp, p.catalog_group, p.category');
  IF v_rewritten=v_definition THEN RAISE EXCEPTION 'Snapshot category select not added'; END IF;
  v_definition := v_rewritten;

  v_rewritten := replace(v_definition,
    'INTO current_price, current_price_syp, product_group',
    'INTO current_price, current_price_syp, product_group, product_category');
  IF v_rewritten=v_definition THEN RAISE EXCEPTION 'Snapshot category target not added'; END IF;
  v_definition := v_rewritten;

  v_rewritten := replace(v_definition,
    '  IF product_group IN (''homscard_variable'',''homscard_fixed'') THEN',
    '  IF product_category = ''telecom'' THEN'||E'\n'||
    '    current_rate := 1.5;'||E'\n'||
    '  ELSIF product_group IN (''homscard_variable'',''homscard_fixed'') THEN');
  IF v_rewritten=v_definition THEN RAISE EXCEPTION 'Snapshot telecom rate branch not added'; END IF;
  v_definition := v_rewritten;

  v_rewritten := replace(v_definition,
    'new.unit_price_syp := greatest('||E'\n'||
    '      round(current_price * current_rate),'||E'\n'||
    '      coalesce(current_price_syp, 0)'||E'\n'||
    '    );',
    'new.unit_price_syp := CASE WHEN product_category = ''telecom'' THEN'||E'\n'||
    '      greatest(ceil(current_price * 150), coalesce(current_price_syp, 0))'||E'\n'||
    '    ELSE greatest(round(current_price * current_rate), coalesce(current_price_syp, 0)) END;');
  IF v_rewritten=v_definition THEN RAISE EXCEPTION 'Snapshot SYP rounding expression not found'; END IF;
  EXECUTE v_rewritten;

  -- The product price trigger also runs for price_usd updates; preserve upward-only
  -- SYP pricing but use ceil(USD * 150) for telecom instead of store-wide FX.
  v_definition := pg_get_functiondef('public.set_product_price_syp_new_currency()'::regprocedure);
  v_pattern := '[(][[:space:]]*s[.]market_exchange_rate[[:space:]]*[*][[:space:]]*[(][[:space:]]*1[[:space:]]*[+][[:space:]]*s[.]fx_buffer_percent[[:space:]]*[/][[:space:]]*100[[:space:]]*[)][[:space:]]*[)][[:space:]]*[/][[:space:]]*100';
  v_replacement := 'CASE WHEN NEW.category = ''telecom'' THEN 1.5 ELSE (s.market_exchange_rate * (1 + s.fx_buffer_percent / 100)) / 100 END';
  v_rewritten := regexp_replace(v_definition,v_pattern,v_replacement,'');
  IF v_rewritten=v_definition THEN RAISE EXCEPTION 'Product pricing trigger FX expression not found'; END IF;
  v_definition := v_rewritten;

  v_rewritten := replace(v_definition,
    'calculated_price_syp := round(NEW.price_usd * commercial_rate_new, 2);',
    'calculated_price_syp := CASE WHEN NEW.category = ''telecom'' THEN ceil(NEW.price_usd * 150) ELSE round(NEW.price_usd * commercial_rate_new, 2) END;');
  IF v_rewritten=v_definition THEN RAISE EXCEPTION 'Product pricing trigger rounding expression not found'; END IF;
  EXECUTE v_rewritten;

  -- Supplier-cost sync already preserves higher prices. Correct its telecom target
  -- from store FX to the same approved 150 basis so future cost increases stay safe.
  v_definition := pg_get_functiondef('public.sync_homscard_product_usd_price()'::regprocedure);
  v_pattern := 'round[[:space:]]*[(][[:space:]]*greatest[[:space:]]*[(][[:space:]]*coalesce[[:space:]]*[(][[:space:]]*p[.]price_usd[[:space:]]*,[[:space:]]*0[[:space:]]*[)][[:space:]]*,[[:space:]]*round[[:space:]]*[(][[:space:]]*NEW[.]unit_cost[[:space:]]*[*][[:space:]]*1[.]02[[:space:]]*,[[:space:]]*8[[:space:]]*[)][[:space:]]*[)][[:space:]]*[*][[:space:]]*ss[.]market_exchange_rate[[:space:]]*[*][[:space:]]*[(][[:space:]]*1[[:space:]]*[+][[:space:]]*ss[.]fx_buffer_percent[[:space:]]*[/][[:space:]]*100[[:space:]]*[)][[:space:]]*[/][[:space:]]*100[[:space:]]*,[[:space:]]*2[[:space:]]*[)]';
  v_replacement := 'ceil(greatest(coalesce(p.price_usd,0),round(NEW.unit_cost*1.02,8))*150)';
  v_rewritten := regexp_replace(v_definition,v_pattern,v_replacement,'');
  IF v_rewritten=v_definition THEN RAISE EXCEPTION 'Supplier-cost sync telecom SYP expression not found'; END IF;
  EXECUTE v_rewritten;
END
$migration$;
