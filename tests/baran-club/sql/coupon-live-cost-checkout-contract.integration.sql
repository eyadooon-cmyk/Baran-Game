\set ON_ERROR_STOP on
-- Disposable integrated contract for the ACTIVE seven-argument HomsCard checkout
-- plus a proposed coupon-aware eight-argument overload.
-- It is a contract model, NOT a copy of the deployed RPC and makes no live calls.

create schema if not exists baran_club_live_cost_test;

create table baran_club_live_cost_test.wallets (
  user_id uuid primary key,
  balance_usd numeric(20,6) not null check (balance_usd >= 0)
);
create table baran_club_live_cost_test.products (
  product_code text primary key,
  sale_price_usd numeric(20,6) not null check (sale_price_usd > 0),
  quantity integer not null check (quantity > 0),
  supplier_balance numeric(20,6) not null check (supplier_balance >= 0)
);
create table baran_club_live_cost_test.orders (
  id uuid primary key,
  request_id uuid not null unique,
  user_id uuid not null,
  product_code text not null,
  quantity integer not null,
  player_id text not null,
  payment_currency text not null check (payment_currency='USD'),
  unit_price_usd numeric(20,6) not null default 0,
  total_price_usd numeric(20,6) not null default 0,
  status text not null
);
create table baran_club_live_cost_test.wallet_transactions (
  id uuid primary key,
  order_id uuid not null,
  user_id uuid not null,
  amount numeric(20,6) not null,
  currency text not null,
  transaction_type text not null check (transaction_type='order_payment')
);
create table baran_club_live_cost_test.payment_intents (
  order_id uuid primary key,
  provider_key text not null,
  amount numeric(20,6) not null,
  currency text not null,
  status text not null,
  idempotency_key text not null unique,
  provider_transaction_id text not null unique
);
create table baran_club_live_cost_test.fulfillment (
  order_id uuid primary key,
  dispatch_state text not null
);
create table baran_club_live_cost_test.coupons (
  id uuid primary key,
  user_id uuid not null,
  code_hash bytea not null unique,
  discount_amount_usd numeric(20,6) not null check (discount_amount_usd > 0),
  status text not null check (status in ('active','reserved','redeemed')),
  expires_at timestamptz not null,
  reserved_order_id uuid
);
create table baran_club_live_cost_test.coupon_allocations (
  order_id uuid primary key references baran_club_live_cost_test.orders(id),
  coupon_id uuid not null references baran_club_live_cost_test.coupons(id),
  currency text not null check (currency='USD'),
  gross_amount_usd numeric(20,6) not null check (gross_amount_usd>0),
  discount_amount_usd numeric(20,6) not null check (discount_amount_usd>=0),
  net_amount_usd numeric(20,6) not null check (net_amount_usd>0),
  fx_snapshot numeric(20,8) not null check (fx_snapshot>0),
  verified_supplier_unit_cost numeric(20,8) not null check (verified_supplier_unit_cost>0),
  supplier_cost_currency text not null check (supplier_cost_currency='USD'),
  created_at timestamptz not null default now(),
  check (gross_amount_usd-discount_amount_usd=net_amount_usd)
);
create or replace function baran_club_live_cost_test.reject_coupon_allocation_mutation()
returns trigger language plpgsql set search_path=''
as $$
begin
  raise exception 'TEST ALLOCATION: coupon checkout snapshot is append-only';
end;
$$;
create trigger coupon_allocations_append_only
before update or delete on baran_club_live_cost_test.coupon_allocations
for each row execute function baran_club_live_cost_test.reject_coupon_allocation_mutation();

create table baran_club_live_cost_test.coupon_events (
  id bigint generated always as identity primary key,
  coupon_id uuid not null,
  order_id uuid not null,
  event_type text not null,
  event_key text not null unique,
  amount_usd numeric(20,6) not null
);
create table baran_club_live_cost_test.supplier_attempts (
  order_id uuid primary key,
  verified_unit_cost numeric(20,6) not null,
  estimated_total_cost numeric(20,6) not null,
  state text not null
);
create table baran_club_live_cost_test.requests (
  request_id uuid primary key,
  payload_digest text not null,
  order_id uuid not null unique
);

