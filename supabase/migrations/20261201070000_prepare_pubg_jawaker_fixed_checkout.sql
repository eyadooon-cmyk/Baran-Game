-- Prepare fixed PUBG and Jawaker packages in the dedicated transactional RPC.
-- All new PUBG/Jawaker controls are inserted DISABLED. No production data is changed
-- until this migration is reviewed and deliberately applied.

alter table private.baran_purchase_controls
  drop constraint if exists baran_purchase_controls_scope_key_valid;
alter table private.baran_purchase_controls
  add constraint baran_purchase_controls_scope_key_valid check (
    (scope = 'store' and scope_key = 'checkout') or
    (scope = 'supplier' and scope_key = 'homscard') or
    (scope = 'game' and scope_key in ('freefire','pubg','jawaker')) or
    (scope = 'product' and scope_key in (
      '95','96','92','93','94',
      '78','79','80','81','82','83',
      '89','90','91','649','1289','1290','865'
    ))
  );

insert into private.baran_purchase_controls(scope,scope_key,enabled,note)
values
  ('game','pubg',false,'PUBG fixed checkout prepared; remains disabled pending explicit launch approval'),
  ('game','jawaker',false,'Jawaker fixed checkout prepared; remains disabled pending explicit launch approval'),
  ('product','78',false,'PUBG SKU 78'),
  ('product','79',false,'PUBG SKU 79'),
  ('product','80',false,'PUBG SKU 80'),
  ('product','81',false,'PUBG SKU 81'),
  ('product','82',false,'PUBG SKU 82'),
  ('product','83',false,'PUBG SKU 83'),
  ('product','89',false,'Jawaker SKU 89'),
  ('product','90',false,'Jawaker SKU 90'),
  ('product','91',false,'Jawaker SKU 91'),
  ('product','649',false,'Jawaker SKU 649'),
  ('product','1289',false,'Jawaker SKU 1289'),
  ('product','1290',false,'Jawaker SKU 1290'),
  ('product','865',false,'Jawaker variable SKU 865; remains disabled pending explicit approval')
on conflict(scope,scope_key) do nothing;

