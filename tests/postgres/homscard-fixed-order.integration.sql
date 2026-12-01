-- Ephemeral PostgreSQL integration fixture for the real fixed-order RPC.
BEGIN;
-- Runs only in the GitHub Actions postgres service; never points at Supabase production.
create extension if not exists pgcrypto;
create role anon;
create role authenticated;
create role service_role;

create schema private;
create table private.baran_purchase_controls (
  scope text not null check (scope in ('store','supplier','game','product')),
  scope_key text not null,
  enabled boolean not null default false,
  note text not null default '',
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key(scope,scope_key),
  constraint baran_purchase_controls_scope_key_valid check (
    (scope='store' and scope_key='checkout') or
    (scope='supplier' and scope_key='homscard') or
    (scope='game' and scope_key in ('freefire','pubg','jawaker')) or
    (scope='product' and scope_key in ('95','96','92','93','94'))
  )
);
insert into private.baran_purchase_controls(scope,scope_key,enabled,note) values
 ('store','checkout',true,'test gate'),
 ('supplier','homscard',true,'test gate'),
 ('game','freefire',true,'test gate');
create or replace function public.baran_purchase_control_allows(p_game text,p_supplier text,p_product_sku text)
returns boolean language sql stable security definer set search_path=''
as $test$
 select coalesce((select bool_and(c.enabled) from private.baran_purchase_controls c
  where (c.scope='store' and c.scope_key='checkout')
     or (c.scope='supplier' and c.scope_key=lower(coalesce(p_supplier,'')))
     or (c.scope='game' and c.scope_key=lower(coalesce(p_game,'')))
     or (c.scope='product' and c.scope_key=coalesce(p_product_sku,''))),false)
 and (select count(*)=4 from private.baran_purchase_controls c
  where (c.scope='store' and c.scope_key='checkout')
     or (c.scope='supplier' and c.scope_key=lower(coalesce(p_supplier,'')))
     or (c.scope='game' and c.scope_key=lower(coalesce(p_game,'')))
     or (c.scope='product' and c.scope_key=coalesce(p_product_sku,'')));
$test$;

create table public.suppliers (
  id uuid primary key, name text not null, is_active boolean not null default true
);
create table public.products (
  id uuid primary key default gen_random_uuid(), product_code text unique not null, name text not null,
  is_active boolean not null default true, catalog_visible boolean not null default false, catalog_group text,
  price_usd numeric not null, price_syp numeric not null default 0,
  markup_percent numeric, category text, description text, updated_at timestamptz default now()
);
create table public.supplier_products (
  id uuid primary key default gen_random_uuid(), supplier_id uuid not null,
  product_id uuid not null, supplier_sku text not null, is_preferred boolean not null,
  currency text not null, unit_cost numeric not null,
  input_schema jsonb, notes text, updated_at timestamptz default now(),
  unique(supplier_id,product_id)
);
create table public.baran_homscard_audit_items (
  product_id text not null, product_name text, product_data jsonb not null, page_data jsonb not null,
  updated_at timestamptz not null default now(), page_status text not null
);
create table public.store_settings (
  id text primary key, product_markup_percent numeric not null,
  market_exchange_rate numeric not null, fx_buffer_percent numeric not null,
  exchange_rate numeric not null
);
create table private.baran_supplier_api_configs (
  supplier_id uuid primary key, integration_enabled boolean not null,
  execution_enabled boolean not null, connection_status text not null,
  create_order_path text, order_status_path text, auth_secret_name text
);
create table public.wallets (
  user_id uuid primary key, balance_usd numeric not null default 0,
  balance_syp numeric not null default 0
);
create table public.orders (
  id uuid primary key default gen_random_uuid(), user_id uuid not null,
  product_code text not null, player_id text, quantity integer not null,
  payment_currency text not null, client_request_id uuid not null,
  status text not null default 'pending', exchange_rate numeric,
  unit_price_usd numeric, unit_price_syp numeric,
  total_price_usd numeric, total_price_syp numeric,
  unique(user_id, client_request_id)
);
create table public.wallet_transactions (
  id uuid primary key default gen_random_uuid(), user_id uuid not null,
  amount numeric not null, currency text not null, transaction_type text not null,
  description text, order_id uuid
);
create table public.order_fulfillment (
  order_id uuid primary key, supplier_status text, dispatch_state text,
  supplier_order_uuid uuid, updated_at timestamptz default now()
);
create table private.baran_supplier_order_attempts (
  id uuid primary key default gen_random_uuid(), order_id uuid not null,
  attempt_number integer not null, supplier_order_uuid uuid default gen_random_uuid()
);
create table public.test_supplier_control (
  supplier_id uuid not null, queued boolean not null default true,
  create_attempt boolean not null default true,
  create_supplier_uuid boolean not null default true
);

