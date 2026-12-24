-- BARAN pricing/accounting separation.
-- Retail prices are saved in SYP and never recalculated from FX automatically.
-- Supplier USD costs use a two-source market-rate snapshot captured per new order.
-- Existing orders and finance entries are intentionally untouched.
-- Legacy protected-rate settings are ignored for retail pricing and supplier-cost accounting.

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

COMMENT ON COLUMN public.fx_rate_state.applied_rate_old IS
  'Latest verified two-source market sell rate in old SYP per USD; not a retail protection rate or a customer price setting.';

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

-- A default markup change updates inherited suggestion metadata only.
-- The retail-price triggers below are inert, so this never changes sale prices.
CREATE OR REPLACE FUNCTION public.sync_default_product_markup()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  IF NEW.product_markup_percent IS NOT DISTINCT FROM OLD.product_markup_percent THEN
    RETURN NEW;
  END IF;

  UPDATE public.products p
     SET markup_percent = NEW.product_markup_percent,
         updated_at = now()
   WHERE p.markup_percent = OLD.product_markup_percent
     AND p.category IN ('game','app','ai','vpn','gift_card')
     AND EXISTS (
       SELECT 1
         FROM public.supplier_products sp
         JOIN public.suppliers su ON su.id=sp.supplier_id
        WHERE sp.product_id=p.id
          AND su.name='HomsCard'
          AND sp.is_preferred=true
          AND upper(sp.currency)='USD'
          AND sp.unit_cost>0
     );
  RETURN NEW;
END;
$function$;

-- Retail prices must be entered explicitly in SYP. Keep this trigger function
-- for compatibility with the existing trigger binding, but never derive retail
-- prices from a market or legacy exchange-rate field.
CREATE OR REPLACE FUNCTION public.set_product_price_syp_new_currency()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  RETURN NEW;
END;
$function$;

-- Supplier-cost changes must never rewrite the saved SYP retail price.
-- Telecom keeps its separate internal USD cost guard; update only that non-customer
-- reference upward when the preferred HomsCard USD cost rises.
CREATE OR REPLACE FUNCTION public.sync_homscard_product_usd_price()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  IF NEW.is_preferred IS TRUE
     AND upper(coalesce(NEW.currency,''))='USD'
     AND NEW.unit_cost>0 THEN
    UPDATE public.products p
       SET price_usd=greatest(coalesce(p.price_usd,0),round(NEW.unit_cost*1.02,8)),
           updated_at=now()
      FROM public.suppliers su
     WHERE p.id=NEW.product_id
       AND su.id=NEW.supplier_id
       AND lower(trim(su.name))='homscard'
       AND p.category='telecom'
       AND coalesce(p.price_usd,0)<round(NEW.unit_cost*1.02,8);
  END IF;
  RETURN NEW;
END;
$function$;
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

    IF v_fx_status IS NULL OR v_fx_status NOT IN ('success','rate_decrease_pending')
       OR v_last_success IS NULL OR v_last_success<v_batch_at
       OR v_last_success>now()+interval '5 minutes'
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
  -- Internal USD revenue is the order-time equivalent of the saved SYP retail price.
  -- This keeps the historical USD ledger aligned with the actual fixed SYP sale price.
  IF v_is_homscard_usd THEN
    NEW.unit_price_usd := round(v_price_syp / v_cost_rate,8);
    NEW.total_price_usd := round(NEW.unit_price_usd * NEW.quantity,8);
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


-- The deployed gateway now calls only the overload that receives the
-- supplier's verified live USD unit cost. Retire service-role access to the
-- legacy overload that cannot receive that evidence, preventing a bypass.
REVOKE ALL ON FUNCTION public.baran_create_homscard_selected_order(
  uuid,text,integer,text,text,uuid
) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_create_homscard_selected_order(
  uuid,text,integer,text,text,uuid,numeric
) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.baran_create_homscard_selected_order(
  uuid,text,integer,text,text,uuid,numeric
) TO service_role;

