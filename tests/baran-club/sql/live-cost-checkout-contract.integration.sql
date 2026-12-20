\set ON_ERROR_STOP on
-- Disposable contract reproduction of the deployed live-cost checkout boundary.
-- This is NOT the production RPC body and makes no Supabase or supplier calls.
-- It verifies the captured 7-argument/2-argument contract semantics, payment
-- intent trigger, fulfillment payment guard, and transaction rollback behavior.

create schema if not exists baran_live_cost_test;

create table baran_live_cost_test.wallets (
  user_id uuid primary key,
  balance_usd numeric(20,6) not null check (balance_usd >= 0)
);
create table baran_live_cost_test.products (
  product_code text primary key,
  sale_price_usd numeric(20,6) not null check (sale_price_usd > 0),
  mapped_supplier_cost numeric(20,6) not null check (mapped_supplier_cost > 0),
  supplier_balance numeric(20,6) not null check (supplier_balance >= 0),
  quantity integer not null check (quantity > 0)
);
create table baran_live_cost_test.orders (
  id uuid primary key,
  request_id uuid not null unique,
  user_id uuid not null,
  product_code text not null,
  quantity integer not null,
  total_price_usd numeric(20,6) not null,
  status text not null
);
create table baran_live_cost_test.wallet_transactions (
  id uuid primary key,
  order_id uuid not null,
  user_id uuid not null,
  amount numeric(20,6) not null,
  transaction_type text not null check (transaction_type='order_payment')
);
create table baran_live_cost_test.payment_intents (
  order_id uuid primary key,
  amount numeric(20,6) not null,
  status text not null
);
create table baran_live_cost_test.fulfillment (
  order_id uuid primary key,
  dispatch_state text not null
);
create table baran_live_cost_test.supplier_attempts (
  order_id uuid primary key,
  verified_unit_cost numeric(20,6) not null,
  estimated_total_cost numeric(20,6) not null
);

create or replace function baran_live_cost_test.record_payment_intent()
returns trigger language plpgsql set search_path=''
as $$
begin
  insert into baran_live_cost_test.payment_intents(order_id,amount,status)
  values(new.order_id,new.amount,'paid');
  return new;
end;
$$;
create trigger baran_live_cost_test_wallet_payment
after insert on baran_live_cost_test.wallet_transactions
for each row execute function baran_live_cost_test.record_payment_intent();

create or replace function baran_live_cost_test.require_paid_order()
returns trigger language plpgsql set search_path=''
as $$
begin
  if not exists (
    select 1 from baran_live_cost_test.payment_intents pi
     where pi.order_id=new.order_id and pi.status in ('paid','refunded')
  ) then
    raise exception 'TEST GUARD: fulfillment requires trusted paid intent';
  end if;
  return new;
end;
$$;
create trigger baran_live_cost_test_paid_fulfillment
before insert on baran_live_cost_test.fulfillment
for each row execute function baran_live_cost_test.require_paid_order();

create or replace function baran_live_cost_test.prepare_supplier(
  p_order_id uuid,
  p_verified_supplier_unit_cost numeric
) returns jsonb
language plpgsql security definer set search_path=''
as $$
declare
  v_order baran_live_cost_test.orders%rowtype;
  v_product baran_live_cost_test.products%rowtype;
  v_estimated numeric(20,6);
begin
  if p_verified_supplier_unit_cost is null or p_verified_supplier_unit_cost<=0
     or p_verified_supplier_unit_cost::text in ('NaN','Infinity','-Infinity') then
    raise exception 'TEST PREPARE: invalid verified supplier cost';
  end if;
  select * into v_order from baran_live_cost_test.orders where id=p_order_id for update;
  select * into v_product from baran_live_cost_test.products where product_code=v_order.product_code for update;
  v_estimated:=p_verified_supplier_unit_cost*v_order.quantity;
  if v_product.supplier_balance<v_estimated then
    return jsonb_build_object('queued',false,'reason','insufficient_supplier_balance',
      'estimated_cost',v_estimated);
  end if;
  insert into baran_live_cost_test.supplier_attempts(order_id,verified_unit_cost,estimated_total_cost)
  values(p_order_id,p_verified_supplier_unit_cost,v_estimated);
  update baran_live_cost_test.fulfillment set dispatch_state='queued' where order_id=p_order_id;
  return jsonb_build_object('queued',true,'estimated_cost',v_estimated);
end;
$$;

create or replace function baran_live_cost_test.create_selected_order(
  p_user_id uuid,
  p_product_code text,
  p_quantity integer,
  p_request_id uuid,
  p_verified_supplier_unit_cost numeric
) returns jsonb
language plpgsql security definer set search_path=''
as $$
declare
  v_product baran_live_cost_test.products%rowtype;
  v_order_id uuid:=gen_random_uuid();
  v_expected_sale numeric(20,6);
  v_amount numeric(20,6);
  v_balance numeric(20,6);
  v_prepare jsonb;