-- Restrict fixed HomsCard checkout to the explicitly approved Free Fire, PUBG, and Jawaker SKU pairs.
-- Enforce the 5-24 digit Player ID, independent purchase controls, and automatic price floors,
-- and service-role-only invocation. No product prices or balances are modified.
CREATE OR REPLACE FUNCTION public.baran_create_homscard_fixed_order(p_user_id uuid, p_product_code text, p_player_id text, p_payment_currency text, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_product public.products%rowtype;
  v_supplier_id uuid;
  v_mapping public.supplier_products%rowtype;
  v_audit record;
  v_config private.baran_supplier_api_configs%rowtype;
  v_existing public.orders%rowtype;
  v_order public.orders%rowtype;
  v_player text := nullif(btrim(coalesce(p_player_id,'')),'');
  v_params jsonb;
  v_markup numeric;
  v_rate numeric;
  v_expected_sale numeric;
  v_amount numeric;
  v_balance numeric;
  v_prepare jsonb;
  v_attempt_id uuid;
  v_supplier_uuid uuid;
  v_supplier_sku text;
  v_transaction_id uuid;
begin
  if p_user_id is null or p_request_id is null
     or p_product_code is null or p_product_code !~ '^[A-Z0-9_]{3,100}$'
     or p_payment_currency is null or p_payment_currency not in ('USD','SYP')
     or v_player is null or v_player !~ '^[0-9]{5,24}$' then
    raise exception 'بيانات الطلب الثابت غير صالحة' using errcode='22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':' || p_request_id::text,0));

  select * into v_existing
    from public.orders
   where user_id = p_user_id and client_request_id = p_request_id
   for update;
  if found then
    if v_existing.product_code <> p_product_code
       or v_existing.quantity <> 1
       or v_existing.payment_currency <> p_payment_currency
       or coalesce(v_existing.player_id,'') <> v_player then
      raise exception 'معرّف الطلب مستخدم لطلب مختلف.' using errcode='22023';
    end if;
    select a.supplier_order_uuid, sp.supplier_sku
      into v_supplier_uuid, v_supplier_sku
      from private.baran_supplier_order_attempts a
      join public.supplier_products sp
        on sp.product_id = (select p.id from public.products p where p.product_code = v_existing.product_code)
       and sp.is_preferred = true
      join public.suppliers s on s.id = sp.supplier_id and lower(s.name) = 'homscard'
     where a.order_id = v_existing.id
     order by a.attempt_number desc limit 1;
    if v_supplier_uuid is null or v_supplier_sku is null
       or length(v_supplier_sku) < 1 or length(v_supplier_sku) > 10
       or translate(v_supplier_sku, '0123456789', '') <> '' then
      raise exception 'بيانات محاولة HomsCard للطلب السابق غير مكتملة؛ أوقفنا التكرار للمراجعة' using errcode='55000';
    end if;
    return jsonb_build_object('success',true,'duplicate',true,
      'order_id',v_existing.id,'status',v_existing.status,
      'supplier_order_uuid',v_supplier_uuid,'supplier_sku',v_supplier_sku,'quantity',1);
  end if;

  select * into v_product
    from public.products p
   where p.product_code = p_product_code
     and p.is_active = true
     and p.catalog_group = 'homscard_fixed'
     and p.price_usd > 0
   for share;
  if not found then
    raise exception 'المنتج الثابت غير معتمد أو غير متاح حالياً' using errcode='55000';
  end if;

  select s.id into v_supplier_id
    from public.suppliers s
   where lower(s.name) = 'homscard' and s.is_active = true
   limit 1;
  if v_supplier_id is null then
    raise exception 'مورد HomsCard غير مفعّل' using errcode='55000';
  end if;

  select * into v_mapping
    from public.supplier_products sp
   where sp.supplier_id = v_supplier_id
     and sp.product_id = v_product.id
     and sp.is_preferred = true
     and sp.currency = 'USD'
     and sp.unit_cost > 0
   for share;
  if not found then
    raise exception 'لا يوجد ربط مورد ثابت ومعتمد لهذا المنتج' using errcode='55000';
  end if;

  -- Strict product-code/SKU allowlist. This prepares PUBG/Jawaker fixed packages
  -- without enabling their independent purchase controls.
  if not (
    (p_product_code = 'FREEFIRE_ROBOT_110' and v_mapping.supplier_sku = '95') or
    (p_product_code = 'FREEFIRE_ROBOT_210' and v_mapping.supplier_sku = '96') or
    (p_product_code = 'FREEFIRE_ROBOT_583' and v_mapping.supplier_sku = '92') or
    (p_product_code = 'FREEFIRE_ROBOT_1188' and v_mapping.supplier_sku = '93') or
    (p_product_code = 'FREEFIRE_ROBOT_2420' and v_mapping.supplier_sku = '94') or
    (p_product_code = 'PUBG_MOBILE_60_UC' and v_mapping.supplier_sku = '78') or
    (p_product_code = 'PUBG_MOBILE_325_UC' and v_mapping.supplier_sku = '79') or
    (p_product_code = 'PUBG_MOBILE_660_UC' and v_mapping.supplier_sku = '80') or
    (p_product_code = 'PUBG_MOBILE_1800_UC' and v_mapping.supplier_sku = '81') or
    (p_product_code = 'PUBG_MOBILE_3850_UC' and v_mapping.supplier_sku = '82') or
    (p_product_code = 'PUBG_MOBILE_8100_UC' and v_mapping.supplier_sku = '83') or
    (p_product_code = 'JAWAKER_BOOSTER_RED' and v_mapping.supplier_sku = '89') or
    (p_product_code = 'JAWAKER_BOOSTER_BLUE' and v_mapping.supplier_sku = '90') or
    (p_product_code = 'JAWAKER_BOOSTER_BLACK' and v_mapping.supplier_sku = '91') or
    (p_product_code = 'JAWAKER_BOOSTER_GOLD' and v_mapping.supplier_sku = '649') or
    (p_product_code = 'JAWAKER_PREMIUM_SILVER' and v_mapping.supplier_sku = '1289') or
    (p_product_code = 'JAWAKER_PREMIUM_PLUS' and v_mapping.supplier_sku = '1290')
  ) then
    raise exception 'المنتج أو ربط SKU خارج قائمة باقات الألعاب الثابتة المعتمدة' using errcode='42501';
  end if;

  -- Validate HomsCard numeric product ID before any order or wallet write.
  if length(v_mapping.supplier_sku) < 1 or length(v_mapping.supplier_sku) > 10
     or translate(v_mapping.supplier_sku, '0123456789', '') <> '' then
    raise exception 'معرّف منتج HomsCard غير صالح؛ لم يتم إنشاء طلب أو خصم رصيد' using errcode='22023';
  end if;

  if not public.baran_purchase_control_allows(
    case
      when p_product_code like 'PUBG_%' then 'pubg'
      when p_product_code like 'JAWAKER_%' then 'jawaker'
      else 'freefire'
    end,
    'homscard',
    v_mapping.supplier_sku
  ) then
    raise exception 'الشراء متوقف من مركز التحكم أو لم تكتمل مفاتيح الأمان الأربعة' using errcode='42501';
  end if;

  select ai.product_id, ai.product_data, ai.page_data, ai.updated_at
    into v_audit
    from public.baran_homscard_audit_items ai
   where ai.product_id = v_mapping.supplier_sku
     and ai.page_status = 'success'
   order by ai.updated_at desc
   limit 1;
  if not found
     or v_audit.updated_at < now() - interval '24 hours'
     or v_audit.product_data->>'product_type' <> 'package'
     or coalesce((v_audit.product_data->>'available')::boolean,false) is not true
     or jsonb_typeof(v_audit.product_data->'params') <> 'array'
     or jsonb_array_length(v_audit.product_data->'params') <> 1
     or coalesce(v_audit.product_data->'params'->>0,'') !~* 'player\s*id'
     or coalesce(v_audit.page_data->>'text','') !~* 'player\s*id'
     or abs((v_audit.product_data->>'price')::numeric - v_mapping.unit_cost) > 0.000001 then
    raise exception 'تدقيق HomsCard للمنتج قديم أو لا يطابق متطلبات Player ID والتكلفة' using errcode='55000';
  end if;

  -- Preserve the automatic per-product markup policy; fall back only when
  -- a product has no explicit markup configured.
  select coalesce(v_product.markup_percent, ss.product_markup_percent),
         ss.market_exchange_rate * (1 + ss.fx_buffer_percent / 100) / 100
    into v_markup, v_rate
    from public.store_settings ss
   where ss.id = 'main';
  if v_markup is null or v_markup < 0 or v_rate is null or v_rate <= 0 then
    raise exception 'إعدادات تسعير باران غير صالحة' using errcode='22023';
  end if;
  v_expected_sale := round(v_mapping.unit_cost * (1 + v_markup / 100), 2);
  -- Accept the automatic pricing system's rounded-up sale price and any
  -- additional safety margin. Block only when either currency is below its floor.
  if v_product.price_usd + 0.000001 < v_expected_sale
     or v_product.price_syp + 0.01 < round(v_expected_sale * v_rate, 2) then
    raise exception 'سعر المنتج أقل من الحد الأدنى المحسوب من تكلفة HomsCard وهامش الربح وسعر الصرف؛ أوقفنا الطلب قبل الخصم' using errcode='55000';
  end if;

  select * into v_config
    from private.baran_supplier_api_configs c
   where c.supplier_id = v_supplier_id
   for update;
  if not found or not v_config.integration_enabled
     or not v_config.execution_enabled
     or v_config.connection_status <> 'ready'
     or v_config.create_order_path <> '/order.php'
     or v_config.order_status_path <> '/check.php'
     or v_config.auth_secret_name is null then
    raise exception 'تنفيذ HomsCard غير مفعّل؛ لم يتم إنشاء طلب أو خصم رصيد' using errcode='55000';
  end if;

  insert into public.wallets(user_id,balance_usd,balance_syp)
  values(p_user_id,0,0) on conflict(user_id) do nothing;

  select case when p_payment_currency = 'USD' then w.balance_usd else w.balance_syp end
    into v_balance
    from public.wallets w
   where w.user_id = p_user_id
   for update;

  insert into public.orders(user_id,product_code,player_id,quantity,payment_currency,client_request_id)
  values(p_user_id,p_product_code,v_player,1,p_payment_currency,p_request_id)
  returning * into v_order;

  v_amount := case when p_payment_currency = 'USD'
    then v_order.total_price_usd else v_order.total_price_syp end;
  if v_amount is null or v_amount <= 0 or v_balance is null or v_balance < v_amount then
    raise exception 'رصيد محفظتك غير كافٍ لإتمام الطلب';
  end if;

  update public.wallets
     set balance_usd = case when p_payment_currency = 'USD' then balance_usd - v_amount else balance_usd end,
         balance_syp = case when p_payment_currency = 'SYP' then balance_syp - v_amount else balance_syp end
   where user_id = p_user_id;

  insert into public.wallet_transactions(user_id,amount,currency,transaction_type,description,order_id)
  values(p_user_id,v_amount,p_payment_currency,'order_payment',
    'دفع منتج HomsCard ثابت #' || left(v_order.id::text,8),v_order.id)
  returning id into v_transaction_id;

  insert into public.order_fulfillment(order_id,supplier_status,dispatch_state)
  values(v_order.id,'not_sent','not_queued')
  on conflict(order_id) do nothing;

  v_prepare := public.baran_supplier_prepare_order(v_order.id);
  if nullif(v_prepare->>'supplier_id','')::uuid is distinct from v_supplier_id then
    raise exception 'اختيار المورد داخل مسار التجهيز لا يطابق HomsCard؛ ألغينا الطلب والخصم لحماية العملية';
  end if;
  if coalesce((v_prepare->>'queued')::boolean,false) is not true then
    raise exception 'تعذر تجهيز طلب HomsCard الثابت: %',
      coalesce(v_prepare->>'message','unknown');
  end if;

  v_attempt_id := nullif(v_prepare->>'attempt_id','')::uuid;
  select a.supplier_order_uuid into v_supplier_uuid
    from private.baran_supplier_order_attempts a
   where a.id = v_attempt_id;

  -- A paid order must not commit without a real supplier attempt and UUID.
  if v_attempt_id is null or v_supplier_uuid is null then
    raise exception 'تعذر إنشاء محاولة HomsCard أو UUID صالح؛ ألغينا الطلب والخصم' using errcode='55000';
  end if;

  update public.order_fulfillment
     set supplier_order_uuid = v_supplier_uuid, updated_at = now()
   where order_id = v_order.id;

  return jsonb_build_object('success',true,'duplicate',false,
    'order_id',v_order.id,'status','awaiting_supplier',
    'amount_charged',v_amount,'payment_currency',p_payment_currency,
    'supplier_order_uuid',v_supplier_uuid,
    'supplier_sku',v_mapping.supplier_sku,'attempt_id',v_attempt_id,
    'quantity',1,'product_name',v_product.name,
    'wallet_transaction_id',v_transaction_id);
end;
$function$
;
create or replace function public.baran_create_homscard_variable_order(
  p_user_id uuid,
  p_product_id text,
  p_quantity integer,
  p_payment_currency text,
  p_player_id text,
  p_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_audit record;
  v_config private.baran_supplier_api_configs%rowtype;
  v_supplier_id uuid;
  v_product_code text;
  v_category_raw text;
  v_category text;
  v_product_category text;
  v_product_name text;
  v_cost numeric;
  v_markup numeric;
  v_sale_unit numeric;
  v_rate numeric;
  v_min integer;
  v_max integer;
  v_params jsonb;
  v_player text := nullif(btrim(coalesce(p_player_id,'')),'');
  v_balance numeric;
  v_amount numeric;
  v_order public.orders%rowtype;
  v_existing public.orders%rowtype;
  v_prepare jsonb;
  v_attempt_id uuid;
  v_supplier_uuid uuid;
  v_transaction_id uuid;
begin
  if p_user_id is null or p_request_id is null
     or p_product_id is null or p_product_id <> '865' or p_product_id !~ '^[0-9]{1,10}
     or p_quantity is null or p_quantity < 1
     or p_payment_currency not in ('USD','SYP')
     or length(coalesce(p_player_id,'')) > 100 then
    raise exception 'بيانات الطلب غير صالحة' using errcode='22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':' || p_request_id::text,0));
  select * into v_existing from public.orders
   where user_id=p_user_id and client_request_id=p_request_id for update;
  if found then
    if v_existing.product_code <> ('HOMSCARD_VAR_'||p_product_id)
       or v_existing.quantity <> p_quantity
       or v_existing.payment_currency <> p_payment_currency
       or coalesce(v_existing.player_id,'') <> coalesce(nullif(btrim(coalesce(p_player_id,'')),''),'') then
      raise exception 'معرّف الطلب مستخدم لطلب مختلف.' using errcode='22023';
    end if;
    select a.id,a.supplier_order_uuid into v_attempt_id,v_supplier_uuid
      from private.baran_supplier_order_attempts a
     where a.order_id=v_existing.id order by a.attempt_number desc limit 1;
    if v_attempt_id is null or v_supplier_uuid is null then
      raise exception 'محاولة المورد السابقة غير مكتملة؛ أوقفنا التكرار للمراجعة' using errcode='55000';
    end if;
    return jsonb_build_object('success',true,'duplicate',true,'order_id',v_existing.id,
      'status',v_existing.status,'supplier_order_uuid',v_supplier_uuid,'supplier_sku',p_product_id);
  end if;

  select ai.product_id,ai.product_name,ai.product_data,ai.page_data,ai.updated_at
    into v_audit
    from public.baran_homscard_audit_items ai
   where ai.product_id=p_product_id and ai.page_status='success'
   order by ai.updated_at desc limit 1;
  if not found or v_audit.updated_at < now()-interval '24 hours'
     or coalesce(v_audit.product_data->>'product_type','') <> 'quantity'
     or coalesce((v_audit.product_data->>'available')::boolean,false) is not true
     or coalesce(v_audit.page_data->>'text','') !~* 'player\s*id' then
    raise exception 'بيانات المنتج لدى HomsCard غير محدثة أو غير متاحة' using errcode='55000';
  end if;

  v_category_raw := btrim(coalesce(v_audit.product_data->>'category',''));
  v_category := regexp_replace(v_category_raw,'^ال','');
  v_product_category := case
    when v_category like 'ألعاب%' or v_category like 'جواكر%' then 'game'
    when v_category like 'تطبيقات%' or v_category like 'اتصالات%' then 'app'
    when v_category like 'محافظ%' then 'gift_card'
    else null end;
  if v_product_category is null
     or not (v_category_raw ilike '%جواكر%' or coalesce(v_audit.product_name,'') ilike '%جواكر%') then
    raise exception 'فئة المنتج غير معتمدة للشراء الآلي' using errcode='55000';
  end if;

  v_cost := nullif(v_audit.product_data->>'price','')::numeric;
  v_min := nullif(v_audit.product_data#>>'{qty_values,min}','')::integer;
  v_max := nullif(v_audit.product_data#>>'{qty_values,max}','')::integer;
  v_params := case when jsonb_typeof(v_audit.product_data->'params')='array'
                   then v_audit.product_data->'params' else '[]'::jsonb end;
  if v_cost is null or v_cost <= 0 or v_min is null or v_max is null
     or v_min < 1 or v_max < v_min or p_quantity < v_min or p_quantity > v_max then
    raise exception 'الكمية أو سعر المورد خارج الحدود المعتمدة' using errcode='22023';
  end if;
  if jsonb_array_length(v_params) <> 1
     or coalesce(v_params->>0,'') !~* 'player\s*id' then
    raise exception 'منتج جواكر المتغير يجب أن يطلب Player ID فقط' using errcode='55000';
  end if;
  if jsonb_array_length(v_params)=1 and (v_player is null or length(v_player)<2) then
    raise exception 'أدخل بيانات الحساب المطلوبة لهذا المنتج' using errcode='22023';
  end if;

  select s.id into v_supplier_id
    from public.suppliers s where lower(s.name)='homscard' and s.is_active=true limit 1;
  if v_supplier_id is null then raise exception 'مورد HomsCard غير مفعّل' using errcode='55000'; end if;
  if not public.baran_purchase_control_allows('jawaker','homscard',p_product_id) then
    raise exception 'شراء جواكر المتغير متوقف من مركز التحكم أو لم تكتمل مفاتيح الأمان الأربعة' using errcode='42501';
  end if;
  select * into v_config from private.baran_supplier_api_configs c
   where c.supplier_id=v_supplier_id for update;
  if not found or not v_config.integration_enabled or not v_config.execution_enabled
     or v_config.connection_status <> 'ready'
     or v_config.create_order_path <> '/order.php'
     or v_config.order_status_path <> '/check.php'
     or v_config.auth_secret_name is null then
    raise exception 'تنفيذ HomsCard غير مفعّل أو غير جاهز؛ لم يتم إنشاء طلب أو خصم رصيد' using errcode='55000';
  end if;

  select coalesce(p.markup_percent,ss.product_markup_percent),
         ss.market_exchange_rate*(1+ss.fx_buffer_percent/100)/100
    into v_markup,v_rate
    from public.store_settings ss
    left join public.products p on p.product_code='HOMSCARD_VAR_'||p_product_id
   where ss.id='main';
  if v_markup is null or v_markup<0 or v_rate is null or v_rate<=0 then
    raise exception 'إعدادات التسعير غير صالحة' using errcode='22023';
  end if;
  v_sale_unit := round(v_cost*(1+v_markup/100),8);
  v_product_code := 'HOMSCARD_VAR_'||p_product_id;
  v_product_name := left(coalesce(nullif(v_audit.product_name,''),v_audit.product_data->>'name','منتج HomsCard'),120);

  insert into public.products(product_code,category,name,description,price_usd,price_syp,is_active,catalog_group)
  values(v_product_code,v_product_category,v_product_name,
    'HomsCard variable-quantity product #'||p_product_id,v_sale_unit,
    round(v_sale_unit*v_rate,6),true,'homscard_variable')
  on conflict(product_code) do update set
    category=excluded.category,name=excluded.name,description=excluded.description,
    price_usd=excluded.price_usd,price_syp=excluded.price_syp,is_active=true,
    catalog_group='homscard_variable',updated_at=now();

  insert into public.supplier_products(supplier_id,product_id,supplier_sku,unit_cost,currency,is_preferred,input_schema,notes)
  select v_supplier_id,p.id,p_product_id,v_cost,'USD',true,
    case when jsonb_array_length(v_params)=1 then
      jsonb_build_array(jsonb_build_object('name',v_params->>0,'required',true))
    else '[]'::jsonb end,
    'Synced from the latest successful HomsCard audit'
  from public.products p where p.product_code=v_product_code
  on conflict(supplier_id,product_id) do update set
    supplier_sku=excluded.supplier_sku,unit_cost=excluded.unit_cost,currency='USD',
    is_preferred=true,input_schema=excluded.input_schema,updated_at=now();

  insert into public.wallets(user_id,balance_usd,balance_syp)
  values(p_user_id,0,0) on conflict(user_id) do nothing;
  insert into public.orders(user_id,product_code,player_id,quantity,payment_currency,client_request_id)
  values(p_user_id,v_product_code,v_player,p_quantity,p_payment_currency,p_request_id)
  returning * into v_order;

  v_amount := case when p_payment_currency='USD' then v_order.total_price_usd
                   else v_order.total_price_syp end;
  select case when p_payment_currency='USD' then w.balance_usd else w.balance_syp end
    into v_balance from public.wallets w where w.user_id=p_user_id for update;
  if v_amount is null or v_amount<=0 or v_balance is null or v_balance<v_amount then
    raise exception 'رصيد محفظتك غير كافٍ لإتمام الطلب';
  end if;

  update public.wallets set
    balance_usd=case when p_payment_currency='USD' then balance_usd-v_amount else balance_usd end,
    balance_syp=case when p_payment_currency='SYP' then balance_syp-v_amount else balance_syp end
   where user_id=p_user_id;
  insert into public.wallet_transactions(user_id,amount,currency,transaction_type,description,order_id)
  values(p_user_id,v_amount,p_payment_currency,'order_payment',
    'دفع طلب HomsCard #'||left(v_order.id::text,8),v_order.id)
  returning id into v_transaction_id;

  insert into public.order_fulfillment(order_id,supplier_status,dispatch_state)
  values(v_order.id,'not_sent','not_queued') on conflict(order_id) do nothing;

  v_prepare := public.baran_supplier_prepare_order(v_order.id);
  if nullif(v_prepare->>'supplier_id','')::uuid is distinct from v_supplier_id then
    raise exception 'اختيار المورد داخل مسار التجهيز لا يطابق HomsCard؛ ألغينا الطلب والخصم' using errcode='55000';
  end if;
  if coalesce((v_prepare->>'queued')::boolean,false) is not true then
    raise exception 'تعذر تجهيز الطلب لدى HomsCard: %',coalesce(v_prepare->>'message','unknown');
  end if;
  v_attempt_id := nullif(v_prepare->>'attempt_id','')::uuid;
  select a.supplier_order_uuid into v_supplier_uuid
    from private.baran_supplier_order_attempts a where a.id=v_attempt_id;
  if v_attempt_id is null or v_supplier_uuid is null then
    raise exception 'تعذر إنشاء محاولة HomsCard أو UUID صالح؛ ألغينا الطلب والخصم' using errcode='55000';
  end if;
  update public.order_fulfillment set supplier_order_uuid=v_supplier_uuid,updated_at=now()
   where order_id=v_order.id;

  return jsonb_build_object('success',true,'duplicate',false,'order_id',v_order.id,
    'status','awaiting_supplier','amount_charged',v_amount,'payment_currency',p_payment_currency,
    'supplier_order_uuid',v_supplier_uuid,'supplier_sku',p_product_id,
    'attempt_id',v_attempt_id,'quantity',p_quantity,'product_name',v_product_name);
end;
$function$;

revoke all on function public.baran_create_homscard_variable_order(uuid,text,integer,text,text,uuid) from public, anon, authenticated;

     or p_quantity is null or p_quantity < 1
     or p_payment_currency not in ('USD','SYP')
     or length(coalesce(p_player_id,'')) > 100 then
    raise exception 'بيانات الطلب غير صالحة' using errcode='22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':' || p_request_id::text,0));
  select * into v_existing from public.orders
   where user_id=p_user_id and client_request_id=p_request_id for update;
  if found then
    if v_existing.product_code <> ('HOMSCARD_VAR_'||p_product_id)
       or v_existing.quantity <> p_quantity
       or v_existing.payment_currency <> p_payment_currency
       or coalesce(v_existing.player_id,'') <> coalesce(nullif(btrim(coalesce(p_player_id,'')),''),'') then
      raise exception 'معرّف الطلب مستخدم لطلب مختلف.' using errcode='22023';
    end if;
    select a.id,a.supplier_order_uuid into v_attempt_id,v_supplier_uuid
      from private.baran_supplier_order_attempts a
     where a.order_id=v_existing.id order by a.attempt_number desc limit 1;
    return jsonb_build_object('success',true,'duplicate',true,'order_id',v_existing.id,
      'status',v_existing.status,'supplier_order_uuid',v_supplier_uuid);
  end if;

  select ai.product_id,ai.product_name,ai.product_data,ai.page_data,ai.updated_at
    into v_audit
    from public.baran_homscard_audit_items ai
   where ai.product_id=p_product_id and ai.page_status='success'
   order by ai.updated_at desc limit 1;
  if not found or v_audit.updated_at < now()-interval '24 hours'
     or coalesce(v_audit.product_data->>'product_type','') <> 'quantity'
     or coalesce((v_audit.product_data->>'available')::boolean,false) is not true
     or nullif(v_audit.page_data->>'text','') is null then
    raise exception 'بيانات المنتج لدى HomsCard غير محدثة أو غير متاحة' using errcode='55000';
  end if;

  v_category_raw := btrim(coalesce(v_audit.product_data->>'category',''));
  v_category := regexp_replace(v_category_raw,'^ال','');
  v_product_category := case
    when v_category like 'ألعاب%' then 'game'
    when v_category like 'تطبيقات%' or v_category like 'اتصالات%' then 'app'
    when v_category like 'محافظ%' then 'gift_card'
    else null end;
  if v_product_category is null then
    raise exception 'فئة المنتج غير معتمدة للشراء الآلي' using errcode='55000';
  end if;

  v_cost := nullif(v_audit.product_data->>'price','')::numeric;
  v_min := nullif(v_audit.product_data#>>'{qty_values,min}','')::integer;
  v_max := nullif(v_audit.product_data#>>'{qty_values,max}','')::integer;
  v_params := case when jsonb_typeof(v_audit.product_data->'params')='array'
                   then v_audit.product_data->'params' else '[]'::jsonb end;
  if v_cost is null or v_cost <= 0 or v_min is null or v_max is null
     or v_min < 1 or v_max < v_min or p_quantity < v_min or p_quantity > v_max then
    raise exception 'الكمية أو سعر المورد خارج الحدود المعتمدة' using errcode='22023';
  end if;
  if jsonb_array_length(v_params) > 1 then
    raise exception 'هذا المنتج يتطلب أكثر من حقل حساب؛ يلزم إعداد مخصص قبل الشراء' using errcode='55000';
  end if;
  if jsonb_array_length(v_params)=1 and (v_player is null or length(v_player)<2) then
    raise exception 'أدخل بيانات الحساب المطلوبة لهذا المنتج' using errcode='22023';
  end if;

  select s.id into v_supplier_id
    from public.suppliers s where lower(s.name)='homscard' and s.is_active=true limit 1;
  if v_supplier_id is null then raise exception 'مورد HomsCard غير مفعّل' using errcode='55000'; end if;
  select * into v_config from private.baran_supplier_api_configs c
   where c.supplier_id=v_supplier_id for update;
  if not found or not v_config.integration_enabled or not v_config.execution_enabled
     or v_config.connection_status <> 'ready'
     or v_config.create_order_path <> '/order.php'
     or v_config.order_status_path <> '/check.php'
     or v_config.auth_secret_name is null then
    raise exception 'تنفيذ HomsCard غير مفعّل أو غير جاهز؛ لم يتم إنشاء طلب أو خصم رصيد' using errcode='55000';
  end if;

  select ss.product_markup_percent,
         ss.market_exchange_rate*(1+ss.fx_buffer_percent/100)
    into v_markup,v_rate from public.store_settings ss where ss.id='main';
  if v_markup is null or v_markup<0 or v_rate is null or v_rate<=0 then
    raise exception 'إعدادات التسعير غير صالحة' using errcode='22023';
  end if;
  v_sale_unit := round(v_cost*(1+v_markup/100),8);
  v_product_code := 'HOMSCARD_VAR_'||p_product_id;
  v_product_name := left(coalesce(nullif(v_audit.product_name,''),v_audit.product_data->>'name','منتج HomsCard'),120);

  insert into public.products(product_code,category,name,description,price_usd,price_syp,is_active,catalog_group)
  values(v_product_code,v_product_category,v_product_name,
    'HomsCard variable-quantity product #'||p_product_id,v_sale_unit,
    round(v_sale_unit*v_rate),true,'homscard_variable')
  on conflict(product_code) do update set
    category=excluded.category,name=excluded.name,description=excluded.description,
    price_usd=excluded.price_usd,price_syp=excluded.price_syp,is_active=true,
    catalog_group='homscard_variable',updated_at=now();

  insert into public.supplier_products(supplier_id,product_id,supplier_sku,unit_cost,currency,is_preferred,input_schema,notes)
  select v_supplier_id,p.id,p_product_id,v_cost,'USD',true,
    case when jsonb_array_length(v_params)=1 then
      jsonb_build_array(jsonb_build_object('name',v_params->>0,'required',true))
    else '[]'::jsonb end,
    'Synced from the latest successful HomsCard audit'
  from public.products p where p.product_code=v_product_code
  on conflict(supplier_id,product_id) do update set
    supplier_sku=excluded.supplier_sku,unit_cost=excluded.unit_cost,currency='USD',
    is_preferred=true,input_schema=excluded.input_schema,updated_at=now();

  insert into public.wallets(user_id,balance_usd,balance_syp)
  values(p_user_id,0,0) on conflict(user_id) do nothing;
  insert into public.orders(user_id,product_code,player_id,quantity,payment_currency,client_request_id)
  values(p_user_id,v_product_code,v_player,p_quantity,p_payment_currency,p_request_id)
  returning * into v_order;

  v_amount := case when p_payment_currency='USD' then v_order.total_price_usd
                   else v_order.total_price_syp end;
  select case when p_payment_currency='USD' then w.balance_usd else w.balance_syp end
    into v_balance from public.wallets w where w.user_id=p_user_id for update;
  if v_amount is null or v_amount<=0 or v_balance is null or v_balance<v_amount then
    raise exception 'رصيد محفظتك غير كافٍ لإتمام الطلب';
  end if;

  update public.wallets set
    balance_usd=case when p_payment_currency='USD' then balance_usd-v_amount else balance_usd end,
    balance_syp=case when p_payment_currency='SYP' then balance_syp-v_amount else balance_syp end
   where user_id=p_user_id;
  insert into public.wallet_transactions(user_id,amount,currency,transaction_type,description,order_id)
  values(p_user_id,v_amount,p_payment_currency,'order_payment',
    'دفع طلب HomsCard #'||left(v_order.id::text,8),v_order.id)
  returning id into v_transaction_id;

  insert into public.order_fulfillment(order_id,supplier_status,dispatch_state)
  values(v_order.id,'not_sent','not_queued') on conflict(order_id) do nothing;

  v_prepare := public.baran_supplier_prepare_order(v_order.id);
  if coalesce((v_prepare->>'queued')::boolean,false) is not true then
    raise exception 'تعذر تجهيز الطلب لدى HomsCard: %',coalesce(v_prepare->>'message','unknown');
  end if;
  v_attempt_id := nullif(v_prepare->>'attempt_id','')::uuid;
  select a.supplier_order_uuid into v_supplier_uuid
    from private.baran_supplier_order_attempts a where a.id=v_attempt_id;
  update public.order_fulfillment set supplier_order_uuid=v_supplier_uuid,updated_at=now()
   where order_id=v_order.id;

  return jsonb_build_object('success',true,'duplicate',false,'order_id',v_order.id,
    'status','awaiting_supplier','amount_charged',v_amount,'payment_currency',p_payment_currency,
    'supplier_order_uuid',v_supplier_uuid,'supplier_sku',p_product_id,
    'attempt_id',v_attempt_id,'quantity',p_quantity,'product_name',v_product_name);
end;
$function$;

revoke all on function public.baran_create_homscard_variable_order(uuid,text,integer,text,text,uuid) from public, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.baran_create_homscard_variable_order(uuid,text,integer,text,text,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.baran_create_homscard_fixed_order(uuid,text,text,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.baran_create_homscard_fixed_order(uuid,text,text,text,uuid) TO service_role;

     or p_quantity is null or p_quantity < 1
     or p_payment_currency not in ('USD','SYP')
     or length(coalesce(p_player_id,'')) > 100 then
    raise exception 'بيانات الطلب غير صالحة' using errcode='22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':' || p_request_id::text,0));
  select * into v_existing from public.orders
   where user_id=p_user_id and client_request_id=p_request_id for update;
  if found then
    if v_existing.product_code <> ('HOMSCARD_VAR_'||p_product_id)
       or v_existing.quantity <> p_quantity
       or v_existing.payment_currency <> p_payment_currency
       or coalesce(v_existing.player_id,'') <> coalesce(nullif(btrim(coalesce(p_player_id,'')),''),'') then
      raise exception 'معرّف الطلب مستخدم لطلب مختلف.' using errcode='22023';
    end if;
    select a.id,a.supplier_order_uuid into v_attempt_id,v_supplier_uuid
      from private.baran_supplier_order_attempts a
     where a.order_id=v_existing.id order by a.attempt_number desc limit 1;
    if v_attempt_id is null or v_supplier_uuid is null then
      raise exception 'محاولة المورد السابقة غير مكتملة؛ أوقفنا التكرار للمراجعة' using errcode='55000';
    end if;
    return jsonb_build_object('success',true,'duplicate',true,'order_id',v_existing.id,
      'status',v_existing.status,'supplier_order_uuid',v_supplier_uuid,'supplier_sku',p_product_id);
  end if;

  select ai.product_id,ai.product_name,ai.product_data,ai.page_data,ai.updated_at
    into v_audit
    from public.baran_homscard_audit_items ai
   where ai.product_id=p_product_id and ai.page_status='success'
   order by ai.updated_at desc limit 1;
  if not found or v_audit.updated_at < now()-interval '24 hours'
     or coalesce(v_audit.product_data->>'product_type','') <> 'quantity'
     or coalesce((v_audit.product_data->>'available')::boolean,false) is not true
     or coalesce(v_audit.page_data->>'text','') !~* 'player\s*id' then
    raise exception 'بيانات المنتج لدى HomsCard غير محدثة أو غير متاحة' using errcode='55000';
  end if;

  v_category_raw := btrim(coalesce(v_audit.product_data->>'category',''));
  v_category := regexp_replace(v_category_raw,'^ال','');
  v_product_category := case
    when v_category like 'ألعاب%' or v_category like 'جواكر%' then 'game'
    when v_category like 'تطبيقات%' or v_category like 'اتصالات%' then 'app'
    when v_category like 'محافظ%' then 'gift_card'
    else null end;
  if v_product_category is null
     or not (v_category_raw ilike '%جواكر%' or coalesce(v_audit.product_name,'') ilike '%جواكر%') then
    raise exception 'فئة المنتج غير معتمدة للشراء الآلي' using errcode='55000';
  end if;

  v_cost := nullif(v_audit.product_data->>'price','')::numeric;
  v_min := nullif(v_audit.product_data#>>'{qty_values,min}','')::integer;
  v_max := nullif(v_audit.product_data#>>'{qty_values,max}','')::integer;
  v_params := case when jsonb_typeof(v_audit.product_data->'params')='array'
                   then v_audit.product_data->'params' else '[]'::jsonb end;
  if v_cost is null or v_cost <= 0 or v_min is null or v_max is null
     or v_min < 1 or v_max < v_min or p_quantity < v_min or p_quantity > v_max then
    raise exception 'الكمية أو سعر المورد خارج الحدود المعتمدة' using errcode='22023';
  end if;
  if jsonb_array_length(v_params) <> 1
     or coalesce(v_params->>0,'') !~* 'player\s*id' then
    raise exception 'منتج جواكر المتغير يجب أن يطلب Player ID فقط' using errcode='55000';
  end if;
  if jsonb_array_length(v_params)=1 and (v_player is null or length(v_player)<2) then
    raise exception 'أدخل بيانات الحساب المطلوبة لهذا المنتج' using errcode='22023';
  end if;

  select s.id into v_supplier_id
    from public.suppliers s where lower(s.name)='homscard' and s.is_active=true limit 1;
  if v_supplier_id is null then raise exception 'مورد HomsCard غير مفعّل' using errcode='55000'; end if;
  if not public.baran_purchase_control_allows('jawaker','homscard',p_product_id) then
    raise exception 'شراء جواكر المتغير متوقف من مركز التحكم أو لم تكتمل مفاتيح الأمان الأربعة' using errcode='42501';
  end if;
  select * into v_config from private.baran_supplier_api_configs c
   where c.supplier_id=v_supplier_id for update;
  if not found or not v_config.integration_enabled or not v_config.execution_enabled
     or v_config.connection_status <> 'ready'
     or v_config.create_order_path <> '/order.php'
     or v_config.order_status_path <> '/check.php'
     or v_config.auth_secret_name is null then
    raise exception 'تنفيذ HomsCard غير مفعّل أو غير جاهز؛ لم يتم إنشاء طلب أو خصم رصيد' using errcode='55000';
  end if;

  select coalesce(p.markup_percent,ss.product_markup_percent),
         ss.market_exchange_rate*(1+ss.fx_buffer_percent/100)/100
    into v_markup,v_rate
    from public.store_settings ss
    left join public.products p on p.product_code='HOMSCARD_VAR_'||p_product_id
   where ss.id='main';
  if v_markup is null or v_markup<0 or v_rate is null or v_rate<=0 then
    raise exception 'إعدادات التسعير غير صالحة' using errcode='22023';
  end if;
  v_sale_unit := round(v_cost*(1+v_markup/100),8);
  v_product_code := 'HOMSCARD_VAR_'||p_product_id;
  v_product_name := left(coalesce(nullif(v_audit.product_name,''),v_audit.product_data->>'name','منتج HomsCard'),120);

  insert into public.products(product_code,category,name,description,price_usd,price_syp,is_active,catalog_group)
  values(v_product_code,v_product_category,v_product_name,
    'HomsCard variable-quantity product #'||p_product_id,v_sale_unit,
    round(v_sale_unit*v_rate,6),true,'homscard_variable')
  on conflict(product_code) do update set
    category=excluded.category,name=excluded.name,description=excluded.description,
    price_usd=excluded.price_usd,price_syp=excluded.price_syp,is_active=true,
    catalog_group='homscard_variable',updated_at=now();

  insert into public.supplier_products(supplier_id,product_id,supplier_sku,unit_cost,currency,is_preferred,input_schema,notes)
  select v_supplier_id,p.id,p_product_id,v_cost,'USD',true,
    case when jsonb_array_length(v_params)=1 then
      jsonb_build_array(jsonb_build_object('name',v_params->>0,'required',true))
    else '[]'::jsonb end,
    'Synced from the latest successful HomsCard audit'
  from public.products p where p.product_code=v_product_code
  on conflict(supplier_id,product_id) do update set
    supplier_sku=excluded.supplier_sku,unit_cost=excluded.unit_cost,currency='USD',
    is_preferred=true,input_schema=excluded.input_schema,updated_at=now();

  insert into public.wallets(user_id,balance_usd,balance_syp)
  values(p_user_id,0,0) on conflict(user_id) do nothing;
  insert into public.orders(user_id,product_code,player_id,quantity,payment_currency,client_request_id)
  values(p_user_id,v_product_code,v_player,p_quantity,p_payment_currency,p_request_id)
  returning * into v_order;

  v_amount := case when p_payment_currency='USD' then v_order.total_price_usd
                   else v_order.total_price_syp end;
  select case when p_payment_currency='USD' then w.balance_usd else w.balance_syp end
    into v_balance from public.wallets w where w.user_id=p_user_id for update;
  if v_amount is null or v_amount<=0 or v_balance is null or v_balance<v_amount then
    raise exception 'رصيد محفظتك غير كافٍ لإتمام الطلب';
  end if;

  update public.wallets set
    balance_usd=case when p_payment_currency='USD' then balance_usd-v_amount else balance_usd end,
    balance_syp=case when p_payment_currency='SYP' then balance_syp-v_amount else balance_syp end
   where user_id=p_user_id;
  insert into public.wallet_transactions(user_id,amount,currency,transaction_type,description,order_id)
  values(p_user_id,v_amount,p_payment_currency,'order_payment',
    'دفع طلب HomsCard #'||left(v_order.id::text,8),v_order.id)
  returning id into v_transaction_id;

  insert into public.order_fulfillment(order_id,supplier_status,dispatch_state)
  values(v_order.id,'not_sent','not_queued') on conflict(order_id) do nothing;

  v_prepare := public.baran_supplier_prepare_order(v_order.id);
  if nullif(v_prepare->>'supplier_id','')::uuid is distinct from v_supplier_id then
    raise exception 'اختيار المورد داخل مسار التجهيز لا يطابق HomsCard؛ ألغينا الطلب والخصم' using errcode='55000';
  end if;
  if coalesce((v_prepare->>'queued')::boolean,false) is not true then
    raise exception 'تعذر تجهيز الطلب لدى HomsCard: %',coalesce(v_prepare->>'message','unknown');
  end if;
  v_attempt_id := nullif(v_prepare->>'attempt_id','')::uuid;
  select a.supplier_order_uuid into v_supplier_uuid
    from private.baran_supplier_order_attempts a where a.id=v_attempt_id;
  if v_attempt_id is null or v_supplier_uuid is null then
    raise exception 'تعذر إنشاء محاولة HomsCard أو UUID صالح؛ ألغينا الطلب والخصم' using errcode='55000';
  end if;
  update public.order_fulfillment set supplier_order_uuid=v_supplier_uuid,updated_at=now()
   where order_id=v_order.id;

  return jsonb_build_object('success',true,'duplicate',false,'order_id',v_order.id,
    'status','awaiting_supplier','amount_charged',v_amount,'payment_currency',p_payment_currency,
    'supplier_order_uuid',v_supplier_uuid,'supplier_sku',p_product_id,
    'attempt_id',v_attempt_id,'quantity',p_quantity,'product_name',v_product_name);
end;
$function$;

revoke all on function public.baran_create_homscard_variable_order(uuid,text,integer,text,text,uuid) from public, anon, authenticated;

     or p_quantity is null or p_quantity < 1
     or p_payment_currency not in ('USD','SYP')
     or length(coalesce(p_player_id,'')) > 100 then
    raise exception 'بيانات الطلب غير صالحة' using errcode='22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':' || p_request_id::text,0));
  select * into v_existing from public.orders
   where user_id=p_user_id and client_request_id=p_request_id for update;
  if found then
    if v_existing.product_code <> ('HOMSCARD_VAR_'||p_product_id)
       or v_existing.quantity <> p_quantity
       or v_existing.payment_currency <> p_payment_currency
       or coalesce(v_existing.player_id,'') <> coalesce(nullif(btrim(coalesce(p_player_id,'')),''),'') then
      raise exception 'معرّف الطلب مستخدم لطلب مختلف.' using errcode='22023';
    end if;
    select a.id,a.supplier_order_uuid into v_attempt_id,v_supplier_uuid
      from private.baran_supplier_order_attempts a
     where a.order_id=v_existing.id order by a.attempt_number desc limit 1;
    return jsonb_build_object('success',true,'duplicate',true,'order_id',v_existing.id,
      'status',v_existing.status,'supplier_order_uuid',v_supplier_uuid);
  end if;

  select ai.product_id,ai.product_name,ai.product_data,ai.page_data,ai.updated_at
    into v_audit
    from public.baran_homscard_audit_items ai
   where ai.product_id=p_product_id and ai.page_status='success'
   order by ai.updated_at desc limit 1;
  if not found or v_audit.updated_at < now()-interval '24 hours'
     or coalesce(v_audit.product_data->>'product_type','') <> 'quantity'
     or coalesce((v_audit.product_data->>'available')::boolean,false) is not true
     or nullif(v_audit.page_data->>'text','') is null then
    raise exception 'بيانات المنتج لدى HomsCard غير محدثة أو غير متاحة' using errcode='55000';
  end if;

  v_category_raw := btrim(coalesce(v_audit.product_data->>'category',''));
  v_category := regexp_replace(v_category_raw,'^ال','');
  v_product_category := case
    when v_category like 'ألعاب%' then 'game'
    when v_category like 'تطبيقات%' or v_category like 'اتصالات%' then 'app'
    when v_category like 'محافظ%' then 'gift_card'
    else null end;
  if v_product_category is null then
    raise exception 'فئة المنتج غير معتمدة للشراء الآلي' using errcode='55000';
  end if;

  v_cost := nullif(v_audit.product_data->>'price','')::numeric;
  v_min := nullif(v_audit.product_data#>>'{qty_values,min}','')::integer;
  v_max := nullif(v_audit.product_data#>>'{qty_values,max}','')::integer;
  v_params := case when jsonb_typeof(v_audit.product_data->'params')='array'
                   then v_audit.product_data->'params' else '[]'::jsonb end;
  if v_cost is null or v_cost <= 0 or v_min is null or v_max is null
     or v_min < 1 or v_max < v_min or p_quantity < v_min or p_quantity > v_max then
    raise exception 'الكمية أو سعر المورد خارج الحدود المعتمدة' using errcode='22023';
  end if;
  if jsonb_array_length(v_params) > 1 then
    raise exception 'هذا المنتج يتطلب أكثر من حقل حساب؛ يلزم إعداد مخصص قبل الشراء' using errcode='55000';
  end if;
  if jsonb_array_length(v_params)=1 and (v_player is null or length(v_player)<2) then
    raise exception 'أدخل بيانات الحساب المطلوبة لهذا المنتج' using errcode='22023';
  end if;

  select s.id into v_supplier_id
    from public.suppliers s where lower(s.name)='homscard' and s.is_active=true limit 1;
  if v_supplier_id is null then raise exception 'مورد HomsCard غير مفعّل' using errcode='55000'; end if;
  select * into v_config from private.baran_supplier_api_configs c
   where c.supplier_id=v_supplier_id for update;
  if not found or not v_config.integration_enabled or not v_config.execution_enabled
     or v_config.connection_status <> 'ready'
     or v_config.create_order_path <> '/order.php'
     or v_config.order_status_path <> '/check.php'
     or v_config.auth_secret_name is null then
    raise exception 'تنفيذ HomsCard غير مفعّل أو غير جاهز؛ لم يتم إنشاء طلب أو خصم رصيد' using errcode='55000';
  end if;

  select ss.product_markup_percent,
         ss.market_exchange_rate*(1+ss.fx_buffer_percent/100)
    into v_markup,v_rate from public.store_settings ss where ss.id='main';
  if v_markup is null or v_markup<0 or v_rate is null or v_rate<=0 then
    raise exception 'إعدادات التسعير غير صالحة' using errcode='22023';
  end if;
  v_sale_unit := round(v_cost*(1+v_markup/100),8);
  v_product_code := 'HOMSCARD_VAR_'||p_product_id;
  v_product_name := left(coalesce(nullif(v_audit.product_name,''),v_audit.product_data->>'name','منتج HomsCard'),120);

  insert into public.products(product_code,category,name,description,price_usd,price_syp,is_active,catalog_group)
  values(v_product_code,v_product_category,v_product_name,
    'HomsCard variable-quantity product #'||p_product_id,v_sale_unit,
    round(v_sale_unit*v_rate),true,'homscard_variable')
  on conflict(product_code) do update set
    category=excluded.category,name=excluded.name,description=excluded.description,
    price_usd=excluded.price_usd,price_syp=excluded.price_syp,is_active=true,
    catalog_group='homscard_variable',updated_at=now();

  insert into public.supplier_products(supplier_id,product_id,supplier_sku,unit_cost,currency,is_preferred,input_schema,notes)
  select v_supplier_id,p.id,p_product_id,v_cost,'USD',true,
    case when jsonb_array_length(v_params)=1 then
      jsonb_build_array(jsonb_build_object('name',v_params->>0,'required',true))
    else '[]'::jsonb end,
    'Synced from the latest successful HomsCard audit'
  from public.products p where p.product_code=v_product_code
  on conflict(supplier_id,product_id) do update set
    supplier_sku=excluded.supplier_sku,unit_cost=excluded.unit_cost,currency='USD',
    is_preferred=true,input_schema=excluded.input_schema,updated_at=now();

  insert into public.wallets(user_id,balance_usd,balance_syp)
  values(p_user_id,0,0) on conflict(user_id) do nothing;
  insert into public.orders(user_id,product_code,player_id,quantity,payment_currency,client_request_id)
  values(p_user_id,v_product_code,v_player,p_quantity,p_payment_currency,p_request_id)
  returning * into v_order;

  v_amount := case when p_payment_currency='USD' then v_order.total_price_usd
                   else v_order.total_price_syp end;
  select case when p_payment_currency='USD' then w.balance_usd else w.balance_syp end
    into v_balance from public.wallets w where w.user_id=p_user_id for update;
  if v_amount is null or v_amount<=0 or v_balance is null or v_balance<v_amount then
    raise exception 'رصيد محفظتك غير كافٍ لإتمام الطلب';
  end if;

  update public.wallets set
    balance_usd=case when p_payment_currency='USD' then balance_usd-v_amount else balance_usd end,
    balance_syp=case when p_payment_currency='SYP' then balance_syp-v_amount else balance_syp end
   where user_id=p_user_id;
  insert into public.wallet_transactions(user_id,amount,currency,transaction_type,description,order_id)
  values(p_user_id,v_amount,p_payment_currency,'order_payment',
    'دفع طلب HomsCard #'||left(v_order.id::text,8),v_order.id)
  returning id into v_transaction_id;

  insert into public.order_fulfillment(order_id,supplier_status,dispatch_state)
  values(v_order.id,'not_sent','not_queued') on conflict(order_id) do nothing;

  v_prepare := public.baran_supplier_prepare_order(v_order.id);
  if coalesce((v_prepare->>'queued')::boolean,false) is not true then
    raise exception 'تعذر تجهيز الطلب لدى HomsCard: %',coalesce(v_prepare->>'message','unknown');
  end if;
  v_attempt_id := nullif(v_prepare->>'attempt_id','')::uuid;
  select a.supplier_order_uuid into v_supplier_uuid
    from private.baran_supplier_order_attempts a where a.id=v_attempt_id;
  update public.order_fulfillment set supplier_order_uuid=v_supplier_uuid,updated_at=now()
   where order_id=v_order.id;

  return jsonb_build_object('success',true,'duplicate',false,'order_id',v_order.id,
    'status','awaiting_supplier','amount_charged',v_amount,'payment_currency',p_payment_currency,
    'supplier_order_uuid',v_supplier_uuid,'supplier_sku',p_product_id,
    'attempt_id',v_attempt_id,'quantity',p_quantity,'product_name',v_product_name);
end;
$function$;

revoke all on function public.baran_create_homscard_variable_order(uuid,text,integer,text,text,uuid) from public, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.baran_create_homscard_variable_order(uuid,text,integer,text,text,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.baran_create_homscard_fixed_order(uuid,text,text,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.baran_create_homscard_fixed_order(uuid,text,text,text,uuid) TO service_role;