-- Align the service-role selected-checkout overload with the same accounting rule.
-- It receives the supplier's verified live USD unit cost from the gateway.
-- Retail SYP is read from the saved product price; the FX snapshot is used only
-- to validate that the saved sale price still covers supplier cost at order time.
DO $baran_checkout$
DECLARE
  v_definition text;
  v_old_pricing text := $old$
  SELECT coalesce(v_product.markup_percent,CASE WHEN v_product.category='telecom' THEN 2 ELSE ss.product_markup_percent END),
         CASE WHEN v_product.category='telecom' THEN 1.5 ELSE ss.market_exchange_rate*(1+ss.fx_buffer_percent/100)/100 END
    INTO v_markup,v_rate
    FROM public.store_settings ss WHERE ss.id='main';
  IF v_markup IS NULL OR v_markup<0 OR v_rate IS NULL OR v_rate<=0 THEN
    RAISE EXCEPTION 'إعدادات التسعير غير صالحة' USING errcode='22023';
  END IF;
  v_expected_sale:=CASE WHEN v_product_type='quantity' OR v_product.category='telecom'
    THEN round(v_cost*(1+v_markup/100),8)
    ELSE round(v_cost*(1+v_markup/100),2) END;
  IF v_product.price_usd+0.00000001<v_expected_sale
     OR v_product.price_syp+0.001 < (CASE WHEN v_product.category='telecom' THEN ceil(v_expected_sale*150) ELSE round(v_expected_sale*v_rate,2) END) THEN
    RAISE EXCEPTION 'سعر البيع أقل من تكلفة المورد والهامش واحتياط الصرف؛ أوقفنا الطلب قبل الخصم' USING errcode='55000';
  END IF;
  IF v_product.category='telecom' AND abs(v_markup-2)>0.000001 THEN
    RAISE EXCEPTION 'منتجات الاتصالات يجب أن تبقى على هامش 2%% محسوب بدقة قبل الشراء' USING errcode='55000';
  END IF;
  v_sale_unit:=greatest(v_product.price_usd,v_expected_sale);
$old$;
  v_new_pricing text := $new$
  SELECT coalesce(v_product.markup_percent,CASE WHEN v_product.category='telecom' THEN 2 ELSE ss.product_markup_percent END)
    INTO v_markup
    FROM public.store_settings ss WHERE ss.id='main';
  IF v_markup IS NULL OR v_markup<0 THEN
    RAISE EXCEPTION 'إعدادات هامش الربح غير صالحة' USING errcode='22023';
  END IF;
  -- Telecom's separate product-margin guard is retained; no FX protection is used.
  IF v_product.category='telecom' THEN
    v_expected_sale:=round(v_cost*(1+v_markup/100),8);
    IF abs(v_markup-2)>0.000001 OR v_product.price_usd+0.00000001<v_expected_sale THEN
      RAISE EXCEPTION 'سعر الاتصالات لا يغطي تكلفة المورد والهامش المعتمد؛ أوقفنا الطلب قبل الخصم' USING errcode='55000';
    END IF;
  END IF;
  v_sale_unit:=v_product.price_usd;
$new$;
  v_old_currency text := $old$ OR p_payment_currency IS NULL OR p_payment_currency NOT IN ('USD','SYP') $old$;
  v_new_currency text := $new$ OR p_payment_currency IS NULL OR upper(p_payment_currency) <> 'SYP' $new$;
  v_old_insert text := $old$
  ) VALUES(p_user_id,p_product_code,v_player,p_quantity,p_payment_currency,p_request_id)
  RETURNING * INTO v_order;
$old$;
  v_new_insert text := $new$
  ) VALUES(p_user_id,p_product_code,v_player,p_quantity,p_payment_currency,p_request_id)
  RETURNING * INTO v_order;

  IF v_order.supplier_cost_exchange_rate_snapshot IS NULL
     OR v_order.supplier_cost_exchange_rate_snapshot<=0 THEN
    RAISE EXCEPTION 'لم يتم تثبيت سعر السوق لتكلفة المورد؛ لم نخصم رصيداً.'
      USING errcode='55000';
  END IF;
  IF v_product.price_syp+0.001 <
       round(v_cost*v_order.supplier_cost_exchange_rate_snapshot,2) THEN
    RAISE EXCEPTION 'سعر البيع المحفوظ لا يغطي تكلفة المورد بسعر السوق وقت الطلب؛ لم نخصم رصيداً.'
      USING errcode='55000';
  END IF;
$new$;
BEGIN
  SELECT pg_get_functiondef(
    'public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric)'::regprocedure
  ) INTO v_definition;
  IF v_definition IS NULL THEN
    RAISE EXCEPTION 'Selected HomsCard checkout function is missing; refusing unsafe replacement';
  END IF;

  -- Re-running this recovery candidate against a schema that already includes
  -- the finance migration must be a no-op, not a false drift failure.
  IF position(v_new_pricing IN v_definition)>0
     AND position(v_new_currency IN v_definition)>0
     AND position(v_new_insert IN v_definition)>0 THEN
    NULL;
  ELSE
    IF length(v_definition)-length(replace(v_definition,v_old_pricing,''))<>length(v_old_pricing)
       OR length(v_definition)-length(replace(v_definition,v_old_currency,''))<>length(v_old_currency)
       OR length(v_definition)-length(replace(v_definition,v_old_insert,''))<>length(v_old_insert) THEN
      RAISE EXCEPTION 'Selected HomsCard checkout definition drifted; refusing unsafe replacement';
    END IF;
    v_definition:=replace(v_definition,v_old_pricing,v_new_pricing);
    v_definition:=replace(v_definition,v_old_currency,v_new_currency);
    v_definition:=replace(v_definition,v_old_insert,v_new_insert);
    EXECUTE v_definition;
  END IF;
