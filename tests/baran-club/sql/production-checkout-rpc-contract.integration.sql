
\set ON_ERROR_STOP on
-- Exact production checkout and supplier-preparation definitions copied by read-only pg_get_functiondef.
-- Disposable PostgreSQL only. No Supabase writes, no supplier HTTP calls, no production changes.

create schema if not exists private;
alter table public.orders alter column id set default gen_random_uuid();
alter table public.orders alter column status set default 'pending';
alter table public.orders
  add column if not exists quantity integer not null default 1,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists player_id text,
  add column if not exists client_request_id uuid,
  add column if not exists payment_currency text,
  add column if not exists unit_price_usd numeric(18,8),
  add column if not exists unit_price_syp numeric(18,6),
  add column if not exists total_price_syp numeric(18,2),
  add column if not exists exchange_rate numeric(18,4),
  add column if not exists catalog_fulfillment_class text not null default 'automatic_supplier'
    check (catalog_fulfillment_class in ('automatic_supplier','manual_only','review_required'));
alter table public.products
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists name text not null default 'Test product',
  add column if not exists price_usd numeric(20,8) not null default 0,
  add column if not exists price_syp numeric(18,2) not null default 0,
  add column if not exists is_active boolean not null default true,
  add column if not exists catalog_visible boolean not null default true,
  add column if not exists catalog_group text,
  add column if not exists markup_percent numeric(6,3) not null default 10,
  add column if not exists catalog_fulfillment_class text not null default 'automatic_supplier'
    check (catalog_fulfillment_class in ('automatic_supplier','manual_only','review_required'));
update public.products set id=gen_random_uuid() where id is null;
alter table public.products alter column id set default gen_random_uuid();
alter table public.products alter column id set not null;
create unique index if not exists products_test_id_unique on public.products(id);
alter table public.order_fulfillment
  add column if not exists supplier_id uuid,
  add column if not exists supplier_order_uuid uuid,
  add column if not exists supplier_status text not null default 'not_sent',
  add column if not exists dispatch_state text not null default 'not_queued',
  add column if not exists dispatch_attempt_count integer not null default 0,
  add column if not exists last_dispatch_at timestamptz,
  add column if not exists idempotency_key text,
  add column if not exists refund_status text not null default 'not_required',
  add column if not exists failure_reason text,
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists supplier_total_cost numeric(20,8),
  add column if not exists supplier_cost_currency text,
  add column if not exists supplier_cost_exchange_rate numeric(20,8);
alter table public.order_fulfillment alter column refund_status set default 'not_required';
alter table public.order_fulfillment alter column supplier_total_cost set default 0;
alter table public.order_fulfillment alter column supplier_cost_currency set default 'USD';
alter table public.order_fulfillment alter column dispatch_attempt_count set default 0;
alter table public.order_fulfillment alter column updated_at set default now();
alter table public.wallet_transactions alter column id set default gen_random_uuid();
alter table public.wallet_transactions add column if not exists description text;
alter table public.wallet_transactions add column if not exists created_at timestamptz not null default now();
alter table public.wallet_transactions add column if not exists created_at timestamptz not null default now();
create table if not exists private.baran_supplier_order_attempts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  supplier_id uuid not null,
  attempt_number integer not null,
  idempotency_key text,
  attempt_status text not null default 'prepared',
  supplier_order_uuid uuid default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table private.baran_supplier_order_attempts
  add column if not exists idempotency_key text;
alter table private.baran_supplier_order_attempts
  alter column supplier_order_uuid set default gen_random_uuid();

create table if not exists public.suppliers(
 id uuid primary key,name text not null,is_active boolean not null default true
);
create table if not exists private.baran_supplier_events(
 id uuid primary key default gen_random_uuid(),
 supplier_id uuid,
 order_id uuid,
 event_type text not null check(event_type in ('configuration','health_check','balance_check','order_submit','order_status','refund','error','simulation')),
 severity text not null default 'info' check(severity in ('info','warning','error','critical')),
 message text not null check(length(message) between 2 and 500),
 details jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now()
);
create table if not exists public.supplier_products(
 id uuid primary key default gen_random_uuid(),
 supplier_id uuid not null,product_id uuid not null,supplier_sku text,
 unit_cost numeric(20,8) not null,currency text not null,
 is_preferred boolean not null default false,input_schema jsonb not null default '[]'::jsonb,
 created_at timestamptz not null default now()
);
create table if not exists public.store_settings(
 id text primary key,exchange_rate numeric(18,4) not null,
 market_exchange_rate numeric(20,6) not null,fx_buffer_percent numeric(6,3) not null,
 product_markup_percent numeric(6,3) not null
);
create table if not exists public.baran_homscard_audit_items(
 product_id text primary key,product_name text not null,product_data jsonb not null,
 page_data jsonb not null,page_status text not null,updated_at timestamptz not null default now()
);
create table if not exists private.baran_supplier_api_configs(
 supplier_id uuid primary key,create_order_path text,order_status_path text,auth_secret_name text,
 integration_enabled boolean not null default false,execution_enabled boolean not null default false,
 connection_status text not null default 'not_configured'
);
create table if not exists private.baran_supplier_balance_snapshots(
 id uuid primary key default gen_random_uuid(),supplier_id uuid not null,balance numeric(18,4),
 currency text not null,status text not null,checked_at timestamptz not null default now(),
 threshold numeric(18,4) not null default 0,details jsonb not null default '{}'::jsonb
);
create table if not exists private.baran_purchase_controls(
 scope text not null,scope_key text not null,enabled boolean not null default false,
 note text not null default '',updated_by uuid,updated_at timestamptz not null default now(),
 primary key(scope,scope_key)
);
create table if not exists private.baran_club_order_discount_allocations (
 id uuid primary key default gen_random_uuid(),
 order_id uuid,
 gross_amount_usd numeric(20,8),
 discount_amount_usd numeric(20,8),
 net_amount_usd numeric(20,8),
 gross_amount_syp numeric(20,0),
 discount_amount_syp numeric(20,0),
 net_amount_syp numeric(20,0),
 fx_snapshot numeric(20,8),
 coupon_id uuid,
 coupon_code_hash bytea,
 coupon_face_value_usd numeric(12,2),
 reservation_token uuid,
 payment_currency text,
 created_at timestamptz not null default now()
);

create table if not exists private.baran_payment_intents(
 id uuid primary key default gen_random_uuid(),order_id uuid,deposit_request_id uuid,
 provider_key text not null,amount numeric(20,8) not null,currency text not null,
 status text not null default 'pending',idempotency_key text not null unique,
 provider_transaction_id text unique,provider_reference text,created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),paid_at timestamptz,metadata jsonb not null default '{}'::jsonb
);
create unique index if not exists baran_payment_intents_one_order_provider
 on private.baran_payment_intents(order_id,provider_key) where order_id is not null;
create unique index if not exists baran_supplier_attempt_idempotency_unique
 on private.baran_supplier_order_attempts(idempotency_key) where idempotency_key is not null;
create unique index if not exists orders_user_client_request_unique
 on public.orders(user_id,client_request_id) where client_request_id is not null;