create or replace function baran_club_live_cost_test.set_order_price_snapshot()
returns trigger language plpgsql set search_path=''
as $$
declare v_unit numeric(20,6);
begin
  select sale_price_usd into v_unit from baran_club_live_cost_test.products
   where product_code=new.product_code;
  if v_unit is null or v_unit<=0 then raise exception 'TEST SNAPSHOT: product price unavailable'; end if;
  new.unit_price_usd:=v_unit;
  new.total_price_usd:=v_unit*new.quantity;
  return new;
end;
$$;
create trigger orders_set_price_snapshot
before insert on baran_club_live_cost_test.orders
for each row execute function baran_club_live_cost_test.set_order_price_snapshot();

create or replace function baran_club_live_cost_test.record_payment_intent()
returns trigger language plpgsql set search_path=''
as $$
begin
  insert into baran_club_live_cost_test.payment_intents(
    order_id,provider_key,amount,currency,status,idempotency_key,provider_transaction_id
  ) values (
    new.order_id,'wallet',abs(new.amount),new.currency,'paid',
    'wallet-order:'||new.order_id::text,new.id::text
  );
  return new;
end;
$$;
create trigger wallet_payment_to_intent
after insert on baran_club_live_cost_test.wallet_transactions
for each row execute function baran_club_live_cost_test.record_payment_intent();

create or replace function baran_club_live_cost_test.require_paid_order()
returns trigger language plpgsql set search_path=''
as $$
begin
  if not exists (
    select 1 from baran_club_live_cost_test.payment_intents pi
     where pi.order_id=new.order_id and pi.provider_key='wallet'
       and pi.status in ('paid','refunded')
  ) then
    raise exception 'TEST GUARD: fulfillment requires trusted paid intent';
  end if;
  return new;
end;
$$;
create trigger fulfillment_requires_paid_intent
before insert or update on baran_club_live_cost_test.fulfillment
for each row execute function baran_club_live_cost_test.require_paid_order();

-- Mirrors the live-cost supplier-preparation call shape and critical checks.
create or replace function baran_club_live_cost_test.prepare_supplier(
  p_order_id uuid,
  p_verified_supplier_unit_cost numeric
) returns jsonb
language plpgsql security definer set search_path=''
as $$
declare
  v_order baran_club_live_cost_test.orders%rowtype;
  v_product baran_club_live_cost_test.products%rowtype;
  v_total numeric(20,6);
begin
  if p_verified_supplier_unit_cost is null or p_verified_supplier_unit_cost<=0
     or p_verified_supplier_unit_cost::text in ('NaN','Infinity','-Infinity') then
    raise exception 'TEST PREPARE: invalid verified supplier cost';
  end if;
  select * into v_order from baran_club_live_cost_test.orders
   where id=p_order_id for update;
  select * into v_product from baran_club_live_cost_test.products
   where product_code=v_order.product_code for update;
  v_total:=p_verified_supplier_unit_cost*v_order.quantity;
  if v_product.supplier_balance<v_total then
    return jsonb_build_object('queued',false,'reason','insufficient_supplier_balance');
  end if;
  insert into baran_club_live_cost_test.supplier_attempts(
    order_id,verified_unit_cost,estimated_total_cost,state
  ) values(p_order_id,p_verified_supplier_unit_cost,v_total,'prepared');
  update baran_club_live_cost_test.fulfillment
     set dispatch_state='queued' where order_id=p_order_id;
  return jsonb_build_object('queued',true,'estimated_cost',v_total);
end;
$$;

-- Proposed coupon-aware server contract. The first seven parameters retain the
-- active gateway's current names/order/types; the eighth is a server-resolved
-- coupon code hash, never a client-supplied coupon id or discount amount.
create or replace function baran_club_live_cost_test.create_selected_order_v2(
  p_user_id uuid,
  p_product_code text,
  p_quantity integer,
  p_payment_currency text,
  p_player_id text,
  p_request_id uuid,
  p_verified_supplier_unit_cost numeric,
  p_coupon_code_hash bytea
) returns jsonb
language plpgsql security definer set search_path=''
as $$
declare
  v_product baran_club_live_cost_test.products%rowtype;
  v_coupon baran_club_live_cost_test.coupons%rowtype;
  v_order_id uuid:=gen_random_uuid();
  v_gross numeric(20,6);
  v_gross_profit numeric(20,6);
  v_margin_cap numeric(20,6);
  v_discount numeric(20,6):=0;
  v_net numeric(20,6);
  v_wallet numeric(20,6);
  v_digest text;
  v_existing baran_club_live_cost_test.requests%rowtype;
  v_prepare jsonb;
  v_coupon_event_key text;