END
$baran_checkout$;


-- Explicit, auditable approval for a single SYP retail-price proposal.
-- It reads the current HomsCard USD mapping and fresh two-source market evidence
-- on the server; it never activates or publishes the product.
CREATE OR REPLACE FUNCTION public.admin_approve_product_syp_price(
  p_admin_id uuid,
  p_product_id uuid,
  p_price_syp numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_product public.products%rowtype;
  v_supplier_cost numeric;
  v_previous_price_syp numeric;
  v_market_rate numeric;
  v_a_id bigint;
  v_b_id bigint;
  v_batch_at timestamptz;
  v_source_count integer;
  v_row_count integer;
  v_divergence numeric;
  v_fx_status text;
  v_last_success timestamptz;
BEGIN
  IF p_admin_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.admin_users WHERE user_id=p_admin_id
  ) THEN
    RAISE EXCEPTION USING errcode='42501',message='Administrator access required';
  END IF;
  IF p_product_id IS NULL OR p_price_syp IS NULL
     OR p_price_syp<=0 OR p_price_syp>1000000000000 THEN
    RAISE EXCEPTION USING errcode='22023',message='سعر البيع المقترح غير صالح.';
  END IF;

  SELECT * INTO v_product
    FROM public.products
   WHERE id=p_product_id
     AND category IN ('game','app','ai','vpn','gift_card')
     AND catalog_group IN ('homscard_fixed','homscard_variable')
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING errcode='P0002',message='المنتج غير موجود أو خارج نطاق اعتماد الأسعار.';
  END IF;

  SELECT sp.unit_cost INTO v_supplier_cost
    FROM public.supplier_products sp
    JOIN public.suppliers su ON su.id=sp.supplier_id
   WHERE sp.product_id=p_product_id
     AND sp.is_preferred=true
     AND upper(sp.currency)='USD'
     AND sp.unit_cost>0
     AND su.is_active=true
     AND lower(trim(su.name))='homscard'
   LIMIT 1;
  IF v_supplier_cost IS NULL OR v_supplier_cost<=0 THEN
    RAISE EXCEPTION USING errcode='55000',message='تكلفة مورد HomsCard بالدولار غير متوفرة لهذا المنتج.';
  END IF;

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
    INTO v_market_rate,v_a_id,v_b_id,v_batch_at,v_source_count,v_row_count,v_divergence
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

  IF v_fx_status NOT IN ('success','rate_decrease_pending')
     OR v_last_success IS NULL OR v_last_success<v_batch_at
     OR v_last_success>now()+interval '5 minutes'
     OR v_last_success<now()-interval '8 hours'
     OR v_source_count<>2 OR v_row_count<>2
     OR v_a_id IS NULL OR v_b_id IS NULL
     OR v_batch_at IS NULL OR v_market_rate IS NULL OR v_market_rate<=0
     OR v_divergence IS NULL OR v_divergence>2 THEN
    RAISE EXCEPTION USING errcode='55000',message='سعر السوق غير موثوق حالياً؛ لم نعتمد السعر.';
  END IF;

  IF p_price_syp+0.001<round(v_supplier_cost*v_market_rate,2) THEN
    RAISE EXCEPTION USING errcode='55000',message='السعر المقترح أقل من تكلفة المورد بسعر السوق؛ لم نعتمده.';
  END IF;

  v_previous_price_syp:=v_product.price_syp;
  UPDATE public.products
     SET price_syp=p_price_syp,updated_at=now()
   WHERE id=p_product_id
   RETURNING * INTO v_product;

  INSERT INTO public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  VALUES(p_admin_id,'product_syp_price_suggestion_approved','products',p_product_id::text,
    jsonb_build_object(
      'previous_price_syp',v_previous_price_syp,
      'approved_price_syp',p_price_syp,
      'supplier_cost_usd',v_supplier_cost,
      'market_rate_new',round(v_market_rate,6),
      'fx_source_a_id',v_a_id,
      'fx_source_b_id',v_b_id,
      'fx_captured_at',v_batch_at,
      'product_activated',false,
      'retail_price_auto_applied',false
    ));

  RETURN jsonb_build_object(
    'approved',true,
    'product_id',v_product.id,
    'product_code',v_product.product_code,
    'price_syp',v_product.price_syp,
    'activated',false,
    'market_rate_new',round(v_market_rate,6),
    'supplier_cost_usd',v_supplier_cost,
    'fx_source_a_id',v_a_id,
    'fx_source_b_id',v_b_id,
    'fx_captured_at',v_batch_at
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_approve_product_syp_price(uuid,uuid,numeric)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_approve_product_syp_price(uuid,uuid,numeric)
  TO service_role;
