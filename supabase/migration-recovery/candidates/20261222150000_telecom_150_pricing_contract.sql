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
  FOREACH v_signature IN ARRAY ARRAY[
    'public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid)',
    'public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric)'
  ] LOOP
    SELECT pg_get_functiondef(v_signature::regprocedure) INTO v_definition;
    IF v_definition IS NULL THEN
      RAISE EXCEPTION 'Missing selected HomsCard checkout overload: %', v_signature;
    END IF;

    -- Replace only the market-rate expression, tolerant of formatter whitespace.
    v_pattern := 'ss[.]market_exchange_rate[[:space:]]*[ *][[:space:]]*[(][[:space:]]*1[[:space:]]*[+][[:space:]]*ss[.]fx_buffer_percent[[:space:]]*[/][[:space:]]*100[[:space:]]*[)][[:space:]]*[/][[:space:]]*100';
    v_replacement := 'CASE WHEN v_product.category=''telecom'' THEN 1.5 ELSE ss.market_exchange_rate*(1+ss.fx_buffer_percent/100)/100 END';
    v_rewritten := regexp_replace(v_definition,v_pattern,v_replacement,'');
    IF v_rewritten=v_definition THEN
      RAISE EXCEPTION 'Checkout FX expression not found in %; no function changed', v_signature;
    END IF;
    EXECUTE v_rewritten;
  END LOOP;

  -- Preserve the live snapshot function and patch only the telecom-specific branches.
  v_definition := pg_get_functiondef('public.set_order_price_snapshot()'::regprocedure);
  v_rewritten := replace(v_definition,
    '  product_group text;',
    '  product_group text;'||E'\n'||'  product_category text;');
  IF v_rewritten=v_definition THEN
    RAISE EXCEPTION 'Snapshot product category declaration was not added';
  END IF;
  v_definition := v_rewritten;

  v_rewritten := replace(v_definition,
    'SELECT p.price_usd, p.price_syp, p.catalog_group',
    'SELECT p.price_usd, p.price_syp, p.catalog_group, p.category');
  IF v_rewritten=v_definition THEN
    RAISE EXCEPTION 'Snapshot product category select field was not added';
  END IF;
  v_definition := v_rewritten;

  v_rewritten := replace(v_definition,
    'INTO current_price, current_price_syp, product_group',
    'INTO current_price, current_price_syp, product_group, product_category');
  IF v_rewritten=v_definition THEN
    RAISE EXCEPTION 'Snapshot product category target was not added';
  END IF;
  v_definition := v_rewritten;

  v_rewritten := replace(v_definition,
    '  IF product_group IN (''homscard_variable'',''homscard_fixed'') THEN',
    '  IF product_category = ''telecom'' THEN'||E'\n'||
    '    current_rate := 1.5;'||E'\n'||
    '  ELSIF product_group IN (''homscard_variable'',''homscard_fixed'') THEN');
  IF v_rewritten=v_definition THEN
    RAISE EXCEPTION 'Snapshot telecom-specific FX branch was not added';
  END IF;
  EXECUTE v_rewritten;

  -- Product UPDATE trigger must not reapply the store-wide FX buffer when
  -- price_usd is aligned to supplier cost + 2% for telecom.
  v_definition := pg_get_functiondef('public.set_product_price_syp_new_currency()'::regprocedure);
  v_pattern := '[(][[:space:]]*s[.]market_exchange_rate[[:space:]]*[*][[:space:]]*[(][[:space:]]*1[[:space:]]*[+][[:space:]]*s[.]fx_buffer_percent[[:space:]]*[/][[:space:]]*100[[:space:]]*[)][[:space:]]*[)][[:space:]]*[/][[:space:]]*100';
  v_replacement := 'CASE WHEN NEW.category = ''telecom'' THEN 1.5 ELSE (s.market_exchange_rate * (1 + s.fx_buffer_percent / 100)) / 100 END';
  v_rewritten := regexp_replace(v_definition,v_pattern,v_replacement,'');
  IF v_rewritten=v_definition THEN
    RAISE EXCEPTION 'Product pricing trigger FX expression not found';
  END IF;
  EXECUTE v_rewritten;
END
$migration$;