create or replace function public.baran_supplier_prepare_order(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_supplier uuid; v_queued boolean; v_attempt uuid;
begin
  select supplier_id, queued into v_supplier, v_queued
  from public.test_supplier_control limit 1;
  if v_queued and (select create_attempt from public.test_supplier_control limit 1) then
    insert into private.baran_supplier_order_attempts(order_id,attempt_number,supplier_order_uuid)
    values(p_order_id,1,case when (select create_supplier_uuid from public.test_supplier_control limit 1)
      then gen_random_uuid() else null end)
    returning id into v_attempt;
  end if;
  return jsonb_build_object(
    'supplier_id',v_supplier,'queued',coalesce(v_queued,false),
    'attempt_id',v_attempt,'message','fixture response'
  );
end;
$$;

\ir ../../supabase/migrations/20261201070000_prepare_pubg_jawaker_fixed_checkout.sql

create or replace function public.test_order_price_snapshot()
returns trigger language plpgsql set search_path = ''
as $$
declare v_price numeric; v_rate numeric;
begin
  select price_usd into v_price from public.products where product_code=new.product_code;
  select market_exchange_rate * (1 + fx_buffer_percent / 100) / 100
    into v_rate from public.store_settings where id='main';
  new.exchange_rate := v_rate;
  new.unit_price_usd := v_price;
  new.unit_price_syp := round(v_price*v_rate);
  new.total_price_usd := round(v_price*new.quantity,4);
  new.total_price_syp := round(v_price*v_rate*new.quantity,2);
  return new;
end;
$$;
create trigger test_order_price before insert on public.orders
for each row execute function public.test_order_price_snapshot();

insert into public.suppliers(id,name,is_active)
values ('10000000-0000-0000-0000-000000000001','HomsCard',true);
insert into public.products(id,product_code,name,catalog_group,price_usd,price_syp,markup_percent)
values ('20000000-0000-0000-0000-000000000001','PUBG_MOBILE_60_UC','PUBG 60','homscard_fixed',0.97,98.94,3.0);
insert into public.supplier_products(supplier_id,product_id,supplier_sku,is_preferred,currency,unit_cost)
values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','78',true,'USD',0.94);
insert into public.baran_homscard_audit_items(product_id,product_data,page_data,page_status)
values ('78',
  '{"product_type":"package","available":true,"params":["Player ID"],"price":0.94}',
  '{"text":"Enter Player ID"}','success');
insert into public.store_settings(id,product_markup_percent,market_exchange_rate,fx_buffer_percent,exchange_rate)
values ('main',4,10000,2,100);
insert into private.baran_supplier_api_configs
(supplier_id,integration_enabled,execution_enabled,connection_status,create_order_path,order_status_path,auth_secret_name)
values ('10000000-0000-0000-0000-000000000001',false,false,'disabled','/order.php','/check.php','test_secret');
insert into public.wallets(user_id,balance_usd,balance_syp)
values ('30000000-0000-0000-0000-000000000001',100,100000);
insert into public.test_supplier_control(supplier_id,queued)
values ('10000000-0000-0000-0000-000000000001',true);

insert into public.products(product_code,name,category,description,catalog_group,price_usd,price_syp,markup_percent,is_active,catalog_visible)
values ('JAWAKER_TOKENS','Jawaker Tokens','game','Variable Jawaker token test',null,0,0,6.0,true,false);
insert into public.supplier_products(supplier_id,product_id,supplier_sku,is_preferred,currency,unit_cost,input_schema)
select '10000000-0000-0000-0000-000000000001',id,'865',true,'USD',0.00010593,
  '[{"name":"Player ID","required":true}]'::jsonb
from public.products where product_code='JAWAKER_TOKENS';

insert into public.baran_homscard_audit_items(product_id,product_name,product_data,page_data,page_status)
values ('865','Jawaker Tokens',
  '{"category":"جواكر","product_type":"quantity","available":true,"price":0.00010593,"qty_values":{"min":10000,"max":10000000},"params":["Player ID"]}',
  '{"text":"Enter Player ID"}','success');

-- The new game and SKU controls are inserted disabled by default.
do $test$
begin
  if (select enabled from private.baran_purchase_controls where scope='game' and scope_key='pubg') is distinct from false
     or (select enabled from private.baran_purchase_controls where scope='product' and scope_key='78') is distinct from false then
    raise exception 'PUBG controls must default to disabled';
  end if;
end;
$test$;
-- Enable only the one fixture SKU to exercise the transactional happy path.
update private.baran_purchase_controls set enabled=true
 where (scope='game' and scope_key='pubg') or (scope='product' and scope_key='78');

-- Execute the actual migration RPC against fixture tables, catching failures
-- in subtransactions and asserting that all writes rolled back.
do $$
declare
  v_user uuid := '30000000-0000-0000-0000-000000000001';
  v_supplier uuid := '10000000-0000-0000-0000-000000000001';
  v_request uuid := '40000000-0000-0000-0000-000000000001';
  v_result jsonb;
  v_balance numeric;
  v_count integer;
begin
  if has_function_privilege('anon','public.baran_create_homscard_fixed_order(uuid,text,text,text,uuid)','execute')
     or has_function_privilege('authenticated','public.baran_create_homscard_fixed_order(uuid,text,text,text,uuid)','execute')
     or not has_function_privilege('service_role','public.baran_create_homscard_fixed_order(uuid,text,text,text,uuid)','execute') then
    raise exception 'RPC grants are not server-role-only';
  end if;

  -- Disabled supplier: no order and no wallet mutation.
  begin
    perform public.baran_create_homscard_fixed_order(v_user,'PUBG_MOBILE_60_UC','123456789','USD',v_request);
    raise exception 'expected disabled supplier rejection';
  exception when others then
    if sqlerrm = 'expected disabled supplier rejection' then raise; end if;
  end;
  select balance_usd into v_balance from public.wallets where user_id=v_user;
  select count(*) into v_count from public.orders;
  if v_balance <> 100 or v_count <> 0 then raise exception 'disabled gate left side effects'; end if;

  update private.baran_supplier_api_configs set integration_enabled=true,
    execution_enabled=true,connection_status='ready' where supplier_id=v_supplier;

  -- Insufficient funds: inserted order must roll back with no ledger/queue rows.
  update public.wallets set balance_usd=0.50 where user_id=v_user;
  begin
    perform public.baran_create_homscard_fixed_order(v_user,'PUBG_MOBILE_60_UC','123456789','USD',v_request);
    raise exception 'expected insufficient balance rejection';
  exception when others then
    if sqlerrm = 'expected insufficient balance rejection' then raise; end if;
  end;
  select count(*) into v_count from public.orders;
  if v_count <> 0 then raise exception 'insufficient-balance order was not rolled back'; end if;
  select count(*) into v_count from public.wallet_transactions;
  if v_count <> 0 then raise exception 'insufficient-balance ledger was not rolled back'; end if;
  select balance_usd into v_balance from public.wallets where user_id=v_user;
  if v_balance <> 0.50 then raise exception 'insufficient-balance wallet changed'; end if;

  -- Supplier mismatch: force the helper to report another supplier.
  update public.wallets set balance_usd=100 where user_id=v_user;
  update public.test_supplier_control set supplier_id='99999999-0000-0000-0000-000000000001';
  begin
    perform public.baran_create_homscard_fixed_order(v_user,'PUBG_MOBILE_60_UC','123456789','USD',v_request);
    raise exception 'expected supplier mismatch rejection';
  exception when others then
    if sqlerrm = 'expected supplier mismatch rejection' then raise; end if;
  end;
  select count(*) into v_count from public.orders;
  if v_count <> 0 then raise exception 'supplier mismatch order was not rolled back'; end if;
  select count(*) into v_count from public.wallet_transactions;
  if v_count <> 0 then raise exception 'supplier mismatch ledger was not rolled back'; end if;
  select balance_usd into v_balance from public.wallets where user_id=v_user;
  if v_balance <> 100 then raise exception 'supplier mismatch wallet changed'; end if;

  -- A non-numeric HomsCard SKU must fail before any order or wallet write.
  update public.supplier_products set supplier_sku='SKU-60' where product_id='20000000-0000-0000-0000-000000000001';
  begin
    perform public.baran_create_homscard_fixed_order(v_user,'PUBG_MOBILE_60_UC','123456789','USD',v_request);
    raise exception 'expected invalid supplier SKU rejection';
  exception when others then
    if sqlerrm = 'expected invalid supplier SKU rejection' then raise; end if;
  end;
  select count(*) into v_count from public.orders;
  select balance_usd into v_balance from public.wallets where user_id=v_user;
  if v_count <> 0 or v_balance <> 100 then raise exception 'invalid SKU left financial side effects'; end if;
  update public.supplier_products set supplier_sku='78' where product_id='20000000-0000-0000-0000-000000000001';

  -- A queued response without an attempt id must roll back all writes.
  update public.test_supplier_control set create_attempt=false;
  begin
    perform public.baran_create_homscard_fixed_order(v_user,'PUBG_MOBILE_60_UC','123456789','USD',v_request);
    raise exception 'expected missing supplier attempt rejection';
  exception when others then
    if sqlerrm = 'expected missing supplier attempt rejection' then raise; end if;
  end;
  select count(*) into v_count from public.orders;
  select balance_usd into v_balance from public.wallets where user_id=v_user;
  if v_count <> 0 or v_balance <> 100 then raise exception 'missing attempt left financial side effects'; end if;

  -- An attempt without a supplier UUID must also roll back all writes.
  update public.test_supplier_control set create_attempt=true,create_supplier_uuid=false;
  begin
    perform public.baran_create_homscard_fixed_order(v_user,'PUBG_MOBILE_60_UC','123456789','USD',v_request);
    raise exception 'expected missing supplier UUID rejection';
  exception when others then
    if sqlerrm = 'expected missing supplier UUID rejection' then raise; end if;
  end;
  select count(*) into v_count from public.orders;
  select balance_usd into v_balance from public.wallets where user_id=v_user;
  if v_count <> 0 or v_balance <> 100 then raise exception 'missing supplier UUID left financial side effects'; end if;

  -- Successful transaction and duplicate retry: exactly one debit and ledger row.
  update public.test_supplier_control set supplier_id=v_supplier,queued=true,
    create_attempt=true,create_supplier_uuid=true;
  v_result := public.baran_create_homscard_fixed_order(v_user,'PUBG_MOBILE_60_UC','123456789','USD',v_request);
  if coalesce((v_result->>'success')::boolean,false) is not true
     or coalesce((v_result->>'duplicate')::boolean,true) is not false then
    raise exception 'first order did not return a new success';
  end if;
  v_result := public.baran_create_homscard_fixed_order(v_user,'PUBG_MOBILE_60_UC','123456789','USD',v_request);
  if coalesce((v_result->>'duplicate')::boolean,false) is not true then
    raise exception 'retry was not recognized as duplicate';
  end if;
  if v_result->>'supplier_sku' <> '78'
     or nullif(v_result->>'supplier_order_uuid','') is null then
    raise exception 'duplicate retry did not return the validated supplier identifiers';
  end if;
  select balance_usd into v_balance from public.wallets where user_id=v_user;
  if v_balance <> 99.03 then raise exception 'expected exactly one USD 0.97 debit, got %',v_balance; end if;
  select count(*) into v_count from public.orders;
  if v_count <> 1 then raise exception 'expected one order, got %',v_count; end if;
  select count(*) into v_count from public.wallet_transactions;
  if v_count <> 1 then raise exception 'expected one wallet ledger row, got %',v_count; end if;
  select count(*) into v_count from public.order_fulfillment;
  if v_count <> 1 then raise exception 'expected one fulfillment row, got %',v_count; end if;

  -- Jawaker variable checkout must remain blocked until both independent controls are enabled.
  begin
    perform public.baran_create_homscard_variable_order(v_user,'865',10000,'USD','123456789','40000000-0000-0000-0000-000000000002');
    raise exception 'expected Jawaker variable controls to reject checkout';
  exception when others then
    if sqlerrm = 'expected Jawaker variable controls to reject checkout' then raise; end if;
  end;
  select count(*) into v_count from public.orders;
  select balance_usd into v_balance from public.wallets where user_id=v_user;
  if v_count <> 1 or v_balance <> 99.03 then
    raise exception 'disabled Jawaker variable controls left side effects';
  end if;

  update private.baran_purchase_controls set enabled=true
   where (scope='game' and scope_key='jawaker') or (scope='product' and scope_key='865');

  -- A successful variable order uses the Jawaker per-product control and the same commercial FX scale.
  v_result := public.baran_create_homscard_variable_order(v_user,'865',10000,'USD','123456789',
    '40000000-0000-0000-0000-000000000002');
  if coalesce((v_result->>'success')::boolean,false) is not true
     or coalesce((v_result->>'duplicate')::boolean,true) is not false
     or v_result->>'supplier_sku' <> '865' then
    raise exception 'Jawaker variable order did not return a valid new success';
  end if;
  v_result := public.baran_create_homscard_variable_order(v_user,'865',10000,'USD','123456789',
    '40000000-0000-0000-0000-000000000002');
  if coalesce((v_result->>'duplicate')::boolean,false) is not true then
    raise exception 'Jawaker variable retry was not recognized as duplicate';
  end if;
  select balance_usd into v_balance from public.wallets where user_id=v_user;
  if v_balance <> 97.9071 then
    raise exception 'expected one variable debit of USD 1.1229 using the product markup, got wallet balance %',v_balance;
  end if;
  select count(*) into v_count from public.orders;
  if v_count <> 2 then raise exception 'expected two total orders after fixed and variable checkout'; end if;
  if (select product_code from public.orders where client_request_id='40000000-0000-0000-0000-000000000002') <> 'JAWAKER_TOKENS' then
    raise exception 'variable order did not reuse the existing Jawaker product mapping';
  end if;
  select count(*) into v_count from public.wallet_transactions;
  if v_count <> 2 then raise exception 'expected exactly two ledger rows after fixed and variable checkout'; end if;
  if (select price_usd from public.products where product_code='JAWAKER_TOKENS') <> 0
     or (select price_syp from public.products where product_code='JAWAKER_TOKENS') <> 0
     or (select catalog_visible from public.products where product_code='JAWAKER_TOKENS') is distinct from false
     or (select catalog_group from public.products where product_code='JAWAKER_TOKENS') is not null
     or (select markup_percent from public.products where product_code='JAWAKER_TOKENS') <> 6.0 then
    raise exception 'Jawaker variable checkout modified catalog pricing or visibility';
  end if;
  if (select unit_price_usd from public.orders where client_request_id='40000000-0000-0000-0000-000000000002') <> 0.0001
     or (select total_price_usd from public.orders where client_request_id='40000000-0000-0000-0000-000000000002') <> 1.1229
     or (select unit_price_syp from public.orders where client_request_id='40000000-0000-0000-0000-000000000002') <> 0.01
     or (select total_price_syp from public.orders where client_request_id='40000000-0000-0000-0000-000000000002') <> 114.54 then
    raise exception 'Jawaker variable order did not persist its calculated price snapshot';
  end if;
  if (select unit_cost from public.supplier_products where supplier_sku='865') <> 0.00010593
     or (select input_schema from public.supplier_products where supplier_sku='865') <> '[{"name":"Player ID","required":true}]'::jsonb then
    raise exception 'Jawaker variable checkout modified the supplier mapping';
  end if;
end;
$$;

rollback;