begin
  if p_user_id is null or p_request_id is null or p_quantity is null or p_quantity<1
     or p_verified_supplier_unit_cost is null or p_verified_supplier_unit_cost<=0
     or p_verified_supplier_unit_cost::text in ('NaN','Infinity','-Infinity') then
    raise exception 'TEST CHECKOUT: invalid input or verified cost';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text||':'||p_request_id::text,0));
  if exists(select 1 from baran_live_cost_test.orders where request_id=p_request_id) then
    return jsonb_build_object('duplicate',true);
  end if;

  select * into v_product from baran_live_cost_test.products
   where product_code=p_product_code for update;
  if not found or p_quantity<>v_product.quantity then
    raise exception 'TEST CHECKOUT: product or quantity mismatch';
  end if;

  -- Mirrors production contract: sale-floor uses verified live API cost,
  -- never the cached supplier_products mapping cost.
  v_expected_sale:=round(p_verified_supplier_unit_cost*1.10,2);
  if v_product.sale_price_usd+0.00000001<v_expected_sale then
    raise exception 'TEST CHECKOUT: sale price below live cost plus markup';
  end if;
  v_amount:=v_product.sale_price_usd*p_quantity;

  select balance_usd into v_balance from baran_live_cost_test.wallets
   where user_id=p_user_id for update;
  if not found or v_balance<v_amount then
    raise exception 'TEST CHECKOUT: insufficient customer wallet';
  end if;

  insert into baran_live_cost_test.orders
   (id,request_id,user_id,product_code,quantity,total_price_usd,status)
  values(v_order_id,p_request_id,p_user_id,p_product_code,p_quantity,v_amount,'awaiting_supplier');

  update baran_live_cost_test.wallets set balance_usd=balance_usd-v_amount
   where user_id=p_user_id;
  insert into baran_live_cost_test.wallet_transactions
   (id,order_id,user_id,amount,transaction_type)
  values(gen_random_uuid(),v_order_id,p_user_id,v_amount,'order_payment');

  -- The AFTER INSERT wallet trigger creates the trusted paid intent first.
  insert into baran_live_cost_test.fulfillment(order_id,dispatch_state)
  values(v_order_id,'not_queued');

  -- Mirrors production's second live-cost pass into supplier balance sufficiency.
  v_prepare:=baran_live_cost_test.prepare_supplier(v_order_id,p_verified_supplier_unit_cost);
  if coalesce((v_prepare->>'queued')::boolean,false) is not true then
    raise exception 'TEST CHECKOUT: supplier preparation blocked: %',v_prepare->>'reason';
  end if;
  return jsonb_build_object('success',true,'order_id',v_order_id,'amount_charged',v_amount,
    'verified_supplier_unit_cost',p_verified_supplier_unit_cost,
    'estimated_supplier_cost',v_prepare->>'estimated_cost');
end;
$$;

revoke all on schema baran_live_cost_test from public,anon,authenticated;
grant usage on schema baran_live_cost_test to service_role;
grant select,insert,update,delete on all tables in schema baran_live_cost_test to service_role;
revoke all on function baran_live_cost_test.create_selected_order(uuid,text,integer,uuid,numeric) from public,anon,authenticated;
grant execute on function baran_live_cost_test.create_selected_order(uuid,text,integer,uuid,numeric) to service_role;

insert into baran_live_cost_test.wallets(user_id,balance_usd)
values('00000000-0000-0000-0000-000000000071',50);
insert into baran_live_cost_test.products(product_code,sale_price_usd,mapped_supplier_cost,supplier_balance,quantity)
values
 ('LIVE-COST-OK',4.40,3.00,8.00,2),
 ('LIVE-COST-LOW-SUPPLIER',4.40,3.00,7.99,2),
 ('LIVE-COST-LOW-SALE',4.39,3.00,50.00,2);

set role service_role;
do $$
declare
  v jsonb;
  v_before numeric;
  v_after numeric;
  v_order uuid;
