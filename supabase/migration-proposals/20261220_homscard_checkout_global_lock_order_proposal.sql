-- PROPOSAL ONLY — NOT A DEPLOYABLE MIGRATION.
-- Generated from the two live production checkout overloads on 2026-12-20.
-- Do not move into supabase/migrations or apply to production until the
-- exact-source isolated PostgreSQL tests, full regression, and mobile smoke pass.

CREATE OR REPLACE FUNCTION public.baran_create_homscard_selected_order(p_user_id uuid, p_product_code text, p_quantity integer, p_payment_currency text, p_player_id text, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_product public.products%rowtype;
  v_supplier_id uuid;
  v_mapping public.supplier_products%rowtype;
  v_audit record;
  v_config private.baran_supplier_api_configs%rowtype;
  v_existing public.orders%rowtype;
  v_order public.orders%rowtype;
  v_player text := nullif(btrim(coalesce(p_player_id,'')),'');
  v_params jsonb;
  v_input jsonb;
  v_product_type text;
  v_min integer;
  v_max integer;
  v_cost numeric;
  v_markup numeric;
  v_rate numeric;
  v_expected_sale numeric;
  v_sale_unit numeric;
  v_amount numeric;
  v_balance numeric;
  v_prepare jsonb;
  v_attempt_id uuid;
  v_supplier_uuid uuid;
  v_supplier_sku text;
  v_transaction_id uuid;
  v_scope record;
  v_game_scope text;
  v_product_id uuid;
BEGIN
  IF p_user_id IS NULL OR p_request_id IS NULL
     OR p_product_code IS NULL OR p_product_code !~ '^[A-Z0-9_]{3,100}$'
     OR p_quantity IS NULL OR p_quantity<1 OR p_quantity>100000000
     OR p_payment_currency IS NULL OR p_payment_currency NOT IN ('USD','SYP')
     OR v_player IS NULL OR length(v_player)<2 OR length(v_player)>100 THEN
    RAISE EXCEPTION 'بيانات الطلب غير صالحة' USING errcode='22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text||':'||p_request_id::text,0));

  SELECT * INTO v_existing
    FROM public.orders
   WHERE user_id=p_user_id AND client_request_id=p_request_id
   FOR UPDATE;
  IF FOUND THEN
    IF v_existing.product_code<>p_product_code OR v_existing.quantity<>p_quantity
       OR v_existing.payment_currency<>p_payment_currency
       OR coalesce(v_existing.player_id,'')<>v_player THEN
      RAISE EXCEPTION 'معرّف الطلب مستخدم لطلب مختلف.' USING errcode='22023';
    END IF;
    SELECT a.id,a.supplier_order_uuid,sp.supplier_sku
      INTO v_attempt_id,v_supplier_uuid,v_supplier_sku
      FROM private.baran_supplier_order_attempts a
      JOIN public.order_fulfillment f ON f.order_id=a.order_id
      JOIN public.supplier_products sp ON sp.product_id=(
        SELECT p.id FROM public.products p WHERE p.product_code=v_existing.product_code
      ) AND sp.supplier_id=f.supplier_id AND sp.is_preferred=true
     WHERE a.order_id=v_existing.id
     ORDER BY a.attempt_number DESC LIMIT 1;
    IF v_attempt_id IS NULL OR v_supplier_uuid IS NULL OR v_supplier_sku IS NULL THEN
      RAISE EXCEPTION 'محاولة المورد السابقة غير مكتملة؛ أوقفنا التكرار للمراجعة' USING errcode='55000';
    END IF;
    RETURN jsonb_build_object('success',true,'duplicate',true,'order_id',v_existing.id,
      'status',v_existing.status,'supplier_order_uuid',v_supplier_uuid,
      'supplier_sku',v_supplier_sku,'quantity',v_existing.quantity);
  END IF;

  -- Global lock order: supplier config -> supplier mapping -> product -> purchase controls.
  -- This matches the Free Fire launch/stop path (config -> products -> controls)
  -- and the HomsCard cost-sync trigger (mapping -> product).

  SELECT s.id INTO v_supplier_id
    FROM public.suppliers s
   WHERE lower(s.name)='homscard' AND s.is_active=true
   LIMIT 1;
  IF v_supplier_id IS NULL THEN
    RAISE EXCEPTION 'مورد HomsCard غير مفعّل' USING errcode='55000';
  END IF;

  SELECT * INTO v_config
    FROM private.baran_supplier_api_configs c
   WHERE c.supplier_id=v_supplier_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'إعدادات تنفيذ HomsCard غير موجودة' USING errcode='55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.suppliers s WHERE s.id=v_supplier_id AND s.is_active=true) THEN
    RAISE EXCEPTION 'مورد HomsCard غير مفعّل' USING errcode='55000';
  END IF;

  -- Resolve the product identifier without a row lock; acquire the mapping
  -- lock before the product lock to serialize safely with the cost-sync trigger.
  SELECT p.id INTO v_product_id
    FROM public.products p
   WHERE p.product_code=p_product_code
     AND p.is_active=true
     AND p.catalog_visible=true
     AND p.category IN ('game','app','ai','vpn','gift_card','subscription','wallet','telecom')
     AND p.catalog_group IN ('homscard_fixed','homscard_variable')
     AND p.price_usd>0 AND p.price_syp>0;
  IF v_product_id IS NULL THEN
    RAISE EXCEPTION 'المنتج غير معتمد أو غير ظاهر للبيع حالياً' USING errcode='55000';
  END IF;

  SELECT * INTO v_mapping
    FROM public.supplier_products sp
   WHERE sp.supplier_id=v_supplier_id AND sp.product_id=v_product_id
     AND sp.is_preferred=true AND sp.currency='USD' AND sp.unit_cost>0
   FOR SHARE;
  IF NOT FOUND OR v_mapping.supplier_sku !~ '^[0-9]{1,10}$' THEN
    RAISE EXCEPTION 'ربط المورد أو رمز SKU غير صالح' USING errcode='55000';
  END IF;

  SELECT * INTO v_product
    FROM public.products p
   WHERE p.id=v_product_id
     AND p.product_code=p_product_code
     AND p.is_active=true
     AND p.catalog_visible=true
     AND p.category IN ('game','app','ai','vpn','gift_card','subscription','wallet','telecom')
     AND p.catalog_group IN ('homscard_fixed','homscard_variable')
     AND p.price_usd>0 AND p.price_syp>0
   FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'المنتج غير معتمد أو غير ظاهر للبيع حالياً' USING errcode='55000';
  END IF;

  -- Resolve the independent game switch from the product code and the latest successful supplier audit.
  -- Free Fire memberships use HOMSCARD_483/484, so the supplier audit category is authoritative for them.
  SELECT CASE
    WHEN v_product.category='game' AND (
      v_product.product_code LIKE 'FREEFIRE_ROBOT_%'
      OR coalesce(a.product_name,'') ~* '(free\\s*fire|فري\\s*فاير)'
      OR coalesce(a.product_data->>'category','') ~* '(free\\s*fire|فري\\s*فاير)'
      OR coalesce(a.page_data->>'text','') ~* '(free\\s*fire|فري\\s*فاير)'
    ) THEN 'freefire'
    WHEN v_product.category='game' AND (
      v_product.product_code LIKE 'PUBG_%'
      OR coalesce(a.product_name,'') ~* '(pubg|ببجي)'
      OR coalesce(a.product_data->>'category','') ~* '(pubg|ببجي)'
      OR coalesce(a.page_data->>'text','') ~* '(pubg|ببجي)'
    ) THEN 'pubg'
    WHEN v_product.category='game' AND (
      v_product.product_code LIKE 'JAWAKER_%'
      OR coalesce(a.product_name,'') ~* '(jawaker|جواكر)'
      OR coalesce(a.product_data->>'category','') ~* '(jawaker|جواكر)'
      OR coalesce(a.page_data->>'text','') ~* '(jawaker|جواكر)'
    ) THEN 'jawaker'
    ELSE NULL
  END
  INTO v_game_scope
  FROM (SELECT 1) seed
  LEFT JOIN LATERAL (
    SELECT ai.product_name,ai.product_data,ai.page_data
      FROM public.baran_homscard_audit_items ai
     WHERE ai.product_id=v_mapping.supplier_sku AND ai.page_status='success'
     ORDER BY ai.updated_at DESC LIMIT 1
  ) a ON true;

  -- Lock game controls in the same global order as the scoped admin stop RPC.
  FOR v_scope IN
    SELECT c.scope,c.scope_key
      FROM private.baran_purchase_controls c
     WHERE (c.scope='store' AND c.scope_key='checkout')
        OR (c.scope='supplier' AND c.scope_key='homscard')
        OR (v_game_scope IS NOT NULL AND c.scope='game' AND c.scope_key=v_game_scope)
        OR (c.scope='product' AND c.scope_key=v_mapping.supplier_sku)
     ORDER BY CASE c.scope
       WHEN 'store' THEN 1
       WHEN 'supplier' THEN 2
       WHEN 'game' THEN 3
       WHEN 'product' THEN 4
       ELSE 5
     END,c.scope_key
     FOR SHARE
  LOOP
    NULL;
  END LOOP;

  IF NOT public.baran_homscard_selected_purchase_allows(v_mapping.supplier_sku) THEN
    RAISE EXCEPTION 'الشراء متوقف: يلزم فتح مفاتيح المتجر والمورد والمنتج المحدد' USING errcode='42501';
  END IF;

  SELECT ai.product_id,ai.product_name,ai.product_data,ai.page_data,ai.updated_at
    INTO v_audit
    FROM public.baran_homscard_audit_items ai
   WHERE ai.product_id=v_mapping.supplier_sku AND ai.page_status='success'
   ORDER BY ai.updated_at DESC LIMIT 1;
  IF NOT FOUND
     OR coalesce((v_audit.product_data->>'available')::boolean,false) IS NOT TRUE
     OR coalesce(v_audit.page_data->>'text','') !~* (CASE WHEN v_product.category='telecom' THEN 'player\s*id|phone|mobile|telephone|رقم\s*الهاتف|رقم\s*الموبايل|رقم\s*الجوال' ELSE 'player\s*id' END) THEN
    RAISE EXCEPTION 'فحص المورد قديم أو المنتج غير متاح أو لا يثبت حقل Player ID' USING errcode='55000';
  END IF;

  v_product_type:=lower(coalesce(v_audit.product_data->>'product_type',''));
  v_params:=CASE WHEN jsonb_typeof(v_audit.product_data->'params')='array'
    THEN v_audit.product_data->'params' ELSE '[]'::jsonb END;
  IF jsonb_array_length(v_params)<>1 OR coalesce(v_params->>0,'') !~* (CASE WHEN v_product.category='telecom' THEN 'player\s*id|phone|mobile|telephone|رقم\s*الهاتف|رقم\s*الموبايل|رقم\s*الجوال' ELSE 'player\s*id' END) THEN
    RAISE EXCEPTION 'هذا المنتج لا يطابق حالياً عقد الشحن المدعوم (حقل Player ID واحد فقط)' USING errcode='55000';
  END IF;

  IF v_product_type='package' THEN
    IF p_quantity<>1 OR v_product.catalog_group<>'homscard_fixed' THEN
      RAISE EXCEPTION 'هذه باقة ثابتة والكمية الصحيحة لها 1' USING errcode='22023';
    END IF;
  ELSIF v_product_type='quantity' THEN
    IF v_product.catalog_group<>'homscard_variable' THEN
      RAISE EXCEPTION 'تصنيف نوع المنتج لا يطابق إعداد الشراء' USING errcode='55000';
    END IF;
    v_min:=nullif(v_audit.product_data#>>'{qty_values,min}','')::integer;
    v_max:=nullif(v_audit.product_data#>>'{qty_values,max}','')::integer;
    IF v_min IS NULL OR v_max IS NULL OR v_min<1 OR v_max<v_min
       OR p_quantity<v_min OR p_quantity>v_max THEN
      RAISE EXCEPTION 'الكمية خارج حدود المورد المحددة' USING errcode='22023';
    END IF;
  ELSE
    RAISE EXCEPTION 'نوع المنتج لدى المورد غير مدعوم للشراء الآلي' USING errcode='55000';
  END IF;

  SELECT nullif(c.product_data->>'price','')::numeric
    INTO v_cost
    FROM public.baran_homscard_catalog_cache c
   WHERE c.product_id=v_mapping.supplier_sku
     AND c.is_present IS TRUE
     AND c.last_seen_at IS NOT NULL
     AND c.last_seen_at >= now()-interval '60 minutes'
     AND coalesce((c.product_data->>'available')::boolean,false) IS TRUE
   ORDER BY c.last_seen_at DESC
   LIMIT 1;
  IF v_cost IS NULL OR v_cost<=0 OR abs(v_cost-v_mapping.unit_cost)>0.000001 THEN
    RAISE EXCEPTION 'تكلفة الربط لا تطابق آخر سعر في كتالوج المورد' USING errcode='55000';
  END IF;

  v_input:=v_mapping.input_schema;
  IF v_input IS NULL OR jsonb_typeof(v_input)<>'array' OR jsonb_array_length(v_input)<>1
     OR (coalesce(v_input->0->>'label','')||' '||coalesce(v_input->0->>'name','')) !~* (CASE WHEN v_product.category='telecom' THEN 'player\s*id|معرف اللاعب|ايدي اللاعب|phone|mobile|telephone|رقم\s*الهاتف|رقم\s*الموبايل|رقم\s*الجوال|معرف الهاتف' ELSE 'player\s*id|معرف اللاعب|ايدي اللاعب' END)
     OR coalesce((v_input->0->>'required')::boolean,false) IS NOT TRUE THEN
    RAISE EXCEPTION 'حقل Player ID في ربط المورد غير معتمد أو غير إلزامي' USING errcode='55000';
  END IF;

  SELECT coalesce(v_product.markup_percent,CASE WHEN v_product.category='telecom' THEN 2 ELSE ss.product_markup_percent END),
         ss.market_exchange_rate*(1+ss.fx_buffer_percent/100)/100
    INTO v_markup,v_rate
    FROM public.store_settings ss WHERE ss.id='main';
  IF v_markup IS NULL OR v_markup<0 OR v_rate IS NULL OR v_rate<=0 THEN
    RAISE EXCEPTION 'إعدادات التسعير غير صالحة' USING errcode='22023';
  END IF;
  v_expected_sale:=CASE WHEN v_product_type='quantity' OR v_product.category='telecom'
    THEN round(v_mapping.unit_cost*(1+v_markup/100),8)
    ELSE round(v_mapping.unit_cost*(1+v_markup/100),2) END;
  IF v_product.price_usd+0.00000001<v_expected_sale
     OR v_product.price_syp+0.001<round(v_expected_sale*v_rate,2) THEN
    RAISE EXCEPTION 'سعر البيع أقل من تكلفة المورد والهامش واحتياط الصرف؛ أوقفنا الطلب قبل الخصم' USING errcode='55000';
  END IF;
  IF v_product.category='telecom' AND (
       abs(v_markup-2)>0.000001 OR abs(v_product.price_usd-v_expected_sale)>0.0000001
     ) THEN
    RAISE EXCEPTION 'منتجات الاتصالات يجب أن تبقى على هامش 2%% محسوب بدقة قبل الشراء' USING errcode='55000';
  END IF;
  v_sale_unit:=greatest(v_product.price_usd,v_expected_sale);

  IF NOT v_config.integration_enabled OR NOT v_config.execution_enabled
     OR v_config.connection_status<>'ready'
     OR v_config.create_order_path<>'/order.php'
     OR v_config.order_status_path<>'/check.php'
     OR v_config.auth_secret_name IS NULL THEN
    RAISE EXCEPTION 'تنفيذ HomsCard غير مفعّل أو غير جاهز؛ لم يتم إنشاء طلب أو خصم رصيد' USING errcode='55000';
  END IF;

  INSERT INTO public.wallets(user_id,balance_usd,balance_syp)
  VALUES(p_user_id,0,0) ON CONFLICT(user_id) DO NOTHING;

  INSERT INTO public.orders(
    user_id,product_code,player_id,quantity,payment_currency,client_request_id
  ) VALUES(p_user_id,p_product_code,v_player,p_quantity,p_payment_currency,p_request_id)
  RETURNING * INTO v_order;

  v_amount:=CASE WHEN p_payment_currency='USD' THEN v_order.total_price_usd ELSE v_order.total_price_syp END;
  SELECT CASE WHEN p_payment_currency='USD' THEN w.balance_usd ELSE w.balance_syp END
    INTO v_balance FROM public.wallets w WHERE w.user_id=p_user_id FOR UPDATE;
  IF v_amount IS NULL OR v_amount<=0 OR v_balance IS NULL OR v_balance<v_amount THEN
    RAISE EXCEPTION 'رصيد محفظتك غير كافٍ لإتمام الطلب';
  END IF;

  UPDATE public.wallets SET
    balance_usd=CASE WHEN p_payment_currency='USD' THEN balance_usd-v_amount ELSE balance_usd END,
    balance_syp=CASE WHEN p_payment_currency='SYP' THEN balance_syp-v_amount ELSE balance_syp END
   WHERE user_id=p_user_id;

  INSERT INTO public.wallet_transactions(user_id,amount,currency,transaction_type,description,order_id)
  VALUES(p_user_id,v_amount,p_payment_currency,'order_payment',
    'دفع منتج HomsCard محدد #'||left(v_order.id::text,8),v_order.id)
  RETURNING id INTO v_transaction_id;

  INSERT INTO public.order_fulfillment(order_id,supplier_status,dispatch_state)
  VALUES(v_order.id,'not_sent','not_queued') ON CONFLICT(order_id) DO NOTHING;

  v_prepare:=public.baran_supplier_prepare_order(v_order.id);
  IF nullif(v_prepare->>'supplier_id','')::uuid IS DISTINCT FROM v_supplier_id THEN
    RAISE EXCEPTION 'اختيار المورد داخل مسار التجهيز لا يطابق HomsCard؛ ألغينا الطلب والخصم';
  END IF;
  IF coalesce((v_prepare->>'queued')::boolean,false) IS NOT TRUE THEN
    RAISE EXCEPTION 'تعذر تجهيز الطلب لدى HomsCard: %',coalesce(v_prepare->>'message','unknown');
  END IF;

  v_attempt_id:=nullif(v_prepare->>'attempt_id','')::uuid;
  SELECT a.supplier_order_uuid INTO v_supplier_uuid
    FROM private.baran_supplier_order_attempts a WHERE a.id=v_attempt_id;
  IF v_attempt_id IS NULL OR v_supplier_uuid IS NULL THEN
    RAISE EXCEPTION 'تعذر إنشاء محاولة مورد أو UUID صالح؛ ألغينا الطلب والخصم' USING errcode='55000';
  END IF;

  UPDATE public.order_fulfillment SET supplier_order_uuid=v_supplier_uuid,updated_at=now()
   WHERE order_id=v_order.id;

  RETURN jsonb_build_object('success',true,'duplicate',false,'order_id',v_order.id,
    'status','awaiting_supplier','amount_charged',v_amount,'payment_currency',p_payment_currency,
    'supplier_order_uuid',v_supplier_uuid,'supplier_sku',v_mapping.supplier_sku,
    'attempt_id',v_attempt_id,'quantity',p_quantity,'product_name',v_product.name,
    'wallet_transaction_id',v_transaction_id);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.baran_create_homscard_selected_order(p_user_id uuid, p_product_code text, p_quantity integer, p_payment_currency text, p_player_id text, p_request_id uuid, p_verified_supplier_unit_cost numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_product public.products%rowtype;
  v_supplier_id uuid;
  v_mapping public.supplier_products%rowtype;
  v_audit record;
  v_config private.baran_supplier_api_configs%rowtype;
  v_existing public.orders%rowtype;
  v_order public.orders%rowtype;
  v_player text := nullif(btrim(coalesce(p_player_id,'')),'');
  v_params jsonb;
  v_input jsonb;
  v_product_type text;
  v_min integer;
  v_max integer;
  v_cost numeric;
  v_markup numeric;
  v_rate numeric;
  v_expected_sale numeric;
  v_sale_unit numeric;
  v_amount numeric;
  v_balance numeric;
  v_prepare jsonb;
  v_attempt_id uuid;
  v_supplier_uuid uuid;
  v_supplier_sku text;
  v_transaction_id uuid;
  v_scope record;
  v_game_scope text;
  v_product_id uuid;
BEGIN
  IF p_user_id IS NULL OR p_request_id IS NULL
     OR p_product_code IS NULL OR p_product_code !~ '^[A-Z0-9_]{3,100}$'
     OR p_quantity IS NULL OR p_quantity<1 OR p_quantity>100000000
     OR p_payment_currency IS NULL OR p_payment_currency NOT IN ('USD','SYP')
     OR v_player IS NULL OR length(v_player)<2 OR length(v_player)>100 THEN
    RAISE EXCEPTION 'بيانات الطلب غير صالحة' USING errcode='22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text||':'||p_request_id::text,0));

  SELECT * INTO v_existing
    FROM public.orders
   WHERE user_id=p_user_id AND client_request_id=p_request_id
   FOR UPDATE;
  IF FOUND THEN
    IF v_existing.product_code<>p_product_code OR v_existing.quantity<>p_quantity
       OR v_existing.payment_currency<>p_payment_currency
       OR coalesce(v_existing.player_id,'')<>v_player THEN
      RAISE EXCEPTION 'معرّف الطلب مستخدم لطلب مختلف.' USING errcode='22023';
    END IF;
    SELECT a.id,a.supplier_order_uuid,sp.supplier_sku
      INTO v_attempt_id,v_supplier_uuid,v_supplier_sku
      FROM private.baran_supplier_order_attempts a
      JOIN public.order_fulfillment f ON f.order_id=a.order_id
      JOIN public.supplier_products sp ON sp.product_id=(
        SELECT p.id FROM public.products p WHERE p.product_code=v_existing.product_code
      ) AND sp.supplier_id=f.supplier_id AND sp.is_preferred=true
     WHERE a.order_id=v_existing.id
     ORDER BY a.attempt_number DESC LIMIT 1;
    IF v_attempt_id IS NULL OR v_supplier_uuid IS NULL OR v_supplier_sku IS NULL THEN
      RAISE EXCEPTION 'محاولة المورد السابقة غير مكتملة؛ أوقفنا التكرار للمراجعة' USING errcode='55000';
    END IF;
    RETURN jsonb_build_object('success',true,'duplicate',true,'order_id',v_existing.id,
      'status',v_existing.status,'supplier_order_uuid',v_supplier_uuid,
      'supplier_sku',v_supplier_sku,'quantity',v_existing.quantity);
  END IF;

  -- Global lock order: supplier config -> supplier mapping -> product -> purchase controls.
  -- This matches the Free Fire launch/stop path (config -> products -> controls)
  -- and the HomsCard cost-sync trigger (mapping -> product).

  SELECT s.id INTO v_supplier_id
    FROM public.suppliers s
   WHERE lower(s.name)='homscard' AND s.is_active=true
   LIMIT 1;
  IF v_supplier_id IS NULL THEN
    RAISE EXCEPTION 'مورد HomsCard غير مفعّل' USING errcode='55000';
  END IF;

  SELECT * INTO v_config
    FROM private.baran_supplier_api_configs c
   WHERE c.supplier_id=v_supplier_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'إعدادات تنفيذ HomsCard غير موجودة' USING errcode='55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.suppliers s WHERE s.id=v_supplier_id AND s.is_active=true) THEN
    RAISE EXCEPTION 'مورد HomsCard غير مفعّل' USING errcode='55000';
  END IF;

  -- Resolve the product identifier without a row lock; acquire the mapping
  -- lock before the product lock to serialize safely with the cost-sync trigger.
  SELECT p.id INTO v_product_id
    FROM public.products p
   WHERE p.product_code=p_product_code
     AND p.is_active=true
     AND p.catalog_visible=true
     AND p.category IN ('game','app','ai','vpn','gift_card','subscription','wallet','telecom')
     AND p.catalog_group IN ('homscard_fixed','homscard_variable')
     AND p.price_usd>0 AND p.price_syp>0;
  IF v_product_id IS NULL THEN
    RAISE EXCEPTION 'المنتج غير معتمد أو غير ظاهر للبيع حالياً' USING errcode='55000';
  END IF;

  SELECT * INTO v_mapping
    FROM public.supplier_products sp
   WHERE sp.supplier_id=v_supplier_id AND sp.product_id=v_product_id
     AND sp.is_preferred=true AND sp.currency='USD' AND sp.unit_cost>0
   FOR SHARE;
  IF NOT FOUND OR v_mapping.supplier_sku !~ '^[0-9]{1,10}$' THEN
    RAISE EXCEPTION 'ربط المورد أو رمز SKU غير صالح' USING errcode='55000';
  END IF;

  SELECT * INTO v_product
    FROM public.products p
   WHERE p.id=v_product_id
     AND p.product_code=p_product_code
     AND p.is_active=true
     AND p.catalog_visible=true
     AND p.category IN ('game','app','ai','vpn','gift_card','subscription','wallet','telecom')
     AND p.catalog_group IN ('homscard_fixed','homscard_variable')
     AND p.price_usd>0 AND p.price_syp>0
   FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'المنتج غير معتمد أو غير ظاهر للبيع حالياً' USING errcode='55000';
  END IF;

  -- Resolve the independent game switch from the product code and the latest successful supplier audit.
  -- Free Fire memberships use HOMSCARD_483/484, so the supplier audit category is authoritative for them.
  SELECT CASE
    WHEN v_product.category='game' AND (
      v_product.product_code LIKE 'FREEFIRE_ROBOT_%'
      OR coalesce(a.product_name,'') ~* '(free\\s*fire|فري\\s*فاير)'
      OR coalesce(a.product_data->>'category','') ~* '(free\\s*fire|فري\\s*فاير)'
      OR coalesce(a.page_data->>'text','') ~* '(free\\s*fire|فري\\s*فاير)'
    ) THEN 'freefire'
    WHEN v_product.category='game' AND (
      v_product.product_code LIKE 'PUBG_%'
      OR coalesce(a.product_name,'') ~* '(pubg|ببجي)'
      OR coalesce(a.product_data->>'category','') ~* '(pubg|ببجي)'
      OR coalesce(a.page_data->>'text','') ~* '(pubg|ببجي)'
    ) THEN 'pubg'
    WHEN v_product.category='game' AND (
      v_product.product_code LIKE 'JAWAKER_%'
      OR coalesce(a.product_name,'') ~* '(jawaker|جواكر)'
      OR coalesce(a.product_data->>'category','') ~* '(jawaker|جواكر)'
      OR coalesce(a.page_data->>'text','') ~* '(jawaker|جواكر)'
    ) THEN 'jawaker'
    ELSE NULL
  END
  INTO v_game_scope
  FROM (SELECT 1) seed
  LEFT JOIN LATERAL (
    SELECT ai.product_name,ai.product_data,ai.page_data
      FROM public.baran_homscard_audit_items ai
     WHERE ai.product_id=v_mapping.supplier_sku AND ai.page_status='success'
     ORDER BY ai.updated_at DESC LIMIT 1
  ) a ON true;

  -- Lock game controls in the same global order as the scoped admin stop RPC.
  FOR v_scope IN
    SELECT c.scope,c.scope_key
      FROM private.baran_purchase_controls c
     WHERE (c.scope='store' AND c.scope_key='checkout')
        OR (c.scope='supplier' AND c.scope_key='homscard')
        OR (v_game_scope IS NOT NULL AND c.scope='game' AND c.scope_key=v_game_scope)
        OR (c.scope='product' AND c.scope_key=v_mapping.supplier_sku)
     ORDER BY CASE c.scope
       WHEN 'store' THEN 1
       WHEN 'supplier' THEN 2
       WHEN 'game' THEN 3
       WHEN 'product' THEN 4
       ELSE 5
     END,c.scope_key
     FOR SHARE
  LOOP
    NULL;
  END LOOP;

  IF NOT public.baran_homscard_selected_purchase_allows(v_mapping.supplier_sku) THEN
    RAISE EXCEPTION 'الشراء متوقف: يلزم فتح مفاتيح المتجر والمورد والمنتج المحدد' USING errcode='42501';
  END IF;

  SELECT ai.product_id,ai.product_name,ai.product_data,ai.page_data,ai.updated_at
    INTO v_audit
    FROM public.baran_homscard_audit_items ai
   WHERE ai.product_id=v_mapping.supplier_sku AND ai.page_status='success'
   ORDER BY ai.updated_at DESC LIMIT 1;
  IF NOT FOUND
     OR coalesce((v_audit.product_data->>'available')::boolean,false) IS NOT TRUE
     OR coalesce(v_audit.page_data->>'text','') !~* (CASE WHEN v_product.category='telecom' THEN 'player\s*id|phone|mobile|telephone|رقم\s*الهاتف|رقم\s*الموبايل|رقم\s*الجوال' ELSE 'player\s*id' END) THEN
    RAISE EXCEPTION 'فحص المورد قديم أو المنتج غير متاح أو لا يثبت حقل Player ID' USING errcode='55000';
  END IF;

  v_product_type:=lower(coalesce(v_audit.product_data->>'product_type',''));
  v_params:=CASE WHEN jsonb_typeof(v_audit.product_data->'params')='array'
    THEN v_audit.product_data->'params' ELSE '[]'::jsonb END;
  IF jsonb_array_length(v_params)<>1 OR coalesce(v_params->>0,'') !~* (CASE WHEN v_product.category='telecom' THEN 'player\s*id|phone|mobile|telephone|رقم\s*الهاتف|رقم\s*الموبايل|رقم\s*الجوال' ELSE 'player\s*id' END) THEN
    RAISE EXCEPTION 'هذا المنتج لا يطابق حالياً عقد الشحن المدعوم (حقل Player ID واحد فقط)' USING errcode='55000';
  END IF;

  IF v_product_type='package' THEN
    IF p_quantity<>1 OR v_product.catalog_group<>'homscard_fixed' THEN
      RAISE EXCEPTION 'هذه باقة ثابتة والكمية الصحيحة لها 1' USING errcode='22023';
    END IF;
  ELSIF v_product_type='quantity' THEN
    IF v_product.catalog_group<>'homscard_variable' THEN
      RAISE EXCEPTION 'تصنيف نوع المنتج لا يطابق إعداد الشراء' USING errcode='55000';
    END IF;
    v_min:=nullif(v_audit.product_data#>>'{qty_values,min}','')::integer;
    v_max:=nullif(v_audit.product_data#>>'{qty_values,max}','')::integer;
    IF v_min IS NULL OR v_max IS NULL OR v_min<1 OR v_max<v_min
       OR p_quantity<v_min OR p_quantity>v_max THEN
      RAISE EXCEPTION 'الكمية خارج حدود المورد المحددة' USING errcode='22023';
    END IF;
  ELSE
    RAISE EXCEPTION 'نوع المنتج لدى المورد غير مدعوم للشراء الآلي' USING errcode='55000';
  END IF;

  IF p_verified_supplier_unit_cost IS NULL
     OR p_verified_supplier_unit_cost<=0
     OR p_verified_supplier_unit_cost::text IN ('NaN','Infinity','-Infinity') THEN
    RAISE EXCEPTION 'سعر HomsCard المباشر غير صالح' USING errcode='22023';
  END IF;
  v_cost:=p_verified_supplier_unit_cost;

  v_input:=v_mapping.input_schema;
  IF v_input IS NULL OR jsonb_typeof(v_input)<>'array' OR jsonb_array_length(v_input)<>1
     OR (coalesce(v_input->0->>'label','')||' '||coalesce(v_input->0->>'name','')) !~* (CASE WHEN v_product.category='telecom' THEN 'player\s*id|معرف اللاعب|ايدي اللاعب|phone|mobile|telephone|رقم\s*الهاتف|رقم\s*الموبايل|رقم\s*الجوال|معرف الهاتف' ELSE 'player\s*id|معرف اللاعب|ايدي اللاعب' END)
     OR coalesce((v_input->0->>'required')::boolean,false) IS NOT TRUE THEN
    RAISE EXCEPTION 'حقل Player ID في ربط المورد غير معتمد أو غير إلزامي' USING errcode='55000';
  END IF;

  SELECT coalesce(v_product.markup_percent,CASE WHEN v_product.category='telecom' THEN 2 ELSE ss.product_markup_percent END),
         ss.market_exchange_rate*(1+ss.fx_buffer_percent/100)/100
    INTO v_markup,v_rate
    FROM public.store_settings ss WHERE ss.id='main';
  IF v_markup IS NULL OR v_markup<0 OR v_rate IS NULL OR v_rate<=0 THEN
    RAISE EXCEPTION 'إعدادات التسعير غير صالحة' USING errcode='22023';
  END IF;
  v_expected_sale:=CASE WHEN v_product_type='quantity' OR v_product.category='telecom'
    THEN round(v_cost*(1+v_markup/100),8)
    ELSE round(v_cost*(1+v_markup/100),2) END;
  IF v_product.price_usd+0.00000001<v_expected_sale
     OR v_product.price_syp+0.001<round(v_expected_sale*v_rate,2) THEN
    RAISE EXCEPTION 'سعر البيع أقل من تكلفة المورد والهامش واحتياط الصرف؛ أوقفنا الطلب قبل الخصم' USING errcode='55000';
  END IF;
  IF v_product.category='telecom' AND (
       abs(v_markup-2)>0.000001 OR abs(v_product.price_usd-v_expected_sale)>0.0000001
     ) THEN
    RAISE EXCEPTION 'منتجات الاتصالات يجب أن تبقى على هامش 2%% محسوب بدقة قبل الشراء' USING errcode='55000';
  END IF;
  v_sale_unit:=greatest(v_product.price_usd,v_expected_sale);

  IF NOT v_config.integration_enabled OR NOT v_config.execution_enabled
     OR v_config.connection_status<>'ready'
     OR v_config.create_order_path<>'/order.php'
     OR v_config.order_status_path<>'/check.php'
     OR v_config.auth_secret_name IS NULL THEN
    RAISE EXCEPTION 'تنفيذ HomsCard غير مفعّل أو غير جاهز؛ لم يتم إنشاء طلب أو خصم رصيد' USING errcode='55000';
  END IF;

  INSERT INTO public.wallets(user_id,balance_usd,balance_syp)
  VALUES(p_user_id,0,0) ON CONFLICT(user_id) DO NOTHING;

  INSERT INTO public.orders(
    user_id,product_code,player_id,quantity,payment_currency,client_request_id
  ) VALUES(p_user_id,p_product_code,v_player,p_quantity,p_payment_currency,p_request_id)
  RETURNING * INTO v_order;

  v_amount:=CASE WHEN p_payment_currency='USD' THEN v_order.total_price_usd ELSE v_order.total_price_syp END;
  SELECT CASE WHEN p_payment_currency='USD' THEN w.balance_usd ELSE w.balance_syp END
    INTO v_balance FROM public.wallets w WHERE w.user_id=p_user_id FOR UPDATE;
  IF v_amount IS NULL OR v_amount<=0 OR v_balance IS NULL OR v_balance<v_amount THEN
    RAISE EXCEPTION 'رصيد محفظتك غير كافٍ لإتمام الطلب';
  END IF;

  UPDATE public.wallets SET
    balance_usd=CASE WHEN p_payment_currency='USD' THEN balance_usd-v_amount ELSE balance_usd END,
    balance_syp=CASE WHEN p_payment_currency='SYP' THEN balance_syp-v_amount ELSE balance_syp END
   WHERE user_id=p_user_id;

  INSERT INTO public.wallet_transactions(user_id,amount,currency,transaction_type,description,order_id)
  VALUES(p_user_id,v_amount,p_payment_currency,'order_payment',
    'دفع منتج HomsCard محدد #'||left(v_order.id::text,8),v_order.id)
  RETURNING id INTO v_transaction_id;

  INSERT INTO public.order_fulfillment(order_id,supplier_status,dispatch_state)
  VALUES(v_order.id,'not_sent','not_queued') ON CONFLICT(order_id) DO NOTHING;

  v_prepare:=public.baran_supplier_prepare_order(v_order.id,p_verified_supplier_unit_cost);
  IF nullif(v_prepare->>'supplier_id','')::uuid IS DISTINCT FROM v_supplier_id THEN
    RAISE EXCEPTION 'اختيار المورد داخل مسار التجهيز لا يطابق HomsCard؛ ألغينا الطلب والخصم';
  END IF;
  IF coalesce((v_prepare->>'queued')::boolean,false) IS NOT TRUE THEN
    RAISE EXCEPTION 'تعذر تجهيز الطلب لدى HomsCard: %',coalesce(v_prepare->>'message','unknown');
  END IF;

  v_attempt_id:=nullif(v_prepare->>'attempt_id','')::uuid;
  SELECT a.supplier_order_uuid INTO v_supplier_uuid
    FROM private.baran_supplier_order_attempts a WHERE a.id=v_attempt_id;
  IF v_attempt_id IS NULL OR v_supplier_uuid IS NULL THEN
    RAISE EXCEPTION 'تعذر إنشاء محاولة مورد أو UUID صالح؛ ألغينا الطلب والخصم' USING errcode='55000';
  END IF;

  UPDATE public.order_fulfillment SET supplier_order_uuid=v_supplier_uuid,updated_at=now()
   WHERE order_id=v_order.id;

  RETURN jsonb_build_object('success',true,'duplicate',false,'order_id',v_order.id,
    'status','awaiting_supplier','amount_charged',v_amount,'payment_currency',p_payment_currency,
    'supplier_order_uuid',v_supplier_uuid,'supplier_sku',v_mapping.supplier_sku,
    'attempt_id',v_attempt_id,'quantity',p_quantity,'product_name',v_product.name,
    'wallet_transaction_id',v_transaction_id);
END;
$function$
;

-- Intentionally preserves existing function signatures, security-definer
-- settings, search_path, return shape, wallet/order logic, supplier prep
-- overload selection, cost checks, and existing grants.