begin
  if p_user_id is null or p_request_id is null
     or p_product_code is null or p_product_code !~ '^[A-Z0-9_-]{3,100}$'
     or p_quantity is null or p_quantity<1
     or p_payment_currency is distinct from 'USD'
     or coalesce(length(btrim(p_player_id)),0)<2
     or p_verified_supplier_unit_cost is null
     or p_verified_supplier_unit_cost<=0
     or p_verified_supplier_unit_cost::text in ('NaN','Infinity','-Infinity') then
    raise exception 'TEST CHECKOUT: invalid input or live supplier cost';
  end if;

  v_digest:=md5(concat_ws('|',p_user_id,p_product_code,p_quantity,
    p_payment_currency,p_player_id,p_verified_supplier_unit_cost,
    coalesce(encode(p_coupon_code_hash,'hex'),'NO_COUPON')));
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text||':'||p_request_id::text,0));
  select * into v_existing from baran_club_live_cost_test.requests
   where request_id=p_request_id;
  if found then
    if v_existing.payload_digest is distinct from v_digest then
      raise exception 'TEST CHECKOUT: idempotency payload conflict';
    end if;
    return jsonb_build_object('duplicate',true,'order_id',v_existing.order_id);
  end if;

  select * into v_product from baran_club_live_cost_test.products
   where product_code=p_product_code for update;
  if not found or p_quantity<>v_product.quantity then
    raise exception 'TEST CHECKOUT: product or quantity mismatch';
  end if;

  -- Same authoritative live cost drives sale-floor and supplier-balance checks.
  if v_product.sale_price_usd+0.00000001
       < round(p_verified_supplier_unit_cost*1.10,2) then
    raise exception 'TEST CHECKOUT: sale price below live cost plus markup';
  end if;
  v_gross:=v_product.sale_price_usd*p_quantity;
  v_gross_profit:=v_gross-(p_verified_supplier_unit_cost*p_quantity);
  if v_gross_profit<=0 then
    raise exception 'TEST CHECKOUT: non-positive verified gross profit';
  end if;

  if p_coupon_code_hash is not null then
    select * into v_coupon from baran_club_live_cost_test.coupons
     where code_hash=p_coupon_code_hash and user_id=p_user_id
       and status='active' and expires_at>now()
     for update;
    if not found then
      raise exception 'TEST CHECKOUT: coupon unavailable';
    end if;
    -- USD minor-unit floor: never round the 25% cap upward.
    v_margin_cap:=floor(v_gross_profit*25)/100;
    v_discount:=least(v_coupon.discount_amount_usd,v_margin_cap);
    if v_discount<=0 or v_gross-v_discount<=p_verified_supplier_unit_cost*p_quantity then
      raise exception 'TEST CHECKOUT: coupon would eliminate verified profit';
    end if;
  end if;
  v_net:=v_gross-v_discount;

  select balance_usd into v_wallet from baran_club_live_cost_test.wallets
   where user_id=p_user_id for update;
  if not found or v_wallet<v_net then
    raise exception 'TEST CHECKOUT: insufficient wallet';
  end if;

  insert into baran_club_live_cost_test.orders(
    id,request_id,user_id,product_code,quantity,player_id,payment_currency,status
  ) values (
    v_order_id,p_request_id,p_user_id,p_product_code,p_quantity,p_player_id,p_payment_currency,
    'awaiting_supplier'
  );
  -- The BEFORE INSERT price-snapshot trigger sets the ordinary gross total.
  if (select total_price_usd from baran_club_live_cost_test.orders where id=v_order_id)
       is distinct from v_gross then
    raise exception 'TEST CHECKOUT: order price snapshot differs from verified gross';
  end if;
  if p_coupon_code_hash is not null then
    -- The order total becomes the net amount used by existing refund and finance paths.
    -- Gross/discount/FX/cost evidence is retained in a private append-only allocation row.
    update baran_club_live_cost_test.orders set total_price_usd=v_net where id=v_order_id;
    insert into baran_club_live_cost_test.coupon_allocations(
      order_id,coupon_id,currency,gross_amount_usd,discount_amount_usd,net_amount_usd,
      fx_snapshot,verified_supplier_unit_cost,supplier_cost_currency
    ) values (
      v_order_id,v_coupon.id,'USD',v_gross,v_discount,v_net,1.0,
      p_verified_supplier_unit_cost,'USD'
    );
  end if;

  update baran_club_live_cost_test.wallets
     set balance_usd=balance_usd-v_net where user_id=p_user_id;
  insert into baran_club_live_cost_test.wallet_transactions(
    id,order_id,user_id,amount,currency,transaction_type
  ) values(gen_random_uuid(),v_order_id,p_user_id,v_net,'USD','order_payment');

  -- Payment intent trigger must run before the paid-fulfillment guard.
  insert into baran_club_live_cost_test.fulfillment(order_id,dispatch_state)
  values(v_order_id,'not_queued');

  if p_coupon_code_hash is not null then
    update baran_club_live_cost_test.coupons
       set status='reserved',reserved_order_id=v_order_id
     where id=v_coupon.id and status='active';
    if not found then raise exception 'TEST CHECKOUT: coupon reservation race'; end if;
    v_coupon_event_key:='coupon-reserve:'||p_request_id::text;
    insert into baran_club_live_cost_test.coupon_events(
      coupon_id,order_id,event_type,event_key,amount_usd
    ) values(v_coupon.id,v_order_id,'reserved',v_coupon_event_key,v_discount);
  end if;

  insert into baran_club_live_cost_test.requests(request_id,payload_digest,order_id)
  values(p_request_id,v_digest,v_order_id);

  v_prepare:=baran_club_live_cost_test.prepare_supplier(
    v_order_id,p_verified_supplier_unit_cost
  );
  if coalesce((v_prepare->>'queued')::boolean,false) is not true then
    raise exception 'TEST CHECKOUT: supplier preparation blocked: %',v_prepare->>'reason';
  end if;

  return jsonb_build_object('success',true,'duplicate',false,'order_id',v_order_id,
    'gross_usd',v_gross,'discount_usd',v_discount,'net_paid_usd',v_net,
    'coupon_status',case when p_coupon_code_hash is null then 'not_used' else 'reserved' end,
    'verified_supplier_unit_cost',p_verified_supplier_unit_cost);
