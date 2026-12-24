-- BARAN pricing/accounting separation.
-- Retail prices are saved in SYP and never recalculated from FX automatically.
-- Supplier USD costs use a two-source market-rate snapshot captured per new order.
-- Existing orders and finance entries are intentionally untouched.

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
  'Immutable order-time market SYP per USD rate used only to convert USD supplier cost.';
COMMENT ON COLUMN public.orders.supplier_cost_fx_source_a_id IS
  'Liraty fx_rate_snapshots evidence row for supplier-cost FX.';
COMMENT ON COLUMN public.orders.supplier_cost_fx_source_b_id IS
  'LiraScope fx_rate_snapshots evidence row for supplier-cost FX.';
COMMENT ON COLUMN public.orders.supplier_cost_fx_captured_at IS
  'Capture time of the two-source market FX evidence batch.';

-- A store-settings FX update must never reprice saved product prices.
CREATE OR REPLACE FUNCTION public.sync_product_syp_prices()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sync_homscard_product_syp_price_floor()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  RETURN NEW;
END;
$function$;

-- A default markup change is a future suggestion input, not a bulk repricing command.
CREATE OR REPLACE FUNCTION public.sync_default_product_markup()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  RETURN NEW;
END;
$function$;

-- Keep explicitly saved SYP prices unchanged on insert/update.
-- Only legacy rows inserted without a SYP price receive a one-time fallback.
CREATE OR REPLACE FUNCTION public.set_product_price_syp_new_currency()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
DECLARE
  v_rate numeric;
BEGIN
  IF NEW.price_syp IS NOT NULL AND NEW.price_syp > 0 THEN
    RETURN NEW;
  END IF;

  IF NEW.price_usd IS NULL OR NEW.price_usd <= 0 THEN
    RETURN NEW;
  END IF;

  IF NEW.category = 'telecom' THEN
    NEW.price_syp := ceil(NEW.price_usd * 150);
  ELSE
    SELECT s.exchange_rate / 100.0 INTO v_rate
      FROM public.store_settings s WHERE s.id='main';
    IF v_rate IS NULL OR v_rate <= 0 THEN
      RAISE EXCEPTION 'لا يوجد سعر مرجعي صالح لإنشاء سعر المنتج الأولي.';
    END IF;
    NEW.price_syp := round(NEW.price_usd * v_rate, 2);
  END IF;
  RETURN NEW;
END;
$function$;

-- Supplier-cost changes and markup edits must not silently overwrite retail prices.
CREATE OR REPLACE FUNCTION public.price_new_homscard_product_on_insert()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.reprice_homscard_product_on_margin_change()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  RETURN NEW;
END;
$function$;

-- Legacy admin form remains API-compatible, but its FX/protection arguments are
-- deliberately ignored. Only the default suggestion markup may be saved here.
CREATE OR REPLACE FUNCTION public.admin_update_pricing_policy(
  p_admin_id uuid,
  p_market_exchange_rate numeric,
  p_fx_buffer_percent numeric,
  p_product_markup_percent numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_settings public.store_settings%rowtype;
BEGIN
  IF p_admin_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.admin_users WHERE user_id=p_admin_id
  ) THEN
    RAISE EXCEPTION USING errcode='42501',message='Administrator access required';
  END IF;
  IF p_product_markup_percent IS NULL
     OR p_product_markup_percent < 0
     OR p_product_markup_percent > 100 THEN
    RAISE EXCEPTION USING errcode='22023',message='نسبة الربح الافتراضية غير صحيحة.';
  END IF;

  UPDATE public.store_settings
     SET product_markup_percent=p_product_markup_percent,
         pricing_updated_at=now(),
         pricing_updated_by=p_admin_id
   WHERE id='main'
   RETURNING * INTO v_settings;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING errcode='P0002',message='إعدادات المتجر الرئيسية غير موجودة.';
  END IF;

  INSERT INTO public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  VALUES(p_admin_id,'pricing_suggestion_default_updated','store_settings','main',
    jsonb_build_object('product_markup_percent',v_settings.product_markup_percent,
      'fx_or_retail_prices_changed',false));

  RETURN jsonb_build_object(
    'market_exchange_rate',v_settings.market_exchange_rate,
    'fx_buffer_percent',v_settings.fx_buffer_percent,
    'product_markup_percent',v_settings.product_markup_percent,
    'pricing_mode','saved_syp_prices_manual_approval',
    'updated_at',v_settings.pricing_updated_at,
    'updated_by',v_settings.pricing_updated_by
  );
END;
$function$;

-- Order snapshots use the saved SYP retail price. The USD value is retained
-- as a reference only and is not multiplied by a retail FX setting.
CREATE OR REPLACE FUNCTION public.set_order_price_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
DECLARE
  v_price_usd numeric;
  v_price_syp numeric;
  v_group text;
  v_category text;
  v_order_rate numeric;
  v_cost_rate numeric;
  v_a_id bigint;
  v_b_id bigint;
  v_batch_at timestamptz;
  v_source_count integer;
  v_row_count integer;
  v_divergence numeric;
  v_fx_status text;
  v_last_success timestamptz;
  v_is_homscard_usd boolean;