insert into public.store_settings(id,exchange_rate,market_exchange_rate,fx_buffer_percent,product_markup_percent)
values('main',159.75,15975,0,4)
on conflict(id) do update set exchange_rate=excluded.exchange_rate,
 market_exchange_rate=excluded.market_exchange_rate,fx_buffer_percent=excluded.fx_buffer_percent,
 product_markup_percent=excluded.product_markup_percent;

insert into public.suppliers(id,name,is_active)
values('31000000-0000-0000-0000-000000000002','HomsCard',true)
on conflict(id) do update set name='HomsCard',is_active=true;

insert into public.products(product_code,category,name,price_usd,price_syp,is_active,catalog_visible,
 catalog_group,markup_percent)
values('HOMSCARD_TEST_ORDER','game','HomsCard test order',4.40,703,true,true,'homscard_variable',10)
on conflict(product_code) do update set category='game',name='HomsCard test order',
 price_usd=4.40,price_syp=703,is_active=true,catalog_visible=true,
 catalog_group='homscard_variable',markup_percent=10;

insert into public.supplier_products(supplier_id,product_id,supplier_sku,unit_cost,currency,is_preferred,input_schema)
select '31000000-0000-0000-0000-000000000002',p.id,'12345',4.00,'USD',true,
 '[{"label":"Player ID","required":true}]'::jsonb
from public.products p where p.product_code='HOMSCARD_TEST_ORDER'
on conflict do nothing;

insert into private.baran_supplier_api_configs(
 supplier_id,create_order_path,order_status_path,auth_secret_name,
 integration_enabled,execution_enabled,connection_status
) values('31000000-0000-0000-0000-000000000002','/order.php','/check.php',
 'TEST_ONLY_SECRET_REFERENCE',true,true,'ready')
on conflict(supplier_id) do update set create_order_path='/order.php',order_status_path='/check.php',
 auth_secret_name='TEST_ONLY_SECRET_REFERENCE',integration_enabled=true,execution_enabled=true,
 connection_status='ready';

insert into private.baran_supplier_balance_snapshots(supplier_id,balance,currency,status,checked_at,threshold)
values('31000000-0000-0000-0000-000000000002',100,'USD','ok',now(),5);

insert into private.baran_purchase_controls(scope,scope_key,enabled,note)
values('store','checkout',true,'CI fixture'),('supplier','homscard',true,'CI fixture'),
 ('product','12345',true,'CI fixture')
on conflict(scope,scope_key) do update set enabled=true,note='CI fixture';

insert into public.baran_homscard_audit_items(product_id,product_name,product_data,page_data,page_status,updated_at)
values('12345','HomsCard test order',
 '{"available":true,"product_type":"quantity","params":["Player ID"],"qty_values":{"min":1,"max":100}}'::jsonb,
 '{"text":"Player ID"}'::jsonb,'success',now())
on conflict(product_id) do update set product_data=excluded.product_data,page_data=excluded.page_data,
 page_status='success',updated_at=now();

insert into auth.users(id)
values('00000000-0000-0000-0000-000000000021')
on conflict(id) do nothing;

insert into public.wallets(user_id,balance_usd,balance_syp)
values('00000000-0000-0000-0000-000000000021',100,100000)
on conflict(user_id) do update set balance_usd=100,balance_syp=100000;
create schema if not exists baran_club_private;
create table if not exists baran_club_private.coupons (
 id uuid primary key,
 user_id uuid not null,
 code_hash bytea not null,
 points_spent integer not null default 0,
 discount_amount_usd numeric(12,2) not null default 0,
 status text not null default 'active',
 expires_at timestamptz not null,
 created_at timestamptz not null default now()
);

create table if not exists public.order_status_events (
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null,
 old_status text,
 new_status text not null,
 customer_message text,
 created_at timestamptz not null default now()
);

insert into baran_club_private.coupons(id,user_id,code_hash,points_spent,discount_amount_usd,status,expires_at)
values
 ('30000000-0000-0000-0000-000000009006','00000000-0000-0000-0000-000000000021',decode(repeat('a1',32),'hex'),1000,0.25,'active',now()+interval '30 days'),
 ('30000000-0000-0000-0000-000000009007','00000000-0000-0000-0000-000000000021',decode(repeat('b2',32),'hex'),1000,0.25,'active',now()+interval '30 days'),
 ('30000000-0000-0000-0000-000000009008','00000000-0000-0000-0000-000000000021',decode(repeat('c3',32),'hex'),1000,0.25,'active',now()+interval '30 days')
on conflict(id) do nothing;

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
  market_rate numeric;
  fx_buffer numeric;
BEGIN
  SELECT p.price_usd, p.price_syp, p.catalog_group
    INTO current_price, current_price_syp, product_group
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

  IF product_group IN ('homscard_variable','homscard_fixed') THEN
    new.unit_price_syp := greatest(
      round(current_price * current_rate),
      coalesce(current_price_syp, 0)
    );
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

  RETURN new;
END;
$function$;


CREATE OR REPLACE FUNCTION private.baran_record_wallet_order_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.transaction_type = 'order_payment' and new.order_id is not null then
    insert into private.baran_payment_intents(
      order_id, provider_key, amount, currency, status, idempotency_key,
      provider_transaction_id, paid_at, metadata
    )
    values (
      new.order_id, 'wallet', abs(new.amount), new.currency, 'paid',
      'wallet-order:' || new.order_id::text,
      new.id::text, coalesce(new.created_at, now()),
      jsonb_build_object('source','wallet_transaction','wallet_transaction_id',new.id)
    )
    on conflict (idempotency_key) do nothing;
  end if;
  return new;
end;
$function$;


CREATE OR REPLACE FUNCTION private.baran_require_paid_order_before_fulfillment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_payment_status text;
begin
  if new.dispatch_state in ('queued','sending','awaiting_result','succeeded','failed','refunded') then
    select pi.status into v_payment_status
    from private.baran_payment_intents pi
    where pi.order_id = new.order_id
      and pi.provider_key in ('wallet','sham_cash','manual')
    order by case when pi.status='paid' then 0 when pi.status='refunded' then 1 else 2 end,
             pi.created_at desc
    limit 1;

    if v_payment_status is null or v_payment_status not in ('paid','refunded') then
      raise exception 'لا يمكن إرسال الطلب أو تحديث تنفيذ المورد قبل وجود إثبات دفع موثوق.'
        using errcode='55000';
    end if;
  end if;
  return new;
end;
$function$;


