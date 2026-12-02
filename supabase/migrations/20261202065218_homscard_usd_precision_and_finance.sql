-- Preserve the exact agreed 1% HomsCard telecom margin through checkout and finance.
-- Widen USD amounts only; existing values remain numerically unchanged.
ALTER TABLE public.products
  ALTER COLUMN price_usd TYPE numeric(20,8) USING price_usd::numeric(20,8);
ALTER TABLE public.orders
  ALTER COLUMN total_price_usd TYPE numeric(20,8) USING total_price_usd::numeric(20,8);
ALTER TABLE public.wallets
  ALTER COLUMN balance_usd TYPE numeric(20,8) USING balance_usd::numeric(20,8);
ALTER TABLE public.wallet_transactions
  ALTER COLUMN amount TYPE numeric(20,8) USING amount::numeric(20,8);
ALTER TABLE private.baran_payment_intents
  ALTER COLUMN amount TYPE numeric(20,8) USING amount::numeric(20,8);
ALTER TABLE public.admin_finance_entries
  ALTER COLUMN unit_sale_price TYPE numeric(20,8) USING unit_sale_price::numeric(20,8),
  ALTER COLUMN unit_cost_price TYPE numeric(20,8) USING unit_cost_price::numeric(20,8),
  ALTER COLUMN amount TYPE numeric(20,8) USING amount::numeric(20,8),
  ALTER COLUMN cost_amount TYPE numeric(20,8) USING cost_amount::numeric(20,8);

-- Keep 8-decimal USD snapshots for HomsCard products while preserving legacy
-- rounding for every other catalog group.
CREATE OR REPLACE FUNCTION public.set_order_price_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  current_rate numeric;
  current_price numeric;
  product_group text;
  market_rate numeric;
  fx_buffer numeric;
BEGIN
  SELECT p.price_usd, p.catalog_group
    INTO current_price, product_group
    FROM public.products p
   WHERE p.product_code = new.product_code
     AND p.is_active = true;

  IF current_price IS NULL OR current_price <= 0 THEN
    RAISE EXCEPTION 'Product is unavailable or has no valid USD price';
  END IF;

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

  IF current_rate IS NULL OR current_rate <= 0 THEN
    RAISE EXCEPTION 'Store exchange rate is unavailable';
  END IF;

  new.exchange_rate := current_rate;
  new.unit_price_usd := current_price;
  new.unit_price_syp := round(current_price * current_rate);
  new.total_price_usd := CASE
    WHEN product_group IN ('homscard_variable','homscard_fixed')
      THEN round(current_price * new.quantity, 8)
    ELSE round(current_price * new.quantity, 4)
  END;
  new.total_price_syp := round(current_price * current_rate * new.quantity, 2);
  RETURN new;
END;
$function$;

-- Preserve precise USD sale/cost values for telecom only. Other categories
-- retain the existing two-decimal finance posting behavior.
CREATE OR REPLACE FUNCTION public.baran_sync_completed_order_finance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_f public.order_fulfillment%rowtype;
  v_admin_id uuid;
  v_product_name text;
  v_product_category text;
  v_rate numeric;
  v_cost_usd numeric;
  v_cost_syp numeric;
  v_sale_usd numeric;
  v_sale_syp numeric;
  v_usd_scale integer;