begin
  -- A mapped cost of 3.00 would imply 3.30 sale floor, but the verified
  -- HomsCard cost is 4.00 and requires a 4.40 sale floor. Exact floor passes.
  v:=baran_live_cost_test.create_selected_order(
    '00000000-0000-0000-0000-000000000071','LIVE-COST-OK',2,
    '00000000-0000-0000-0000-000000000171',4.00
  );
  if v->>'success'<>'true' or (v->>'amount_charged')::numeric<>8.80
     or (v->>'estimated_supplier_cost')::numeric<>8.00 then
    raise exception 'FAIL: verified live cost was not used for sale and supplier balance checks: %',v;
  end if;
  v_order:=(v->>'order_id')::uuid;
  if (select count(*) from baran_live_cost_test.wallet_transactions where order_id=v_order)<>1
     or (select amount from baran_live_cost_test.payment_intents where order_id=v_order)<>8.80
     or (select verified_unit_cost from baran_live_cost_test.supplier_attempts where order_id=v_order)<>4.00
     or (select dispatch_state from baran_live_cost_test.fulfillment where order_id=v_order)<>'queued' then
    raise exception 'FAIL: payment intent, fulfillment guard, or supplier attempt did not reconcile';
  end if;

  -- Exact duplicate request must not debit or create a second attempt.
  v:=baran_live_cost_test.create_selected_order(
    '00000000-0000-0000-0000-000000000071','LIVE-COST-OK',2,
    '00000000-0000-0000-0000-000000000171',4.00
  );
  if v->>'duplicate'<>'true'
     or (select balance_usd from baran_live_cost_test.wallets where user_id='00000000-0000-0000-0000-000000000071')<>41.20
     or (select count(*) from baran_live_cost_test.supplier_attempts)<>1 then
    raise exception 'FAIL: duplicate replay changed financial state';
  end if;

  select balance_usd into v_before from baran_live_cost_test.wallets
   where user_id='00000000-0000-0000-0000-000000000071';

  -- Stale mapped cost must not allow a sale below the live-cost floor.
  begin
    perform baran_live_cost_test.create_selected_order(
      '00000000-0000-0000-0000-000000000071','LIVE-COST-LOW-SALE',2,
      '00000000-0000-0000-0000-000000000172',4.00
    );
    raise exception 'FAIL: stale mapped cost bypassed live sale floor';
  exception when raise_exception then
    if sqlerrm='FAIL: stale mapped cost bypassed live sale floor' then raise; end if;
  end;
  select balance_usd into v_after from baran_live_cost_test.wallets
   where user_id='00000000-0000-0000-0000-000000000071';
  if v_after<>v_before or exists(select 1 from baran_live_cost_test.orders
    where request_id='00000000-0000-0000-0000-000000000172') then
    raise exception 'FAIL: below-floor checkout left partial financial state';
  end if;

  -- Supplier balance is checked against live cost * quantity, not mapped cost.
  -- Failure occurs after simulated wallet debit/payment/fulfillment writes;
  -- the transaction must roll all of them back.
  begin
    perform baran_live_cost_test.create_selected_order(
      '00000000-0000-0000-0000-000000000071','LIVE-COST-LOW-SUPPLIER',2,
      '00000000-0000-0000-0000-000000000173',4.00
    );
    raise exception 'FAIL: insufficient supplier balance was accepted';
  exception when raise_exception then
    if sqlerrm='FAIL: insufficient supplier balance was accepted' then raise; end if;
  end;
  select balance_usd into v_after from baran_live_cost_test.wallets
   where user_id='00000000-0000-0000-0000-000000000071';
  if v_after<>v_before
     or exists(select 1 from baran_live_cost_test.orders where request_id='00000000-0000-0000-0000-000000000173')
     or exists(select 1 from baran_live_cost_test.wallet_transactions where order_id in
       (select id from baran_live_cost_test.orders where request_id='00000000-0000-0000-0000-000000000173'))
     or exists(select 1 from baran_live_cost_test.payment_intents where order_id in
       (select id from baran_live_cost_test.orders where request_id='00000000-0000-0000-0000-000000000173'))
     or exists(select 1 from baran_live_cost_test.supplier_attempts where order_id in
       (select id from baran_live_cost_test.orders where request_id='00000000-0000-0000-0000-000000000173')) then
    raise exception 'FAIL: supplier-balance rejection did not roll back all writes';
  end if;

  -- Invalid/missing live cost must reject before any write.
  begin
    perform baran_live_cost_test.create_selected_order(
      '00000000-0000-0000-0000-000000000071','LIVE-COST-OK',2,
      '00000000-0000-0000-0000-000000000174',null
    );
    raise exception 'FAIL: null verified cost was accepted';
  exception when raise_exception then
    if sqlerrm='FAIL: null verified cost was accepted' then raise; end if;
  end;
  if (select balance_usd from baran_live_cost_test.wallets
      where user_id='00000000-0000-0000-0000-000000000071')<>v_before then
    raise exception 'FAIL: invalid live cost changed wallet balance';
  end if;
end;
$$;
reset role;

select 'BARAN live-cost checkout contract reproduction: PASS' as result;