end;
$$;

-- Preserve the existing seven-argument no-coupon call shape unchanged.
create or replace function baran_club_live_cost_test.create_selected_order(
  p_user_id uuid,p_product_code text,p_quantity integer,p_payment_currency text,
  p_player_id text,p_request_id uuid,p_verified_supplier_unit_cost numeric
) returns jsonb language sql security definer set search_path=''
as $$
  select baran_club_live_cost_test.create_selected_order_v2(
    p_user_id,p_product_code,p_quantity,p_payment_currency,p_player_id,
    p_request_id,p_verified_supplier_unit_cost,null
  );
$$;

revoke all on schema baran_club_live_cost_test from public,anon,authenticated;
grant usage on schema baran_club_live_cost_test to service_role;
grant select,insert,update,delete on all tables in schema baran_club_live_cost_test to service_role;
revoke all on function baran_club_live_cost_test.create_selected_order(
  uuid,text,integer,text,text,uuid,numeric
) from public,anon,authenticated;
revoke all on function baran_club_live_cost_test.create_selected_order_v2(
  uuid,text,integer,text,text,uuid,numeric,bytea
) from public,anon,authenticated;
grant execute on function baran_club_live_cost_test.create_selected_order(
  uuid,text,integer,text,text,uuid,numeric
) to service_role;
grant execute on function baran_club_live_cost_test.create_selected_order_v2(
  uuid,text,integer,text,text,uuid,numeric,bytea
) to service_role;

insert into baran_club_live_cost_test.wallets(user_id,balance_usd)
values
 ('00000000-0000-0000-0000-000000000021',50.00),
 ('00000000-0000-0000-0000-000000000081',50.00),
 ('00000000-0000-0000-0000-000000000082',50.00),
 ('00000000-0000-0000-0000-000000000083',50.00);
