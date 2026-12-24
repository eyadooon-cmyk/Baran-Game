-- Separate protected retail conversion from the actual supplier-cost FX snapshot.
-- New orders only: historical orders and completed finance entries are never rewritten.
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS supplier_cost_exchange_rate_snapshot numeric(20,6),
  ADD COLUMN IF NOT EXISTS supplier_cost_fx_source_a_id bigint REFERENCES public.fx_rate_snapshots(id),
  ADD COLUMN IF NOT EXISTS supplier_cost_fx_source_b_id bigint REFERENCES public.fx_rate_snapshots(id),
  ADD COLUMN IF NOT EXISTS supplier_cost_fx_captured_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.orders'::regclass
      AND conname='orders_supplier_cost_fx_snapshot_complete_check'
  ) THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_supplier_cost_fx_snapshot_complete_check
      CHECK (
        (supplier_cost_exchange_rate_snapshot IS NULL
          AND supplier_cost_fx_source_a_id IS NULL
          AND supplier_cost_fx_source_b_id IS NULL
          AND supplier_cost_fx_captured_at IS NULL)
        OR
        (supplier_cost_exchange_rate_snapshot > 0
          AND supplier_cost_fx_source_a_id IS NOT NULL
          AND supplier_cost_fx_source_b_id IS NOT NULL
          AND supplier_cost_fx_source_a_id <> supplier_cost_fx_source_b_id
          AND supplier_cost_fx_captured_at IS NOT NULL)
      );
  END IF;
END;
$$;

COMMENT ON COLUMN public.orders.supplier_cost_exchange_rate_snapshot IS
  'Order-time actual market sell rate (new SYP per USD) for converting USD supplier cost to SYP; excludes retail FX buffer.';
COMMENT ON COLUMN public.orders.supplier_cost_fx_source_a_id IS
  'Liraty fx_rate_snapshots row proving the order-time supplier-cost FX rate.';
COMMENT ON COLUMN public.orders.supplier_cost_fx_source_b_id IS
  'LiraScope fx_rate_snapshots row proving the order-time supplier-cost FX rate.';
COMMENT ON COLUMN public.orders.supplier_cost_fx_captured_at IS
  'Fetched timestamp of the two-source market FX batch used for supplier-cost accounting.';

CREATE OR REPLACE FUNCTION public.set_order_price_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
DECLARE
  current_rate numeric;
  current_price numeric;
  current_price_syp numeric;
  product_group text;
  product_category text;
  market_rate numeric;
  fx_buffer numeric;
  v_cost_market_rate numeric;
  v_liraty_id bigint;
  v_lirascope_id bigint;
  v_fx_batch_at timestamptz;
  v_source_count integer;
  v_source_rows integer;
  v_divergence numeric;
  v_fx_status text;
  v_last_success_at timestamptz;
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

    current_rate := market_rate / 100;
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

  -- Retail price keeps the protected rate and its buffer. Supplier cost gets
  -- the actual two-source market sell rate, captured immutably at order time.
  -- Telecom retains its separately approved fixed conversion policy.
  new.supplier_cost_exchange_rate_snapshot := NULL;
  new.supplier_cost_fx_source_a_id := NULL;
  new.supplier_cost_fx_source_b_id := NULL;
  new.supplier_cost_fx_captured_at := NULL;

  IF product_group IN ('homscard_variable','homscard_fixed')
     AND product_category <> 'telecom' THEN
    SELECT status, last_success_at
      INTO v_fx_status, v_last_success_at
      FROM public.fx_rate_state
     WHERE id = 'main';

    SELECT
      avg(s.sell_new),
      max(s.id) FILTER (WHERE s.provider = 'Liraty'),
      max(s.id) FILTER (WHERE s.provider = 'LiraScope'),
      max(s.fetched_at),
      count(DISTINCT s.provider)::integer,
      count(*)::integer,
      CASE WHEN avg(s.sell_new) > 0
        THEN (max(s.sell_new) - min(s.sell_new)) / avg(s.sell_new) * 100
        ELSE NULL END
    INTO
      v_cost_market_rate,
      v_liraty_id,
      v_lirascope_id,
      v_fx_batch_at,
      v_source_count,
      v_source_rows,
      v_divergence
    FROM public.fx_rate_snapshots s
    WHERE s.city = 'damascus'
      AND s.currency = 'USD'
      AND s.provider IN ('Liraty','LiraScope')
      AND s.fetched_at = (
        SELECT max(x.fetched_at)
          FROM public.fx_rate_snapshots x
         WHERE x.city = 'damascus'
           AND x.currency = 'USD'
           AND x.provider IN ('Liraty','LiraScope')
      )
      AND s.fetched_at >= now() - interval '8 hours'
      AND s.fetched_at <= now() + interval '5 minutes'
      AND s.source_updated_at >= now() - interval '24 hours'
      AND s.source_updated_at <= now() + interval '5 minutes';

    IF v_fx_status NOT IN ('success','rate_decrease_pending')
       OR v_last_success_at IS NULL
       OR v_last_success_at < v_fx_batch_at
       OR v_source_count <> 2
       OR v_source_rows <> 2
       OR v_liraty_id IS NULL
       OR v_lirascope_id IS NULL
       OR v_fx_batch_at IS NULL
       OR v_cost_market_rate IS NULL
       OR v_cost_market_rate <= 0
       OR v_divergence IS NULL
       OR v_divergence > 2 THEN
      RAISE EXCEPTION 'تعذر تثبيت سعر السوق الفعلي لتكلفة المورد من مصدرين حديثين ومتوافقين؛ لم ننشئ الطلب ولم نخصم الرصيد.'
        USING errcode = '55000';
    END IF;

    new.supplier_cost_exchange_rate_snapshot := round(v_cost_market_rate, 6);
    new.supplier_cost_fx_source_a_id := v_liraty_id;
    new.supplier_cost_fx_source_b_id := v_lirascope_id;
    new.supplier_cost_fx_captured_at := v_fx_batch_at;
  END IF;

  RETURN new;
