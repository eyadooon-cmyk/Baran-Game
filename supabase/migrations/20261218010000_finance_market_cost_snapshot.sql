-- Separate supplier accounting FX from the protected customer sale rate.
-- supplier_cost_exchange_rate is expressed in NEW SYP per USD (e.g. 158.50),
-- while fx_rate_snapshots.sell_old is stored in OLD SYP (e.g. 15850).

ALTER TABLE public.order_fulfillment
  ADD COLUMN IF NOT EXISTS supplier_cost_fx_provider text,
  ADD COLUMN IF NOT EXISTS supplier_cost_fx_fetched_at timestamptz,
  ADD COLUMN IF NOT EXISTS finance_conversion_status text NOT NULL DEFAULT 'legacy_unverified';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.order_fulfillment'::regclass
      AND conname = 'order_fulfillment_finance_conversion_status_check'
  ) THEN
    ALTER TABLE public.order_fulfillment
      ADD CONSTRAINT order_fulfillment_finance_conversion_status_check
      CHECK (finance_conversion_status IN ('complete','pending_fx','legacy_unverified'));
  END IF;
END $$;

COMMENT ON COLUMN public.order_fulfillment.supplier_cost_exchange_rate IS
  'For rows finalized after 2026-12-18: live market FX at supplier fulfillment, NEW SYP per USD. Pre-existing rows retain their historical value and are marked legacy_unverified; do not assume it is a market rate.';
COMMENT ON COLUMN public.order_fulfillment.supplier_cost_fx_provider IS
  'FX providers used for the supplier-cost conversion snapshot.';
COMMENT ON COLUMN public.order_fulfillment.supplier_cost_fx_fetched_at IS
  'Oldest fetched_at among the agreeing FX provider snapshots used for supplier-cost conversion.';
COMMENT ON COLUMN public.order_fulfillment.finance_conversion_status IS
  'complete when both currency ledgers can be computed; pending_fx when fulfillment succeeded but a trusted live FX quote was unavailable; legacy_unverified for pre-migration rows whose historical FX provenance is not established.';