insert into baran_club_live_cost_test.products(product_code,sale_price_usd,quantity,supplier_balance)
values
 ('CLUB-LIVE-OK',4.40,2,8.00),
 ('CLUB-LIVE-LOW-BALANCE',4.40,2,7.99),
 ('CLUB-LIVE-LOW-SALE',4.39,2,50.00);
insert into baran_club_live_cost_test.coupons(
  id,user_id,code_hash,discount_amount_usd,status,expires_at
) values
 ('00000000-0000-0000-0000-000000000184',
  '00000000-0000-0000-0000-000000000021',decode('aabbcc','hex'),
  1.00,'active',now()+interval '30 days'),
 ('00000000-0000-0000-0000-000000000181',
  '00000000-0000-0000-0000-000000000081',decode('a1b2c3','hex'),
  1.00,'active',now()+interval '30 days'),
 ('00000000-0000-0000-0000-000000000182',
  '00000000-0000-0000-0000-000000000082',decode('d4e5f6','hex'),
  1.00,'active',now()+interval '30 days'),
 ('00000000-0000-0000-0000-000000000183',
  '00000000-0000-0000-0000-000000000083',decode('f1a2b3','hex'),
  1.00,'active',now()+interval '30 days');

set role service_role;
do $$
declare
  v jsonb;
  v_order uuid;
  v_before numeric;
  v_after numeric;