END;
$function$;

-- Keep the existing finalization function and all of its checks intact; change
-- only which immutable rate is copied to fulfillment for USD supplier costs.
DO $$
DECLARE
  v_definition text;
  v_old text := 'supplier_cost_exchange_rate=v_order.exchange_rate';
  v_new text := 'supplier_cost_exchange_rate=coalesce(v_order.supplier_cost_exchange_rate_snapshot,v_order.exchange_rate)';
BEGIN
  SELECT pg_get_functiondef(
    'public.baran_supplier_finalize_order(uuid,text,text,numeric,text,text)'::regprocedure
  ) INTO v_definition;

  IF v_definition IS NULL THEN
    RAISE EXCEPTION 'baran_supplier_finalize_order is missing; no function changed';
  END IF;

  IF position(v_new IN v_definition) > 0 THEN
    RETURN;
  END IF;

  IF position(v_old IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Expected supplier-cost FX assignment was not found exactly; no function changed';
  END IF;

  EXECUTE replace(v_definition, v_old, v_new);
END;
$$;

-- Manual fulfillment must use the same order-time market-cost snapshot when one
-- exists. Older orders and non-HomsCard paths retain their original exchange rate.
DO $$
DECLARE
  v_definition text;
  v_old text := 'v_rate := coalesce(v_order.exchange_rate,0);';
  v_new text := 'v_rate := coalesce(v_order.supplier_cost_exchange_rate_snapshot,v_order.exchange_rate,0);';
BEGIN
  SELECT pg_get_functiondef(
    'public.baran_admin_record_manual_fulfillment(uuid,uuid,text,text,text,numeric,text)'::regprocedure
  ) INTO v_definition;

  IF v_definition IS NULL THEN
    RAISE EXCEPTION 'baran_admin_record_manual_fulfillment is missing; no function changed';
  END IF;

  IF position(v_new IN v_definition) > 0 THEN
    RETURN;
  END IF;

  IF position(v_old IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Expected manual-fulfillment FX assignment was not found exactly; no function changed';
  END IF;

  EXECUTE replace(v_definition, v_old, v_new);
END;
$$;

-- The stored market_exchange_rate is the retained protected sale rate. Apply the
-- 2% buffer only when the live market rises enough to lift that protected rate;
-- do not multiply the retained rate by the buffer again at every price calculation.
DO $$
DECLARE
  v_item record;
  v_definition text;
BEGIN
  FOR v_item IN
    SELECT * FROM (VALUES
      ('public.admin_update_pricing_policy(uuid,numeric,numeric,numeric)'::text,
       'v_commercial_rate:=v_settings.market_exchange_rate*(1+v_settings.fx_buffer_percent/100);',
       'v_commercial_rate:=v_settings.market_exchange_rate;'),
      ('public.baran_admin_set_freefire_launch(boolean,uuid,text)'::text,
       'AND round(p.price_usd*(ss.market_exchange_rate*(1+ss.fx_buffer_percent/100)/100),2)=p.price_syp',
       'AND p.price_syp+0.001>=round(p.price_usd*(ss.market_exchange_rate/100),2)'),
      ('public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid)'::text,
       'CASE WHEN v_product.category=''telecom'' THEN 1.5 ELSE ss.market_exchange_rate*(1+ss.fx_buffer_percent/100)/100 END',
       'CASE WHEN v_product.category=''telecom'' THEN 1.5 ELSE ss.market_exchange_rate/100 END'),
      ('public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric)'::text,
       'CASE WHEN v_product.category=''telecom'' THEN 1.5 ELSE ss.market_exchange_rate*(1+ss.fx_buffer_percent/100)/100 END',
       'CASE WHEN v_product.category=''telecom'' THEN 1.5 ELSE ss.market_exchange_rate/100 END'),
      ('public.set_product_price_syp_new_currency()'::text,
       'CASE WHEN NEW.category = ''telecom'' THEN 1.5 ELSE (s.market_exchange_rate * (1 + s.fx_buffer_percent / 100)) / 100 END',
       'CASE WHEN NEW.category = ''telecom'' THEN 1.5 ELSE s.market_exchange_rate / 100 END'),
      ('public.sync_homscard_product_syp_price_floor()'::text,
       'commercial_rate_new := (NEW.market_exchange_rate * (1 + NEW.fx_buffer_percent / 100)) / 100;',
       'commercial_rate_new := NEW.market_exchange_rate / 100;'),
      ('public.sync_homscard_product_syp_price_floor()'::text,
       'p.category IN (''game'', ''app'', ''telecom'', ''wallet'')',
       'p.category IN (''game'', ''app'', ''wallet'')'),
      ('public.sync_product_syp_prices()'::text,
       'select (s.market_exchange_rate * (1 + s.fx_buffer_percent / 100)) / 100
    into commercial_rate_new',
       'select s.market_exchange_rate / 100
    into commercial_rate_new')
    ) AS changes(signature, old_text, new_text)
  LOOP
    SELECT pg_get_functiondef(v_item.signature::regprocedure) INTO v_definition;
    IF v_definition IS NULL THEN
      RAISE EXCEPTION 'Required pricing function % is missing', v_item.signature;
    END IF;
    IF position(v_item.new_text IN v_definition) > 0 THEN
      CONTINUE;
    END IF;
    IF position(v_item.old_text IN v_definition) = 0 THEN
      RAISE EXCEPTION 'Expected pricing formula not found in %; no function changed', v_item.signature;
    END IF;
    EXECUTE replace(v_definition, v_item.old_text, v_item.new_text);
  END LOOP;
END;
$$;
-- Protect the captured cost-FX evidence from later edits. Corrections belong
-- in a separate audited accounting adjustment, never by rewriting the order.
CREATE OR REPLACE FUNCTION public.prevent_order_supplier_cost_fx_snapshot_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF OLD.supplier_cost_exchange_rate_snapshot IS DISTINCT FROM NEW.supplier_cost_exchange_rate_snapshot
     OR OLD.supplier_cost_fx_source_a_id IS DISTINCT FROM NEW.supplier_cost_fx_source_a_id
     OR OLD.supplier_cost_fx_source_b_id IS DISTINCT FROM NEW.supplier_cost_fx_source_b_id
     OR OLD.supplier_cost_fx_captured_at IS DISTINCT FROM NEW.supplier_cost_fx_captured_at THEN
    RAISE EXCEPTION 'لا يمكن تعديل دليل سعر تكلفة المورد بعد إنشاء الطلب؛ يلزم قيد تسوية منفصل.'
      USING errcode = '55000';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS orders_supplier_cost_fx_snapshot_immutable ON public.orders;
CREATE TRIGGER orders_supplier_cost_fx_snapshot_immutable
BEFORE UPDATE OF supplier_cost_exchange_rate_snapshot,
                 supplier_cost_fx_source_a_id,
                 supplier_cost_fx_source_b_id,
                 supplier_cost_fx_captured_at
ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.prevent_order_supplier_cost_fx_snapshot_change();