BEGIN
  SELECT p.price_usd,p.price_syp,p.catalog_group,p.category
    INTO v_price_usd,v_price_syp,v_group,v_category
    FROM public.products p
   WHERE p.product_code=NEW.product_code AND p.is_active=true;

  IF v_price_syp IS NULL OR v_price_syp <= 0 THEN
    RAISE EXCEPTION 'سعر البيع المعتمد بالليرة غير متوفر لهذا المنتج.';
  END IF;

  NEW.unit_price_syp := v_price_syp;
  NEW.total_price_syp := round(v_price_syp * NEW.quantity,2);
  NEW.unit_price_usd := coalesce(v_price_usd,0);
  NEW.total_price_usd := CASE
    WHEN v_price_usd IS NULL THEN 0
    ELSE round(v_price_usd * NEW.quantity,8)
  END;

  SELECT EXISTS (
    SELECT 1
      FROM public.supplier_products sp
      JOIN public.suppliers su ON su.id=sp.supplier_id
     WHERE sp.product_id=(SELECT p.id FROM public.products p WHERE p.product_code=NEW.product_code)
       AND sp.is_preferred=true
       AND upper(sp.currency)='USD'
       AND lower(trim(su.name))='homscard'
  ) INTO v_is_homscard_usd;

  NEW.supplier_cost_exchange_rate_snapshot := NULL;
  NEW.supplier_cost_fx_source_a_id := NULL;
  NEW.supplier_cost_fx_source_b_id := NULL;
  NEW.supplier_cost_fx_captured_at := NULL;

  IF v_is_homscard_usd THEN
    SELECT status,last_success_at INTO v_fx_status,v_last_success
      FROM public.fx_rate_state WHERE id='main';

    SELECT avg(s.sell_new),
      max(s.id) FILTER (WHERE s.provider='Liraty'),
      max(s.id) FILTER (WHERE s.provider='LiraScope'),
      max(s.fetched_at),
      count(DISTINCT s.provider)::integer,
      count(*)::integer,
      CASE WHEN avg(s.sell_new)>0
        THEN (max(s.sell_new)-min(s.sell_new))/avg(s.sell_new)*100
        ELSE NULL END
    INTO v_cost_rate,v_a_id,v_b_id,v_batch_at,v_source_count,v_row_count,v_divergence
    FROM public.fx_rate_snapshots s
    WHERE s.city='damascus' AND s.currency='USD'
      AND s.provider IN ('Liraty','LiraScope')
      AND s.fetched_at=(
        SELECT max(x.fetched_at) FROM public.fx_rate_snapshots x
         WHERE x.city='damascus' AND x.currency='USD'
           AND x.provider IN ('Liraty','LiraScope')
      )
      AND s.fetched_at>=now()-interval '8 hours'
      AND s.fetched_at<=now()+interval '5 minutes'
      AND s.source_updated_at>=now()-interval '24 hours'
      AND s.source_updated_at<=now()+interval '5 minutes';

    IF v_fx_status<>'success'
       OR v_last_success IS NULL OR v_last_success<v_batch_at
       OR v_source_count<>2 OR v_row_count<>2
       OR v_a_id IS NULL OR v_b_id IS NULL
       OR v_batch_at IS NULL OR v_cost_rate IS NULL OR v_cost_rate<=0
       OR v_divergence IS NULL OR v_divergence>2 THEN
      RAISE EXCEPTION 'تعذر تثبيت سعر السوق لتكلفة المورد من مصدرين حديثين ومتوافقين؛ لم ننشئ الطلب ولم نخصم الرصيد.'
        USING errcode='55000';
    END IF;

    NEW.supplier_cost_exchange_rate_snapshot := round(v_cost_rate,6);
    NEW.supplier_cost_fx_source_a_id := v_a_id;
    NEW.supplier_cost_fx_source_b_id := v_b_id;
    NEW.supplier_cost_fx_captured_at := v_batch_at;
    v_order_rate := v_cost_rate;
  ELSE
    SELECT s.exchange_rate/100.0 INTO v_order_rate
      FROM public.store_settings s WHERE s.id='main';
  END IF;

  IF v_order_rate IS NULL OR v_order_rate<=0 THEN
    RAISE EXCEPTION 'سعر الصرف المرجعي غير متوفر لتسجيل الطلب.';
  END IF;
  NEW.exchange_rate := v_order_rate;
  RETURN NEW;
END;
$function$;

-- Force USD supplier-cost conversion to the immutable order-time market snapshot
-- for both automated and manual fulfilment paths. Legacy orders keep their old rate.
CREATE OR REPLACE FUNCTION public.apply_order_supplier_cost_fx_to_fulfillment()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
DECLARE
  v_snapshot numeric;
BEGIN
  IF upper(coalesce(NEW.supplier_cost_currency,''))<>'USD' THEN
    RETURN NEW;
  END IF;
  SELECT o.supplier_cost_exchange_rate_snapshot
    INTO v_snapshot FROM public.orders o WHERE o.id=NEW.order_id;
  IF v_snapshot IS NOT NULL AND v_snapshot>0 THEN
    NEW.supplier_cost_exchange_rate := v_snapshot;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS order_fulfillment_apply_order_cost_fx ON public.order_fulfillment;
CREATE TRIGGER order_fulfillment_apply_order_cost_fx
BEFORE INSERT OR UPDATE OF supplier_cost_currency,supplier_cost_exchange_rate
ON public.order_fulfillment
FOR EACH ROW
EXECUTE FUNCTION public.apply_order_supplier_cost_fx_to_fulfillment();

-- Prevent any later rewrite of the captured FX evidence.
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
      USING errcode='55000';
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