CREATE OR REPLACE FUNCTION public.baran_homscard_selected_purchase_allows(p_product_sku text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT
    coalesce(bool_and(c.enabled),false)
    AND count(*)=3
    AND EXISTS (
      SELECT 1
      FROM public.suppliers s
      JOIN private.baran_supplier_api_configs cfg ON cfg.supplier_id=s.id
      WHERE lower(s.name)='homscard' AND s.is_active=true
        AND cfg.integration_enabled=true AND cfg.execution_enabled=true
        AND cfg.connection_status='ready'
        AND cfg.create_order_path='/order.php'
        AND cfg.order_status_path='/check.php'
        AND cfg.auth_secret_name IS NOT NULL
    )
  FROM private.baran_purchase_controls c
  WHERE (c.scope='store' AND c.scope_key='checkout')
     OR (c.scope='supplier' AND c.scope_key='homscard')
     OR (c.scope='product' AND c.scope_key=coalesce(p_product_sku,''));
$function$;


CREATE OR REPLACE FUNCTION public.baran_supplier_prepare_order(p_order_id uuid, p_verified_supplier_unit_cost numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_order public.orders%rowtype;
  v_f public.order_fulfillment%rowtype;
  v_supplier_id uuid;
  v_supplier_name text;
  v_sku text;
  v_unit_cost numeric;
  v_cost_currency text;
  v_config private.baran_supplier_api_configs%rowtype;
  v_balance numeric;
  v_balance_currency text;
  v_balance_status text;
  v_estimated_cost numeric;
  v_attempt integer;
  v_key text;
  v_attempt_id uuid;
begin
  if p_order_id is null then raise exception 'معرّف الطلب غير صحيح' using errcode='22023'; end if;
  select * into v_order from public.orders where id=p_order_id for update;
  if not found then raise exception 'الطلب غير موجود' using errcode='P0002'; end if;
  if v_order.status in ('completed','rejected','cancelled') then
    raise exception 'لا يمكن إرسال طلب نهائي إلى المورد' using errcode='55000';
  end if;

  select * into v_f from public.order_fulfillment where order_id=p_order_id for update;
  if not found then
    insert into public.order_fulfillment(order_id,supplier_status,dispatch_state)
    values(p_order_id,'not_sent','not_queued') returning * into v_f;
  end if;

  if v_f.dispatch_state in ('queued','sending','awaiting_result','succeeded','failed','refunded') then
    return jsonb_build_object('success',false,'blocked',true,'dispatch_state',v_f.dispatch_state,
      'message','الطلب لديه محاولة قائمة أو نتيجة نهائية؛ لن نكرر الإرسال.');
  end if;

  select sp.supplier_id,s.name,sp.supplier_sku,sp.unit_cost,sp.currency
    into v_supplier_id,v_supplier_name,v_sku,v_unit_cost,v_cost_currency
  from public.supplier_products sp
  join public.products p on p.id=sp.product_id
  join public.suppliers s on s.id=sp.supplier_id
  where p.product_code=v_order.product_code and p.is_active=true and s.is_active=true
  order by sp.is_preferred desc,sp.created_at asc
  limit 1;
  if v_supplier_id is null then
    update public.order_fulfillment set dispatch_state='manual_review',
      failure_reason='لا يوجد مورد فعّال مربوط بهذا المنتج',updated_at=now()
    where order_id=p_order_id;
    return jsonb_build_object('success',false,'blocked',true,'message','لا يوجد مورد فعّال مربوط بهذا المنتج.');
  end if;

  select * into v_config from private.baran_supplier_api_configs
   where supplier_id=v_supplier_id for update;
  if not found or not v_config.integration_enabled or not v_config.execution_enabled
     or v_config.connection_status<>'ready' then
    update public.order_fulfillment set supplier_id=v_supplier_id,dispatch_state='manual_review',
      failure_reason='ربط API المورد غير جاهز أو التنفيذ التلقائي متوقف',updated_at=now()
    where order_id=p_order_id;
    return jsonb_build_object('success',false,'blocked',true,'supplier_id',v_supplier_id,
      'supplier_name',v_supplier_name,'supplier_sku',v_sku,'message','ربط API المورد غير جاهز. بقي الطلب دون إرسال.');
  end if;

  select b.balance,b.currency,b.status into v_balance,v_balance_currency,v_balance_status
  from private.baran_supplier_balance_snapshots b
  where b.supplier_id=v_supplier_id and b.checked_at>=now()-interval '10 minutes'
  order by b.checked_at desc limit 1;
  if v_balance is null or v_balance_status not in ('ok','low') then
    update public.order_fulfillment set supplier_id=v_supplier_id,dispatch_state='manual_review',
      failure_reason='لا يوجد فحص رصيد حديث وآمن لدى المورد',updated_at=now()
    where order_id=p_order_id;
    return jsonb_build_object('success',false,'blocked',true,'supplier_id',v_supplier_id,
      'supplier_name',v_supplier_name,'supplier_sku',v_sku,
      'message','يلزم فحص رصيد المورد خلال آخر 10 دقائق قبل الإرسال. لم يتم إرسال الطلب.');
  end if;


  IF p_verified_supplier_unit_cost IS NULL
     OR p_verified_supplier_unit_cost<=0
     OR p_verified_supplier_unit_cost::text IN ('NaN','Infinity','-Infinity') THEN
    RAISE EXCEPTION 'تكلفة المورد المباشرة غير صالحة' USING errcode='22023';
  END IF;
  v_estimated_cost:=p_verified_supplier_unit_cost*v_order.quantity;
  if v_cost_currency<>v_balance_currency then
    if v_cost_currency='USD' and v_balance_currency='SYP' then
      v_estimated_cost:=v_estimated_cost*v_order.exchange_rate;
    elsif v_cost_currency='SYP' and v_balance_currency='USD' then
      v_estimated_cost:=v_estimated_cost/v_order.exchange_rate;
    end if;
  end if;
  if v_balance<v_estimated_cost then
    update public.order_fulfillment set supplier_id=v_supplier_id,dispatch_state='manual_review',
      failure_reason='رصيد المورد غير كافٍ للتكلفة التقديرية',updated_at=now()
    where order_id=p_order_id;
    return jsonb_build_object('success',false,'blocked',true,'supplier_id',v_supplier_id,
      'supplier_name',v_supplier_name,'supplier_sku',v_sku,
      'message','رصيد المورد لا يكفي للتكلفة التقديرية. لم يتم إرسال الطلب.');
  end if;

  v_attempt:=coalesce(v_f.dispatch_attempt_count,0)+1;
  v_key:='baran-order:'||p_order_id::text;
  insert into private.baran_supplier_order_attempts(
    order_id,supplier_id,attempt_number,idempotency_key,attempt_status
  ) values(p_order_id,v_supplier_id,v_attempt,v_key,'prepared')
  returning id into v_attempt_id;

  update public.order_fulfillment set supplier_id=v_supplier_id,supplier_status='not_sent',
    dispatch_state='queued',dispatch_attempt_count=v_attempt,last_dispatch_at=now(),
    idempotency_key=v_key,refund_status='not_required',failure_reason=null,updated_at=now()
  where order_id=p_order_id;
  if v_order.status<>'awaiting_supplier' then
    update public.orders set status='awaiting_supplier' where id=p_order_id;
    insert into public.order_status_events(order_id,old_status,new_status,customer_message)
    values(p_order_id,v_order.status,'awaiting_supplier','تم تجهيز الطلب للإرسال إلى المورد.');
  end if;

  insert into private.baran_supplier_events(supplier_id,order_id,event_type,severity,message,details)
  values(v_supplier_id,p_order_id,'order_submit','info','تم تجهيز طلب المورد ولم يتم إرساله من قاعدة البيانات',
    jsonb_build_object('attempt_id',v_attempt_id,'attempt_number',v_attempt,'idempotency_key',v_key,
      'estimated_cost',v_estimated_cost,'balance',v_balance,'currency',v_balance_currency));

  return jsonb_build_object('success',true,'queued',true,'attempt_id',v_attempt_id,
    'attempt_number',v_attempt,'idempotency_key',v_key,'supplier_id',v_supplier_id,
    'supplier_name',v_supplier_name,'supplier_sku',v_sku,'estimated_cost',v_estimated_cost,
    'balance',v_balance,'balance_currency',v_balance_currency,
    'message','تم تجهيز الطلب والتحقق من الرصيد. يلزم موصل API خارجي لإرساله فعلياً.');
end;
$function$;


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

  SELECT * INTO v_product
    FROM public.products p
   WHERE p.product_code=p_product_code
     AND p.is_active=true
     AND p.catalog_visible=true
     AND p.category IN ('game','app','ai','vpn','gift_card','subscription','wallet','telecom')
     AND p.catalog_group IN ('homscard_fixed','homscard_variable')
     AND p.price_usd>0 AND p.price_syp>0
   FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'المنتج غير معتمد أو غير ظاهر للبيع حالياً' USING errcode='55000';
  END IF;
  IF v_product.catalog_fulfillment_class IS DISTINCT FROM 'automatic_supplier' THEN
    RAISE EXCEPTION 'BARAN CLUB: catalog item is not classified for automatic supplier fulfillment' USING errcode='55000';
  END IF;

  SELECT s.id INTO v_supplier_id
    FROM public.suppliers s
   WHERE lower(s.name)='homscard' AND s.is_active=true
   LIMIT 1;
  IF v_supplier_id IS NULL THEN
    RAISE EXCEPTION 'مورد HomsCard غير مفعّل' USING errcode='55000';
  END IF;

  SELECT * INTO v_mapping
    FROM public.supplier_products sp
   WHERE sp.supplier_id=v_supplier_id AND sp.product_id=v_product.id
     AND sp.is_preferred=true AND sp.currency='USD' AND sp.unit_cost>0
   FOR SHARE;
  IF NOT FOUND OR v_mapping.supplier_sku !~ '^[0-9]{1,10}$' THEN
    RAISE EXCEPTION 'ربط المورد أو رمز SKU غير صالح' USING errcode='55000';
  END IF;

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

  SELECT * INTO v_config FROM private.baran_supplier_api_configs c
   WHERE c.supplier_id=v_supplier_id FOR UPDATE;
  IF NOT FOUND OR NOT v_config.integration_enabled OR NOT v_config.execution_enabled
     OR v_config.connection_status<>'ready'
     OR v_config.create_order_path<>'/order.php'
     OR v_config.order_status_path<>'/check.php'
     OR v_config.auth_secret_name IS NULL THEN
    RAISE EXCEPTION 'تنفيذ HomsCard غير مفعّل أو غير جاهز؛ لم يتم إنشاء طلب أو خصم رصيد' USING errcode='55000';
  END IF;

  INSERT INTO public.wallets(user_id,balance_usd,balance_syp)
  VALUES(p_user_id,0,0) ON CONFLICT(user_id) DO NOTHING;

  INSERT INTO public.orders(
    user_id,product_code,player_id,quantity,payment_currency,client_request_id,catalog_fulfillment_class
  ) VALUES(p_user_id,p_product_code,v_player,p_quantity,p_payment_currency,p_request_id,v_product.catalog_fulfillment_class)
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
$function$;
;
CREATE OR REPLACE FUNCTION public.baran_create_homscard_selected_order(p_user_id uuid, p_product_code text, p_quantity integer, p_payment_currency text, p_player_id text, p_request_id uuid, p_verified_supplier_unit_cost numeric, p_coupon_code_hash bytea)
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
  v_coupon baran_club_private.coupons%rowtype;
  v_existing_coupon_hash bytea;
  v_reservation_token uuid;
  v_gross_usd numeric;
  v_gross_syp numeric;
  v_cost_total_usd numeric;
  v_discount_usd numeric;
  v_discount_syp numeric;
  v_net_usd numeric;
  v_net_syp numeric;
  v_face_cap_minor bigint;
  v_margin_cap_minor bigint;
  v_discount_minor bigint;
  v_face_cap_syp bigint;
  v_margin_cap_syp bigint;
BEGIN
  IF p_user_id IS NULL OR p_request_id IS NULL
     OR p_product_code IS NULL OR p_product_code !~ '^[A-Z0-9_]{3,100}$'
     OR p_quantity IS NULL OR p_quantity<1 OR p_quantity>100000000
     OR p_payment_currency IS NULL OR p_payment_currency NOT IN ('USD','SYP')
     OR v_player IS NULL OR length(v_player)<2 OR length(v_player)>100
     OR p_coupon_code_hash IS NULL OR octet_length(p_coupon_code_hash)<>32 THEN
    RAISE EXCEPTION 'بيانات الطلب غير صالحة' USING errcode='22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text||':'||p_request_id::text,0));

  SELECT * INTO v_existing
    FROM public.orders
   WHERE user_id=p_user_id AND client_request_id=p_request_id
   FOR UPDATE;
  IF FOUND THEN
    SELECT coupon_code_hash INTO v_existing_coupon_hash
      FROM private.baran_club_order_discount_allocations
     WHERE order_id=v_existing.id;
    IF v_existing_coupon_hash IS DISTINCT FROM p_coupon_code_hash THEN
      RAISE EXCEPTION 'معرّف الطلب مستخدم بقسيمة مختلفة؛ أوقفنا التكرار' USING errcode='22023';
    END IF;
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

  SELECT * INTO v_product
    FROM public.products p
   WHERE p.product_code=p_product_code
     AND p.is_active=true
     AND p.catalog_visible=true
     AND p.category IN ('game','app','ai','vpn','gift_card','subscription','wallet','telecom')
     AND p.catalog_group IN ('homscard_fixed','homscard_variable')
     AND p.price_usd>0 AND p.price_syp>0
   FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'المنتج غير معتمد أو غير ظاهر للبيع حالياً' USING errcode='55000';
  END IF;
  IF v_product.catalog_fulfillment_class IS DISTINCT FROM 'automatic_supplier' THEN
    RAISE EXCEPTION 'BARAN CLUB: catalog item is not classified for automatic supplier fulfillment' USING errcode='55000';
  END IF;

  SELECT s.id INTO v_supplier_id
    FROM public.suppliers s
   WHERE lower(s.name)='homscard' AND s.is_active=true
   LIMIT 1;
  IF v_supplier_id IS NULL THEN
    RAISE EXCEPTION 'مورد HomsCard غير مفعّل' USING errcode='55000';
  END IF;

  SELECT * INTO v_mapping
    FROM public.supplier_products sp
   WHERE sp.supplier_id=v_supplier_id AND sp.product_id=v_product.id
     AND sp.is_preferred=true AND sp.currency='USD' AND sp.unit_cost>0
   FOR SHARE;
  IF NOT FOUND OR v_mapping.supplier_sku !~ '^[0-9]{1,10}$' THEN
    RAISE EXCEPTION 'ربط المورد أو رمز SKU غير صالح' USING errcode='55000';
  END IF;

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

  SELECT * INTO v_config FROM private.baran_supplier_api_configs c
   WHERE c.supplier_id=v_supplier_id FOR UPDATE;
  IF NOT FOUND OR NOT v_config.integration_enabled OR NOT v_config.execution_enabled
     OR v_config.connection_status<>'ready'
     OR v_config.create_order_path<>'/order.php'
     OR v_config.order_status_path<>'/check.php'
     OR v_config.auth_secret_name IS NULL THEN
    RAISE EXCEPTION 'تنفيذ HomsCard غير مفعّل أو غير جاهز؛ لم يتم إنشاء طلب أو خصم رصيد' USING errcode='55000';
  END IF;

  INSERT INTO public.wallets(user_id,balance_usd,balance_syp)
  VALUES(p_user_id,0,0) ON CONFLICT(user_id) DO NOTHING;

  INSERT INTO public.orders(
    user_id,product_code,player_id,quantity,payment_currency,client_request_id,catalog_fulfillment_class
  ) VALUES(p_user_id,p_product_code,v_player,p_quantity,p_payment_currency,p_request_id,v_product.catalog_fulfillment_class)
  RETURNING * INTO v_order;

  SELECT * INTO v_coupon
    FROM baran_club_private.coupons
   WHERE user_id=p_user_id AND code_hash=p_coupon_code_hash
     AND status='active' AND (expires_at IS NULL OR expires_at>now())
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'BARAN CLUB: coupon is not available for this account' USING errcode='55000';
  END IF;

  v_gross_usd:=v_order.total_price_usd;
  v_gross_syp:=v_order.total_price_syp;
  v_cost_total_usd:=p_verified_supplier_unit_cost*p_quantity;
  IF v_gross_usd IS NULL OR v_gross_syp IS NULL OR v_order.exchange_rate<=0
     OR v_gross_usd<=v_cost_total_usd THEN
    RAISE EXCEPTION 'BARAN CLUB: verified positive pre-discount gross profit is required' USING errcode='55000';
  END IF;

  IF p_payment_currency='USD' THEN
    v_face_cap_minor:=floor(v_coupon.discount_amount_usd*100)::bigint;
    v_margin_cap_minor:=floor((v_gross_usd-v_cost_total_usd)*25)::bigint;
    v_discount_minor:=least(v_face_cap_minor,v_margin_cap_minor);
    v_discount_usd:=v_discount_minor/100.0;
    v_net_usd:=round(v_gross_usd-v_discount_usd,8);
    v_net_syp:=round(v_net_usd*v_order.exchange_rate,0);
    v_discount_syp:=v_gross_syp-v_net_syp;
  ELSE
    v_face_cap_syp:=floor(v_coupon.discount_amount_usd*v_order.exchange_rate)::bigint;
    v_margin_cap_syp:=floor((v_gross_syp-v_cost_total_usd*v_order.exchange_rate)*0.25)::bigint;
    v_discount_syp:=least(v_face_cap_syp,v_margin_cap_syp);
    v_net_syp:=v_gross_syp-v_discount_syp;
    v_net_usd:=round(v_net_syp/v_order.exchange_rate,8);
    v_discount_usd:=round(v_gross_usd-v_net_usd,8);
  END IF;

  IF coalesce(v_discount_usd,0)<=0 OR coalesce(v_discount_syp,0)<=0
     OR v_net_usd<=v_cost_total_usd
     OR v_net_syp<=v_cost_total_usd*v_order.exchange_rate THEN
    RAISE EXCEPTION 'BARAN CLUB: coupon has no safe positive-profit discount for this order' USING errcode='55000';
  END IF;

  UPDATE public.orders SET total_price_usd=v_net_usd,total_price_syp=v_net_syp
   WHERE id=v_order.id RETURNING * INTO v_order;

  v_reservation_token:=gen_random_uuid();
  INSERT INTO private.baran_club_order_discount_allocations(
    order_id,gross_amount_usd,discount_amount_usd,net_amount_usd,
    gross_amount_syp,discount_amount_syp,net_amount_syp,fx_snapshot,
    coupon_id,coupon_code_hash,coupon_face_value_usd,reservation_token,payment_currency
  ) VALUES(
    v_order.id,v_gross_usd,v_discount_usd,v_net_usd,
    v_gross_syp,v_discount_syp,v_net_syp,v_order.exchange_rate,
    v_coupon.id,p_coupon_code_hash,v_coupon.discount_amount_usd,v_reservation_token,p_payment_currency
  );

  PERFORM baran_club_private.reserve_coupon(
    v_coupon.id,p_user_id,v_order.id,v_reservation_token,
    now()+interval '5 minutes','coupon-reserve:'||p_request_id::text
  );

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
$function$;
;

-- Immutable order-time provenance: catalog edits are allowed, order snapshots are not.
create or replace function private.baran_club_guard_order_provenance_snapshot()
returns trigger
language plpgsql
set search_path = ''
as $guard$
begin
  if old.catalog_fulfillment_class is distinct from new.catalog_fulfillment_class then
    raise exception 'BARAN CLUB: order catalog provenance snapshot is immutable'
      using errcode='55000';
  end if;
  return new;
end;
$guard$;

create trigger baran_club_order_provenance_snapshot_immutable
before update of catalog_fulfillment_class on public.orders
for each row execute function private.baran_club_guard_order_provenance_snapshot();

create trigger orders_set_price_snapshot
before insert on public.orders
for each row execute function public.set_order_price_snapshot();
create trigger baran_wallet_order_payment_record
after insert on public.wallet_transactions
for each row execute function private.baran_record_wallet_order_payment();
create trigger baran_require_paid_order_before_fulfillment
before insert or update on public.order_fulfillment
for each row execute function private.baran_require_paid_order_before_fulfillment();

grant select,insert,update on public.products,public.suppliers,public.supplier_products,public.store_settings,
 public.baran_homscard_audit_items,public.orders,public.wallets,public.wallet_transactions,
 public.order_fulfillment,public.order_status_events to service_role;
grant select,insert,update on private.baran_supplier_api_configs,private.baran_supplier_balance_snapshots,
 private.baran_supplier_order_attempts,private.baran_supplier_events,private.baran_payment_intents,
 private.baran_purchase_controls to service_role;
grant execute on function public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric) to service_role;
grant execute on function public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric,bytea) to service_role;
grant execute on function public.baran_supplier_prepare_order(uuid,numeric) to service_role;