CREATE OR REPLACE FUNCTION public.baran_supplier_finalize_order(
  p_order_id uuid,
  p_result text,
  p_supplier_reference text DEFAULT NULL,
  p_supplier_unit_cost numeric DEFAULT NULL,
  p_cost_currency text DEFAULT NULL,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_order public.orders%rowtype;
  v_f public.order_fulfillment%rowtype;
  v_total_cost numeric;
  v_refund jsonb;
  v_attempt_id uuid;
  v_attempt_uuid uuid;
  v_attempt_status text;
  v_market_rate numeric;
  v_fx_provider text;
  v_fx_fetched_at timestamptz;
BEGIN
  IF p_order_id IS NULL OR p_result NOT IN ('succeeded','failed','unknown') THEN
    RAISE EXCEPTION 'نتيجة المورد غير صالحة' USING errcode='22023';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id=p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'الطلب غير موجود' USING errcode='P0002'; END IF;

  SELECT * INTO v_f FROM public.order_fulfillment WHERE order_id=p_order_id FOR UPDATE;
  IF NOT FOUND OR v_f.supplier_id IS NULL OR v_f.supplier_order_uuid IS NULL THEN
    RAISE EXCEPTION 'لا توجد هوية مورد موثقة لهذا الطلب' USING errcode='55000';
  END IF;

  SELECT a.id,a.supplier_order_uuid,a.attempt_status
    INTO v_attempt_id,v_attempt_uuid,v_attempt_status
    FROM private.baran_supplier_order_attempts a
   WHERE a.order_id=p_order_id AND a.supplier_id=v_f.supplier_id
   ORDER BY a.attempt_number DESC LIMIT 1 FOR UPDATE;

  IF v_attempt_id IS NULL OR v_attempt_uuid IS DISTINCT FROM v_f.supplier_order_uuid THEN
    RAISE EXCEPTION 'محاولة المورد لا تطابق UUID المسجل للطلب' USING errcode='55000';
  END IF;

  IF v_attempt_status='succeeded' AND p_result<>'succeeded' THEN
    RAISE EXCEPTION 'تم تسجيل نجاح المورد مسبقاً ولا يمكن تحويل الطلب إلى فشل' USING errcode='55000';
  END IF;

  IF v_f.refund_status='completed' OR v_f.dispatch_state='refunded' THEN
    RETURN jsonb_build_object('success',true,'duplicate',true,'result','refunded');
  END IF;
  IF v_order.status='completed' THEN
    RETURN jsonb_build_object('success',true,'duplicate',true,'result','succeeded');
  END IF;

  IF p_result='unknown' THEN
    UPDATE private.baran_supplier_order_attempts
       SET attempt_status='unknown',
           error_message=left(coalesce(p_reason,'نتيجة المورد غير محسومة'),500)
     WHERE id=v_attempt_id;

    UPDATE public.order_fulfillment
       SET supplier_status='processing',dispatch_state='awaiting_result',
           next_retry_at=now()+interval '1 minute',
           failure_reason=left(coalesce(p_reason,'بانتظار تأكيد المورد'),500),
           updated_at=now()
     WHERE order_id=p_order_id;

    IF v_order.status<>'awaiting_supplier' THEN
      UPDATE public.orders SET status='awaiting_supplier' WHERE id=p_order_id;
      INSERT INTO public.order_status_events(order_id,old_status,new_status,customer_message)
      VALUES(p_order_id,v_order.status,'awaiting_supplier',
        'نتيجة المورد غير محسومة؛ نتحقق من العملية قبل أي إعادة إرسال أو استرداد.');
    END IF;

    RETURN jsonb_build_object('success',true,'result','unknown','refunded',false,
      'message','تم تعليق الطلب للتحقق. لم يتم استرداد المبلغ أو إعادة الإرسال.');
  ELSIF p_result='failed' THEN
    UPDATE private.baran_supplier_order_attempts
       SET attempt_status='failed',
           supplier_reference=nullif(btrim(coalesce(p_supplier_reference,'')),''),
           error_message=left(coalesce(p_reason,'أكد المورد فشل التنفيذ'),500),
           completed_at=now()
     WHERE id=v_attempt_id;

    UPDATE public.order_fulfillment
       SET supplier_status='failed',dispatch_state='failed',
           refund_status='pending',
           failure_reason=left(coalesce(p_reason,'أكد المورد فشل التنفيذ'),500),
           updated_at=now()
     WHERE order_id=p_order_id;

    v_refund:=public.baran_refund_failed_supplier_order(
      p_order_id,coalesce(p_reason,'أكد المورد فشل التنفيذ')
    );
    RETURN jsonb_build_object('success',true,'result','failed','refund',v_refund);
  ELSE
    IF p_supplier_reference IS NULL OR length(btrim(p_supplier_reference))<1
       OR length(p_supplier_reference)>160
       OR p_supplier_unit_cost IS NULL OR p_supplier_unit_cost<0
       OR p_cost_currency IS NULL OR p_cost_currency NOT IN ('USD','SYP') THEN
      RAISE EXCEPTION 'بيانات نجاح المورد أو تكلفة التنفيذ غير مكتملة' USING errcode='22023';
    END IF;

    -- Mirror the existing finance preview policy: two recent agreeing sources,
    -- using sell_old / 100 because sell_old is stored in old SYP.
    SELECT round(avg(q.sell_old)/100,6),
           string_agg(q.provider, ',' ORDER BY q.provider),
           min(q.fetched_at)
      INTO v_market_rate,v_fx_provider,v_fx_fetched_at
      FROM (
        SELECT DISTINCT ON (provider) provider,sell_old,source_updated_at,fetched_at
          FROM public.fx_rate_snapshots
         WHERE city='damascus' AND currency='USD'
           AND provider IN ('Liraty','LiraScope')
         ORDER BY provider,fetched_at DESC
      ) q
     HAVING count(*)=2
        AND count(q.source_updated_at)=2
        AND min(q.sell_old)>0
        AND min(q.fetched_at)>=now()-interval '8 hours'
        AND max(q.fetched_at)<=now()
        AND min(q.source_updated_at)>=now()-interval '8 hours'
        AND max(q.source_updated_at)<=now()
        AND abs(max(q.sell_old)-min(q.sell_old))
            / nullif(avg(q.sell_old),0)*100 <= 2;

    v_total_cost:=round(p_supplier_unit_cost*v_order.quantity,8);

    UPDATE private.baran_supplier_order_attempts
       SET attempt_status='succeeded',
           supplier_reference=p_supplier_reference,
           http_status=200,error_message=null,completed_at=now()
     WHERE id=v_attempt_id;

    UPDATE public.order_fulfillment
       SET supplier_reference=p_supplier_reference,
           supplier_status='completed',
           supplier_unit_cost=p_supplier_unit_cost,
           supplier_total_cost=v_total_cost,
           supplier_cost_currency=p_cost_currency,
           supplier_cost_exchange_rate=v_market_rate,
           supplier_cost_fx_provider=v_fx_provider,
           supplier_cost_fx_fetched_at=v_fx_fetched_at,
           finance_conversion_status=CASE WHEN v_market_rate>0 THEN 'complete' ELSE 'pending_fx' END,
           dispatch_state='succeeded',
           refund_status='not_required',
           next_retry_at=null,failure_reason=null,updated_at=now()
     WHERE order_id=p_order_id;

    -- No FX quote must never block a confirmed supplier success or customer completion.
    UPDATE public.orders SET status='completed' WHERE id=p_order_id;
    INSERT INTO public.order_status_events(order_id,old_status,new_status,customer_message)
    VALUES(p_order_id,v_order.status,'completed','تم تنفيذ طلبك بنجاح لدى المورد.');

    RETURN jsonb_build_object('success',true,'result','succeeded',
      'supplier_reference',p_supplier_reference,
      'supplier_total_cost',v_total_cost,'cost_currency',p_cost_currency,
      'finance_conversion_status',CASE WHEN v_market_rate>0 THEN 'complete' ELSE 'pending_fx' END);
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.baran_supplier_finalize_order(uuid,text,text,numeric,text,text)
  FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.baran_supplier_finalize_order(uuid,text,text,numeric,text,text)
  TO service_role;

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
     OR v_f.supplier_cost_currency IS NULL
     OR v_f.supplier_cost_currency NOT IN ('USD','SYP') THEN
    RAISE EXCEPTION 'سجّل تكلفة المورد وعملة التكلفة قبل إكمال الطلب.';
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

  v_rate := CASE WHEN v_f.supplier_cost_exchange_rate>0 THEN v_f.supplier_cost_exchange_rate ELSE NULL END;
  IF v_f.supplier_cost_currency = 'USD' THEN
    v_cost_usd := round(v_f.supplier_total_cost,v_usd_scale);
    IF v_rate IS NOT NULL AND v_rate>0 THEN
      v_cost_syp := round(v_f.supplier_total_cost*v_rate,2);
    END IF;
  ELSE
    v_cost_syp := round(v_f.supplier_total_cost,2);
    IF v_rate IS NOT NULL AND v_rate>0 THEN
      v_cost_usd := round(v_f.supplier_total_cost/v_rate,v_usd_scale);
    END IF;
  END IF;

  v_sale_usd := round(coalesce(new.total_price_usd,0),v_usd_scale);
  v_sale_syp := round(coalesce(new.total_price_syp,0),2);
  IF v_sale_usd<=0 OR v_sale_syp<=0 THEN
    RAISE EXCEPTION 'أسعار الطلب بالدولار والليرة غير مكتملة؛ لم يتم ترحيل الربح.';
  END IF;

  -- Always post the native-currency result; post the converted currency only
  -- when a trusted fulfillment-time market FX snapshot exists.
  IF v_cost_usd IS NOT NULL THEN
    INSERT INTO public.admin_finance_entries(
      entry_type,title,product_name,quantity,unit_sale_price,unit_cost_price,
      amount,cost_amount,currency,created_by,order_id
    )
    VALUES(
      'sale','بيع طلب مكتمل #' || left(new.id::text,8),v_product_name,new.quantity,
      round(v_sale_usd/new.quantity,8),round(v_cost_usd/new.quantity,8),
      v_sale_usd,v_cost_usd,'USD',v_admin_id,new.id
    )
    ON CONFLICT (order_id,currency) WHERE order_id IS NOT NULL DO NOTHING;
  END IF;

  IF v_cost_syp IS NOT NULL THEN
    INSERT INTO public.admin_finance_entries(
      entry_type,title,product_name,quantity,unit_sale_price,unit_cost_price,
      amount,cost_amount,currency,created_by,order_id
    )
    VALUES(
      'sale','بيع طلب مكتمل #' || left(new.id::text,8),v_product_name,new.quantity,
      round(v_sale_syp/new.quantity,8),round(v_cost_syp/new.quantity,8),
      v_sale_syp,v_cost_syp,'SYP',v_admin_id,new.id
    )
    ON CONFLICT (order_id,currency) WHERE order_id IS NOT NULL DO NOTHING;
  END IF;

  UPDATE public.order_fulfillment
     SET finance_conversion_status=CASE
       WHEN v_rate IS NOT NULL AND v_rate>0 THEN 'complete'
       ELSE 'pending_fx'
     END
   WHERE order_id=new.id;

  -- Audit only the first transition into completed; repeated completed-status
  -- updates may re-run this trigger but must not duplicate the audit event.
  IF TG_OP='UPDATE' AND OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
    VALUES(v_admin_id,'order_finance_auto_post','order',new.id::text,
      jsonb_build_object('usd_sale',v_sale_usd,'usd_cost',v_cost_usd,
        'syp_sale',v_sale_syp,'syp_cost',v_cost_syp,
        'supplier_cost_market_rate',v_rate,
        'finance_conversion_status',CASE WHEN v_rate IS NOT NULL AND v_rate>0 THEN 'complete' ELSE 'pending_fx' END));
  END IF;

  RETURN new;
END;
$function$;