BEGIN
  IF tg_op = 'UPDATE' AND old.status = 'completed' AND new.status <> 'completed' THEN
    RAISE EXCEPTION 'لا يمكن تغيير طلب مكتمل بعد ترحيله للحسابات المالية. يلزم إجراء تسوية مالية منفصلة.';
  END IF;

  IF new.status <> 'completed' THEN
    RETURN new;
  END IF;

  SELECT * INTO v_f FROM public.order_fulfillment
  WHERE order_id = new.id FOR UPDATE;

  IF NOT FOUND OR v_f.supplier_total_cost IS NULL
     OR v_f.supplier_cost_currency NOT IN ('USD','SYP')
     OR coalesce(v_f.supplier_cost_exchange_rate,0) <= 0 THEN
    RAISE EXCEPTION 'سجّل تكلفة المورد وعملة التكلفة وسعر الصرف قبل إكمال الطلب.';
  END IF;

  SELECT user_id INTO v_admin_id FROM public.admin_users
  ORDER BY created_at ASC NULLS LAST LIMIT 1;
  IF v_admin_id IS NULL THEN
    RAISE EXCEPTION 'تعذر تحديد حساب المدير لترحيل الحركة المالية.';
  END IF;

  SELECT p.name,p.category INTO v_product_name,v_product_category
  FROM public.products p WHERE p.product_code = new.product_code LIMIT 1;
  v_product_name := coalesce(v_product_name, new.product_code);
  v_usd_scale := CASE WHEN v_product_category='telecom' THEN 8 ELSE 2 END;

  v_rate := v_f.supplier_cost_exchange_rate;
  IF v_f.supplier_cost_currency = 'USD' THEN
    v_cost_usd := round(v_f.supplier_total_cost,v_usd_scale);
    v_cost_syp := round(v_f.supplier_total_cost * v_rate,2);
  ELSE
    v_cost_syp := round(v_f.supplier_total_cost,2);
    v_cost_usd := round(v_f.supplier_total_cost / v_rate,v_usd_scale);
  END IF;

  v_sale_usd := round(coalesce(new.total_price_usd,0),v_usd_scale);
  v_sale_syp := round(coalesce(new.total_price_syp,0),2);
  IF v_sale_usd <= 0 OR v_sale_syp <= 0 THEN
    RAISE EXCEPTION 'أسعار الطلب بالدولار والليرة غير مكتملة؛ لم يتم ترحيل الربح.';
  END IF;

  INSERT INTO public.admin_finance_entries(
    entry_type,title,product_name,quantity,unit_sale_price,unit_cost_price,
    amount,cost_amount,currency,created_by,order_id
  )
  VALUES
    ('sale','بيع طلب مكتمل #' || left(new.id::text,8),v_product_name,new.quantity,
     round(v_sale_usd / new.quantity,8),round(v_cost_usd / new.quantity,8),
     v_sale_usd,v_cost_usd,'USD',v_admin_id,new.id),
    ('sale','بيع طلب مكتمل #' || left(new.id::text,8),v_product_name,new.quantity,
     round(v_sale_syp / new.quantity,8),round(v_cost_syp / new.quantity,8),
     v_sale_syp,v_cost_syp,'SYP',v_admin_id,new.id)
  ON CONFLICT (order_id,currency) WHERE order_id IS NOT NULL DO NOTHING;

  INSERT INTO public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  VALUES(v_admin_id,'order_finance_auto_post','order',new.id::text,
    jsonb_build_object('usd_sale',v_sale_usd,'usd_cost',v_cost_usd,
      'syp_sale',v_sale_syp,'syp_cost',v_cost_syp));

  RETURN new;
END;
$function$;

-- Recalculate only hidden/inactive HomsCard telecom drafts at the exact 1% margin.
UPDATE public.products p
SET markup_percent = 1.000,
    price_usd = round(sp.unit_cost * 1.01, 8),
    price_syp = round(
      round(sp.unit_cost * 1.01, 8)
      * ss.market_exchange_rate
      * (1 + ss.fx_buffer_percent / 100) / 100,
      2
    ),
    updated_at = now()
FROM public.supplier_products sp
JOIN public.suppliers su ON su.id = sp.supplier_id
CROSS JOIN public.store_settings ss
WHERE sp.product_id = p.id
  AND su.name = 'HomsCard'
  AND sp.is_preferred = true
  AND sp.currency = 'USD'
  AND sp.unit_cost > 0
  AND p.category = 'telecom'
  AND p.is_active = false
  AND p.catalog_visible = false
  AND ss.id = 'main';