-- Clients may read catalog/orders but cannot write the classification or invoke checkout RPCs.
revoke insert,update on public.products,public.orders from anon,authenticated;
revoke all on function public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric) from public,anon,authenticated;
revoke all on function public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric,bytea) from public,anon,authenticated;
grant execute on function public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric) to service_role;
grant execute on function public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric,bytea) to service_role;

do $provenance_acl$
begin
  if has_table_privilege('anon','public.products','INSERT')
     or has_table_privilege('anon','public.products','UPDATE')
     or has_table_privilege('authenticated','public.products','INSERT')
     or has_table_privilege('authenticated','public.products','UPDATE')
     or has_table_privilege('anon','public.orders','INSERT')
     or has_table_privilege('anon','public.orders','UPDATE')
     or has_table_privilege('authenticated','public.orders','INSERT')
     or has_table_privilege('authenticated','public.orders','UPDATE') then
    raise exception 'FAIL: client role can directly write catalog or order provenance';
  end if;
  if has_function_privilege('anon','public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric)','EXECUTE')
     or has_function_privilege('authenticated','public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric)','EXECUTE')
     or has_function_privilege('anon','public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric,bytea)','EXECUTE')
     or has_function_privilege('authenticated','public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric,bytea)','EXECUTE') then
    raise exception 'FAIL: client role can invoke privileged checkout RPC';
  end if;
  if not has_function_privilege('service_role','public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric)','EXECUTE')
     or not has_function_privilege('service_role','public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric,bytea)','EXECUTE') then
    raise exception 'FAIL: server role cannot invoke trusted checkout RPC';
  end if;
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public'
      and p.proname='baran_create_homscard_selected_order'
      and coalesce(p.proargnames,array[]::text[]) @> array['catalog_fulfillment_class']::text[]
  ) then
    raise exception 'FAIL: checkout RPC exposes catalog classification as a client parameter';
  end if;