begin
  -- Existing seven-argument no-coupon path remains available and charges gross.
  v:=baran_club_live_cost_test.create_selected_order(
    '00000000-0000-0000-0000-000000000081','CLUB-LIVE-OK',2,'USD','PLAYER-01',
    '00000000-0000-0000-0000-000000000281',4.00
  );
  if v->>'success'<>'true' or (v->>'net_paid_usd')::numeric<>8.80
     or v->>'coupon_status'<>'not_used' then
    raise exception 'FAIL: no-coupon legacy contract changed: %',v;
  end if;
  v_order:=(v->>'order_id')::uuid;
  if (select total_price_usd from baran_club_live_cost_test.orders where id=v_order)<>8.80
     or exists(select 1 from baran_club_live_cost_test.coupon_allocations where order_id=v_order)
     or (select amount from baran_club_live_cost_test.payment_intents where order_id=v_order)<>8.80
     or (select amount from baran_club_live_cost_test.wallet_transactions where order_id=v_order)<>8.80
     or (select verified_unit_cost from baran_club_live_cost_test.supplier_attempts where order_id=v_order)<>4.00 then
    raise exception 'FAIL: no-coupon payment and live supplier cost did not reconcile';
  end if;

  -- Coupon-aware path: $1 face value is capped at 25% of $0.80 verified profit = $0.20.
  v:=baran_club_live_cost_test.create_selected_order_v2(
    '00000000-0000-0000-0000-000000000081','CLUB-LIVE-OK',2,'USD','PLAYER-02',
    '00000000-0000-0000-0000-000000000282',4.00,decode('a1b2c3','hex')
  );
  if v->>'success'<>'true' or (v->>'gross_usd')::numeric<>8.80
     or (v->>'discount_usd')::numeric<>0.20 or (v->>'net_paid_usd')::numeric<>8.60
     or v->>'coupon_status'<>'reserved' then
    raise exception 'FAIL: coupon-aware live-cost checkout did not respect profit cap: %',v;
  end if;
  v_order:=(v->>'order_id')::uuid;
  if (select total_price_usd from baran_club_live_cost_test.orders where id=v_order)<>8.60
     or (select gross_amount_usd from baran_club_live_cost_test.coupon_allocations where order_id=v_order)<>8.80
     or (select discount_amount_usd from baran_club_live_cost_test.coupon_allocations where order_id=v_order)<>0.20
     or (select net_amount_usd from baran_club_live_cost_test.coupon_allocations where order_id=v_order)<>8.60
     or (select verified_supplier_unit_cost from baran_club_live_cost_test.coupon_allocations where order_id=v_order)<>4.00
     or (select amount from baran_club_live_cost_test.wallet_transactions where order_id=v_order)<>8.60
     or (select amount from baran_club_live_cost_test.payment_intents where order_id=v_order)<>8.60
     or (select balance_usd from baran_club_live_cost_test.wallets
          where user_id='00000000-0000-0000-0000-000000000081')<>32.60
     or (select status from baran_club_live_cost_test.coupons
          where id='00000000-0000-0000-0000-000000000181')<>'reserved'
     or (select count(*) from baran_club_live_cost_test.coupon_events
          where order_id=v_order and event_type='reserved')<>1
     or (select verified_unit_cost from baran_club_live_cost_test.supplier_attempts
          where order_id=v_order)<>4.00 then
    raise exception 'FAIL: order, wallet, payment intent, coupon, and supplier evidence diverged';
  end if;

  -- Same request replay is idempotent; altered live cost/payload is rejected.
  v:=baran_club_live_cost_test.create_selected_order_v2(
    '00000000-0000-0000-0000-000000000081','CLUB-LIVE-OK',2,'USD','PLAYER-02',
    '00000000-0000-0000-0000-000000000282',4.00,decode('a1b2c3','hex')
  );
  if v->>'duplicate'<>'true' then raise exception 'FAIL: duplicate request not idempotent'; end if;
  begin
    perform baran_club_live_cost_test.create_selected_order_v2(
      '00000000-0000-0000-0000-000000000081','CLUB-LIVE-OK',2,'USD','PLAYER-02',
      '00000000-0000-0000-0000-000000000282',4.01,decode('a1b2c3','hex')
    );
    raise exception 'FAIL: changed payload reused checkout identity';
  exception when raise_exception then
    if sqlerrm='FAIL: changed payload reused checkout identity' then raise; end if;
  end;

  -- Insufficient supplier balance occurs after debit/reservation; all writes roll back.
  select balance_usd into v_before from baran_club_live_cost_test.wallets
   where user_id='00000000-0000-0000-0000-000000000082';
  begin
    perform baran_club_live_cost_test.create_selected_order_v2(
      '00000000-0000-0000-0000-000000000082','CLUB-LIVE-LOW-BALANCE',2,'USD','PLAYER-03',
      '00000000-0000-0000-0000-000000000283',4.00,decode('d4e5f6','hex')
    );
    raise exception 'FAIL: insufficient supplier balance accepted';
  exception when raise_exception then
    if sqlerrm='FAIL: insufficient supplier balance accepted' then raise; end if;
  end;
  select balance_usd into v_after from baran_club_live_cost_test.wallets
   where user_id='00000000-0000-0000-0000-000000000082';
  if v_after<>v_before
     or exists(select 1 from baran_club_live_cost_test.orders where request_id='00000000-0000-0000-0000-000000000283')
     or exists(select 1 from baran_club_live_cost_test.wallet_transactions where order_id in
       (select id from baran_club_live_cost_test.orders where request_id='00000000-0000-0000-0000-000000000283'))
     or exists(select 1 from baran_club_live_cost_test.payment_intents where order_id in
       (select id from baran_club_live_cost_test.orders where request_id='00000000-0000-0000-0000-000000000283'))
     or (select status from baran_club_live_cost_test.coupons
          where id='00000000-0000-0000-0000-000000000182')<>'active'
     or exists(select 1 from baran_club_live_cost_test.coupon_events
       where event_key='coupon-reserve:00000000-0000-0000-0000-000000000283')
     or exists(select 1 from baran_club_live_cost_test.coupons
       where reserved_order_id in (select id from baran_club_live_cost_test.orders
        where request_id='00000000-0000-0000-0000-000000000283')) then
    raise exception 'FAIL: supplier failure left wallet/order/payment/coupon residue';
  end if;

  -- A live-cost sale-floor failure must occur before writes.
  begin
    perform baran_club_live_cost_test.create_selected_order_v2(
      '00000000-0000-0000-0000-000000000082','CLUB-LIVE-LOW-SALE',2,'USD','PLAYER-04',
      '00000000-0000-0000-0000-000000000284',4.00,null
    );
    raise exception 'FAIL: stale sale price accepted';
  exception when raise_exception then
    if sqlerrm='FAIL: stale sale price accepted' then raise; end if;
  end;
  if (select balance_usd from baran_club_live_cost_test.wallets
      where user_id='00000000-0000-0000-0000-000000000082')<>v_before then
    raise exception 'FAIL: sale-floor rejection changed wallet';
  end if;
end;
$$;
reset role;

select 'BARAN CLUB live-cost coupon checkout contract: PASS' as result;