end;
$provenance_acl$;

set role authenticated;
do $client_write_probe$
begin
  begin
    update public.products set catalog_fulfillment_class='manual_only'
      where product_code='HOMSCARD_TEST_ORDER';
    raise exception 'FAIL: authenticated role updated catalog classification';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.orders set catalog_fulfillment_class='manual_only'
      where client_request_id='00000000-0000-0000-0000-000000000401';
    raise exception 'FAIL: authenticated role rewrote order provenance snapshot';
  exception when insufficient_privilege then null;
  end;
end;
$client_write_probe$;
reset role;

grant usage on schema private, baran_club_private to service_role;

set role service_role;
do $test$
declare
 v_usd jsonb;
 v_syp jsonb;
 v_duplicate jsonb;
 v_order_usd uuid;
 v_order_syp uuid;
 v_before_usd numeric;
 v_before_syp numeric;
begin
 v_usd:=public.baran_create_homscard_selected_order(
  '00000000-0000-0000-0000-000000000021','HOMSCARD_TEST_ORDER',2,'USD',
  'PLAYER-TEST-USD','00000000-0000-0000-0000-000000000401',4.00
 );
 if v_usd->>'success' is distinct from 'true'
    or coalesce(v_usd->>'duplicate','false') is distinct from 'false'
    or (v_usd->>'amount_charged')::numeric is distinct from 8.80
    or v_usd->>'payment_currency' is distinct from 'USD'
    or v_usd->>'status' is distinct from 'awaiting_supplier'
    or coalesce(v_usd->>'supplier_order_uuid','')='' then
   raise exception 'FAIL: production checkout clone did not return expected USD queued order: %',v_usd;
 end if;
 v_order_usd:=(v_usd->>'order_id')::uuid;
 if (select catalog_fulfillment_class from public.orders where id=v_order_usd) is distinct from 'automatic_supplier'
    or (select total_price_usd from public.orders where id=v_order_usd) is distinct from 8.80
    or (select total_price_syp from public.orders where id=v_order_usd) is distinct from 1406.00
    or (select exchange_rate from public.orders where id=v_order_usd) is distinct from 159.75
    or (select player_id from public.orders where id=v_order_usd) is distinct from 'PLAYER-TEST-USD'
    or (select balance_usd from public.wallets where user_id='00000000-0000-0000-0000-000000000021') is distinct from 91.20
    or (select amount from private.baran_payment_intents where order_id=v_order_usd and provider_key='wallet') is distinct from 8.80
    or (select status from private.baran_payment_intents where order_id=v_order_usd and provider_key='wallet') is distinct from 'paid'
    or (select amount from public.wallet_transactions where order_id=v_order_usd and transaction_type='order_payment') is distinct from 8.80
    or (select dispatch_state from public.order_fulfillment where order_id=v_order_usd) is distinct from 'queued'
    or (select attempt_status from private.baran_supplier_order_attempts where order_id=v_order_usd) is distinct from 'prepared'
    or (select supplier_order_uuid from private.baran_supplier_order_attempts where order_id=v_order_usd) is null then
   raise exception 'FAIL: USD order, payment intent, wallet, fulfillment and supplier attempt did not reconcile';
 end if;

 -- Even the trusted service role cannot rewrite an already-created order snapshot.
 begin
  update public.orders set catalog_fulfillment_class='manual_only' where id=v_order_usd;
  raise exception 'FAIL: order provenance snapshot was mutable after checkout';
 exception when sqlstate '55000' then
  if sqlerrm<>'BARAN CLUB: order catalog provenance snapshot is immutable' then raise; end if;
 end;
 if (select catalog_fulfillment_class from public.orders where id=v_order_usd) is distinct from 'automatic_supplier' then
   raise exception 'FAIL: attempted privileged update changed order-time provenance';
 end if;

 -- A later catalog classification change must not rewrite the existing order snapshot or duplicate replay.
 update public.products set catalog_fulfillment_class='manual_only'
  where product_code='HOMSCARD_TEST_ORDER';
 v_duplicate:=public.baran_create_homscard_selected_order(
  '00000000-0000-0000-0000-000000000021','HOMSCARD_TEST_ORDER',2,'USD',
  'PLAYER-TEST-USD','00000000-0000-0000-0000-000000000401',4.00
 );
 if (select catalog_fulfillment_class from public.orders where id=v_order_usd) is distinct from 'automatic_supplier' then
   raise exception 'FAIL: catalog edit rewrote the immutable order-time provenance snapshot';
 end if;
 update public.products set catalog_fulfillment_class='automatic_supplier'
  where product_code='HOMSCARD_TEST_ORDER';
 if v_duplicate->>'duplicate' is distinct from 'true'
    or (v_duplicate->>'order_id')::uuid is distinct from v_order_usd
    or (select count(*) from public.orders where client_request_id='00000000-0000-0000-0000-000000000401')<>1
    or (select count(*) from public.wallet_transactions where order_id=v_order_usd and transaction_type='order_payment')<>1
    or (select balance_usd from public.wallets where user_id='00000000-0000-0000-0000-000000000021') is distinct from 91.20 then
   raise exception 'FAIL: duplicate selected checkout was not idempotent';
 end if;

 begin
  perform public.baran_create_homscard_selected_order(
   '00000000-0000-0000-0000-000000000021','HOMSCARD_TEST_ORDER',2,'USD',
   'PLAYER-DIFFERENT','00000000-0000-0000-0000-000000000401',4.00
  );
  raise exception 'FAIL: selected checkout accepted a conflicting request payload';
 exception when others then
  if sqlerrm like 'FAIL:%' then raise; end if;
 end;

 v_syp:=public.baran_create_homscard_selected_order(
  '00000000-0000-0000-0000-000000000021','HOMSCARD_TEST_ORDER',2,'SYP',
  'PLAYER-TEST-SYP','00000000-0000-0000-0000-000000000402',4.00
 );
 if v_syp->>'success' is distinct from 'true'
    or (v_syp->>'amount_charged')::numeric is distinct from 1406.00
    or v_syp->>'payment_currency' is distinct from 'SYP' then
   raise exception 'FAIL: production checkout clone did not reconcile SYP payment: %',v_syp;
 end if;
 v_order_syp:=(v_syp->>'order_id')::uuid;
 if (select balance_syp from public.wallets where user_id='00000000-0000-0000-0000-000000000021') is distinct from 98594.00
    or (select amount from private.baran_payment_intents where order_id=v_order_syp and provider_key='wallet') is distinct from 1406.00
    or (select currency from private.baran_payment_intents where order_id=v_order_syp and provider_key='wallet') is distinct from 'SYP' then
   raise exception 'FAIL: SYP wallet debit and payment intent did not reconcile';
 end if;

 select balance_usd,balance_syp into v_before_usd,v_before_syp
 from public.wallets where user_id='00000000-0000-0000-0000-000000000021';
 update private.baran_supplier_balance_snapshots set balance=1,checked_at=now()
 where supplier_id='31000000-0000-0000-0000-000000000002';
 begin
  perform public.baran_create_homscard_selected_order(
   '00000000-0000-0000-0000-000000000021','HOMSCARD_TEST_ORDER',2,'USD',
   'PLAYER-LOW-BALANCE','00000000-0000-0000-0000-000000000403',4.00
  );
  raise exception 'FAIL: selected checkout accepted insufficient supplier balance';
 exception when others then
  if sqlerrm like 'FAIL:%' then raise; end if;
 end;
 if (select balance_usd from public.wallets where user_id='00000000-0000-0000-0000-000000000021') is distinct from v_before_usd
    or (select balance_syp from public.wallets where user_id='00000000-0000-0000-0000-000000000021') is distinct from v_before_syp
    or exists(select 1 from public.orders where client_request_id='00000000-0000-0000-0000-000000000403')
    or exists(select 1 from public.wallet_transactions where order_id in (select id from public.orders where client_request_id='00000000-0000-0000-0000-000000000403'))
    or exists(select 1 from private.baran_payment_intents where order_id in (select id from public.orders where client_request_id='00000000-0000-0000-0000-000000000403')) then
   raise exception 'FAIL: supplier-balance failure left checkout/payment residue';
 end if;

 update private.baran_supplier_balance_snapshots set balance=100,checked_at=now()
 where supplier_id='31000000-0000-0000-0000-000000000002';
 update public.products set price_usd=4.39,price_syp=701
 where product_code='HOMSCARD_TEST_ORDER';
 begin
  perform public.baran_create_homscard_selected_order(
   '00000000-0000-0000-0000-000000000021','HOMSCARD_TEST_ORDER',2,'USD',
   'PLAYER-STALE-PRICE','00000000-0000-0000-0000-000000000404',4.00
  );
  raise exception 'FAIL: selected checkout accepted sale price below live-cost floor';
 exception when others then
  if sqlerrm like 'FAIL:%' then raise; end if;
 end;
 if exists(select 1 from public.orders where client_request_id='00000000-0000-0000-0000-000000000404')
    or (select balance_usd from public.wallets where user_id='00000000-0000-0000-0000-000000000021') is distinct from v_before_usd then
   raise exception 'FAIL: sale-floor rejection created an order or changed wallet';
 end if;
 update public.products set price_usd=4.40,price_syp=703
 where product_code='HOMSCARD_TEST_ORDER';

 -- Manual-only catalog records are rejected before order creation or wallet debit.
 update public.products set catalog_fulfillment_class='manual_only'
  where product_code='HOMSCARD_TEST_ORDER';
 select balance_usd into v_before_usd from public.wallets
  where user_id='00000000-0000-0000-0000-000000000021';
 begin
  perform public.baran_create_homscard_selected_order(
   '00000000-0000-0000-0000-000000000021','HOMSCARD_TEST_ORDER',2,'USD',
   'PLAYER-MANUAL-ONLY','00000000-0000-0000-0000-000000000409',4.00
  );
  raise exception 'FAIL: selected checkout accepted a manual-only catalog record';
 exception when others then
  if sqlerrm like 'FAIL:%' then raise; end if;
 end;
 if exists(select 1 from public.orders where client_request_id='00000000-0000-0000-0000-000000000409')
    or exists(select 1 from public.wallet_transactions where order_id in (select id from public.orders where client_request_id='00000000-0000-0000-0000-000000000409'))
    or (select balance_usd from public.wallets where user_id='00000000-0000-0000-0000-000000000021') is distinct from v_before_usd then
  raise exception 'FAIL: manual-only checkout left order or wallet residue';
 end if;
 update public.products set catalog_fulfillment_class='automatic_supplier'
  where product_code='HOMSCARD_TEST_ORDER';

 -- New/unreviewed products must fail closed even when a supplier mapping exists.
 update public.products set catalog_fulfillment_class='review_required'
  where product_code='HOMSCARD_TEST_ORDER';
 select balance_usd into v_before_usd from public.wallets
  where user_id='00000000-0000-0000-0000-000000000021';
 begin
  perform public.baran_create_homscard_selected_order(
   '00000000-0000-0000-0000-000000000021','HOMSCARD_TEST_ORDER',2,'USD',
   'PLAYER-REVIEW-REQUIRED','00000000-0000-0000-0000-000000000410',4.00
  );
  raise exception 'FAIL: selected checkout accepted a review-required catalog record';
 exception when others then
  if sqlerrm like 'FAIL:%' then raise; end if;
 end;
 if exists(select 1 from public.orders where client_request_id='00000000-0000-0000-0000-000000000410')
    or exists(select 1 from public.wallet_transactions where order_id in (select id from public.orders where client_request_id='00000000-0000-0000-0000-000000000410'))
    or (select balance_usd from public.wallets where user_id='00000000-0000-0000-0000-000000000021') is distinct from v_before_usd then
  raise exception 'FAIL: review-required checkout left order or wallet residue';
 end if;
 update public.products set catalog_fulfillment_class='automatic_supplier'
  where product_code='HOMSCARD_TEST_ORDER';

 begin
  perform public.baran_create_homscard_selected_order(
   '00000000-0000-0000-0000-000000000021','HOMSCARD_TEST_ORDER',2,'USD',
   'PLAYER-ZERO-COST','00000000-0000-0000-0000-000000000405',0
  );
  raise exception 'FAIL: selected checkout accepted zero verified supplier cost';
 exception when others then
  if sqlerrm like 'FAIL:%' then raise; end if;
 end;
end;
$test$;
do $coupon_test$
declare
 v_coupon_order jsonb; v_duplicate jsonb; v_order_id uuid;
 v_before_usd numeric; v_before_syp numeric; v_order_syp_coupon uuid; v_coupon_syp jsonb;
begin
 v_coupon_order:=public.baran_create_homscard_selected_order(
  '00000000-0000-0000-0000-000000000021','HOMSCARD_TEST_ORDER',2,'USD',
  'PLAYER-TEST-COUPON','00000000-0000-0000-0000-000000000406',4.00,
  decode(repeat('a1',32),'hex')
 );
 if v_coupon_order->>'success' is distinct from 'true'
    or (v_coupon_order->>'amount_charged')::numeric is distinct from 8.60
    or v_coupon_order->>'payment_currency' is distinct from 'USD' then
  raise exception 'FAIL: coupon-aware captured checkout did not charge net USD amount: %',v_coupon_order;
 end if;
 v_order_id:=(v_coupon_order->>'order_id')::uuid;
 if (select total_price_usd from public.orders where id=v_order_id) is distinct from 8.60
    or (select total_price_syp from public.orders where id=v_order_id) is distinct from 1374
    or (select amount from public.wallet_transactions where order_id=v_order_id and transaction_type='order_payment') is distinct from 8.60
    or (select amount from private.baran_payment_intents where order_id=v_order_id and provider_key='wallet') is distinct from 8.60
    or (select gross_amount_usd from private.baran_club_order_discount_allocations where order_id=v_order_id) is distinct from 8.80
    or (select discount_amount_usd from private.baran_club_order_discount_allocations where order_id=v_order_id) is distinct from 0.20
    or (select net_amount_usd from private.baran_club_order_discount_allocations where order_id=v_order_id) is distinct from 8.60
    or (select gross_amount_syp from private.baran_club_order_discount_allocations where order_id=v_order_id) is distinct from 1406
    or (select discount_amount_syp from private.baran_club_order_discount_allocations where order_id=v_order_id) is distinct from 32
    or (select net_amount_syp from private.baran_club_order_discount_allocations where order_id=v_order_id) is distinct from 1374
    or (select coupon_face_value_usd from private.baran_club_order_discount_allocations where order_id=v_order_id) is distinct from 0.25
    or (select status from baran_club_private.coupons where id='30000000-0000-0000-0000-000000009006') is distinct from 'reserved'
    or (select reserved_order_id from baran_club_private.coupons where id='30000000-0000-0000-0000-000000009006') is distinct from v_order_id
    or (select balance_usd from public.wallets where user_id='00000000-0000-0000-0000-000000000021') is distinct from 82.60 then
  raise exception 'FAIL: coupon checkout gross/discount/net, wallet, payment, allocation or reservation diverged';
 end if;

 v_duplicate:=public.baran_create_homscard_selected_order(
  '00000000-0000-0000-0000-000000000021','HOMSCARD_TEST_ORDER',2,'USD',
  'PLAYER-TEST-COUPON','00000000-0000-0000-0000-000000000406',4.00,
  decode(repeat('a1',32),'hex')
 );
 if v_duplicate->>'duplicate' is distinct from 'true'
    or (v_duplicate->>'order_id')::uuid is distinct from v_order_id
    or (select count(*) from public.wallet_transactions where order_id=v_order_id and transaction_type='order_payment')<>1
    or (select balance_usd from public.wallets where user_id='00000000-0000-0000-0000-000000000021') is distinct from 82.60 then
  raise exception 'FAIL: coupon checkout replay was not idempotent';
 end if;

 begin
  perform public.baran_create_homscard_selected_order(
   '00000000-0000-0000-0000-000000000021','HOMSCARD_TEST_ORDER',2,'USD',
   'PLAYER-TEST-COUPON','00000000-0000-0000-0000-000000000406',4.00,
   decode(repeat('b2',32),'hex')
  );
  raise exception 'FAIL: coupon checkout accepted a different coupon on replay';
 exception when others then
  if sqlerrm like 'FAIL:%' then raise; end if;
 end;

 v_coupon_syp:=public.baran_create_homscard_selected_order(
  '00000000-0000-0000-0000-000000000021','HOMSCARD_TEST_ORDER',2,'SYP',
  'PLAYER-TEST-COUPON-SYP','00000000-0000-0000-0000-000000000408',4.00,
  decode(repeat('c3',32),'hex')
 );
 if v_coupon_syp->>'success' is distinct from 'true'
    or (v_coupon_syp->>'amount_charged')::numeric is distinct from 1374
    or v_coupon_syp->>'payment_currency' is distinct from 'SYP' then
  raise exception 'FAIL: SYP coupon checkout did not charge whole-SYP net amount: %',v_coupon_syp;
 end if;
 v_order_syp_coupon:=(v_coupon_syp->>'order_id')::uuid;
 if (select total_price_syp from public.orders where id=v_order_syp_coupon) is distinct from 1374
    or (select total_price_usd from public.orders where id=v_order_syp_coupon) is distinct from 8.600939
    or (select amount from public.wallet_transactions where order_id=v_order_syp_coupon and transaction_type='order_payment') is distinct from 1374
    or (select amount from private.baran_payment_intents where order_id=v_order_syp_coupon and provider_key='wallet') is distinct from 1374
    or (select currency from private.baran_payment_intents where order_id=v_order_syp_coupon and provider_key='wallet') is distinct from 'SYP'
    or (select discount_amount_syp from private.baran_club_order_discount_allocations where order_id=v_order_syp_coupon) is distinct from 32
    or (select discount_amount_usd from private.baran_club_order_discount_allocations where order_id=v_order_syp_coupon) is distinct from 0.19906103
    or (select coupon_face_value_usd from private.baran_club_order_discount_allocations where order_id=v_order_syp_coupon) is distinct from 0.25
    or (select status from baran_club_private.coupons where id='30000000-0000-0000-0000-000000009008') is distinct from 'reserved'
    or (select balance_syp from public.wallets where user_id='00000000-0000-0000-0000-000000000021') is distinct from 97220 then
  raise exception 'FAIL: SYP coupon conversion, net snapshot, payment, wallet or reservation diverged';
 end if;

 select balance_usd,balance_syp into v_before_usd,v_before_syp from public.wallets
  where user_id='00000000-0000-0000-0000-000000000021';
 update private.baran_supplier_balance_snapshots set balance=1,checked_at=now()
  where supplier_id='31000000-0000-0000-0000-000000000002';
 begin
  perform public.baran_create_homscard_selected_order(
   '00000000-0000-0000-0000-000000000021','HOMSCARD_TEST_ORDER',2,'USD',
   'PLAYER-COUPON-ROLLBACK','00000000-0000-0000-0000-000000000407',4.00,
   decode(repeat('b2',32),'hex')
  );
  raise exception 'FAIL: coupon checkout accepted insufficient supplier balance';
 exception when others then
  if sqlerrm like 'FAIL:%' then raise; end if;
 end;
 if (select status from baran_club_private.coupons where id='30000000-0000-0000-0000-000000009007') is distinct from 'active'
    or (select reserved_order_id from baran_club_private.coupons where id='30000000-0000-0000-0000-000000009007') is not null
    or exists(select 1 from private.baran_club_order_discount_allocations where coupon_id='30000000-0000-0000-0000-000000009007')
    or exists(select 1 from public.orders where client_request_id='00000000-0000-0000-0000-000000000407')
    or (select balance_usd from public.wallets where user_id='00000000-0000-0000-0000-000000000021') is distinct from v_before_usd
    or (select balance_syp from public.wallets where user_id='00000000-0000-0000-0000-000000000021') is distinct from v_before_syp then
  raise exception 'FAIL: failed coupon checkout left wallet, order, allocation or reservation residue';
 end if;
 update private.baran_supplier_balance_snapshots set balance=100,checked_at=now()
  where supplier_id='31000000-0000-0000-0000-000000000002';
end;
$coupon_test$;

reset role;

drop trigger orders_set_price_snapshot on public.orders;
drop trigger baran_wallet_order_payment_record on public.wallet_transactions;
drop trigger baran_require_paid_order_before_fulfillment on public.order_fulfillment;
drop trigger if exists baran_club_order_provenance_snapshot_immutable on public.orders;
drop function if exists private.baran_club_guard_order_provenance_snapshot();

select 'Captured production HomsCard selected-checkout RPC + immutable provenance + client ACL contract: PASS' as result;
