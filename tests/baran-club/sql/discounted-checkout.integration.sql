\set ON_ERROR_STOP on
-- Disposable PostgreSQL end-to-end contract for coupon-discounted wallet checkout.
-- Test-only tables/functions; never apply to Supabase or production.

create schema if not exists baran_club_test;

create table baran_club_test.checkout_requests (
  request_id uuid primary key,
  order_id uuid not null unique references public.orders(id),
  coupon_id uuid not null references baran_club_private.coupons(id),
  reservation_token uuid not null,
  list_price_usd numeric(20,6) not null,
  discount_usd numeric(20,6) not null,
  net_paid_usd numeric(20,6) not null
);

create table baran_club_test.supplier_attempts (
  order_id uuid primary key references public.orders(id),
  attempt_id uuid not null unique,
  state text not null check (state in ('queued','unknown','succeeded','failed'))
);

grant usage on schema baran_club_test to service_role;
grant all on all tables in schema baran_club_test to service_role;
grant usage on schema baran_club_private to service_role;
grant select,update on baran_club_private.coupons to service_role;
grant select,insert on baran_club_private.coupon_events to service_role;
grant select,insert,update on public.orders,public.order_fulfillment,public.wallet_transactions,public.wallets to service_role;

create or replace function baran_club_test.create_discounted_order(
  p_request_id uuid,
  p_user_id uuid,
  p_coupon_id uuid,
  p_reservation_token uuid,
  p_list_price_usd numeric,
  p_discount_usd numeric,
  p_supplier_cost_usd numeric,
  p_fail_after_debit boolean default false
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_wallet public.wallets%rowtype;
  v_existing baran_club_test.checkout_requests%rowtype;
  v_order_id uuid := gen_random_uuid();
  v_attempt_id uuid := gen_random_uuid();
  v_net numeric(20,6);
  v_coupon_discount numeric(12,2);
  v_result jsonb;
begin
  if p_request_id is null or p_user_id is null or p_coupon_id is null
     or p_reservation_token is null or p_list_price_usd is null
     or p_discount_usd is null or p_supplier_cost_usd is null
     or p_list_price_usd <= 0 or p_discount_usd <= 0
     or p_supplier_cost_usd <= 0 then
    raise exception 'TEST CHECKOUT: invalid input';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text,0));
  select * into v_existing from baran_club_test.checkout_requests
   where request_id=p_request_id;
  if found then
    if exists (
      select 1
        from public.orders o
        join public.order_fulfillment f on f.order_id=o.id
       where o.id=v_existing.order_id
         and (o.user_id is distinct from p_user_id
           or v_existing.coupon_id is distinct from p_coupon_id
           or v_existing.reservation_token is distinct from p_reservation_token
           or v_existing.list_price_usd is distinct from p_list_price_usd
           or v_existing.discount_usd is distinct from p_discount_usd
           or f.supplier_total_cost is distinct from p_supplier_cost_usd)
    ) then
      raise exception 'TEST CHECKOUT: idempotency key reused with conflicting checkout payload';
    end if;
    return jsonb_build_object('status','duplicate','order_id',v_existing.order_id,
      'net_paid_usd',v_existing.net_paid_usd);
  end if;

  select * into v_wallet from public.wallets
   where user_id=p_user_id for update;
  if not found then raise exception 'TEST CHECKOUT: wallet not found'; end if;

  select c.discount_amount_usd into v_coupon_discount
   from baran_club_private.coupons c
   where c.id=p_coupon_id and c.user_id=p_user_id and c.status='active'
     and (c.expires_at is null or c.expires_at>now())
   for update;
  if not found then raise exception 'TEST CHECKOUT: coupon unavailable'; end if;
  if round(p_discount_usd,2)<>v_coupon_discount then
    raise exception 'TEST CHECKOUT: discount does not match coupon value';
  end if;

  v_net:=round(p_list_price_usd-p_discount_usd,6);
  if v_net<=p_supplier_cost_usd then
    raise exception 'TEST CHECKOUT: discount would eliminate realized profit';
  end if;
  if p_discount_usd>least(
    v_coupon_discount,
    round((p_list_price_usd-p_supplier_cost_usd)*0.25,2)
  ) then
    raise exception 'TEST CHECKOUT: discount exceeds 25%% verified gross profit cap';
  end if;
  if v_wallet.balance_usd<v_net then
    raise exception 'TEST CHECKOUT: insufficient wallet balance';
  end if;

  insert into public.orders(id,user_id,product_code,status,total_price_usd)
  values(v_order_id,p_user_id,'TEST-CLUB-GAME','awaiting_supplier',v_net);

  update public.wallets set balance_usd=balance_usd-v_net
   where user_id=p_user_id;

  insert into public.wallet_transactions(id,user_id,order_id,amount,currency,transaction_type)
  values(gen_random_uuid(),p_user_id,v_order_id,v_net,'USD','order_payment');

  insert into public.order_fulfillment(
    order_id,supplier_status,dispatch_state,refund_status,refund_transaction_id,
    supplier_total_cost,supplier_cost_currency,supplier_cost_exchange_rate
  ) values(v_order_id,'pending','queued','not_required',null,p_supplier_cost_usd,'USD',null);

  insert into baran_club_test.supplier_attempts(order_id,attempt_id,state)
  values(v_order_id,v_attempt_id,'queued');

  insert into baran_club_test.checkout_requests(
    request_id,order_id,coupon_id,reservation_token,list_price_usd,discount_usd,net_paid_usd
  ) values(p_request_id,v_order_id,p_coupon_id,p_reservation_token,
    p_list_price_usd,p_discount_usd,v_net);

  v_result:=baran_club_private.reserve_coupon(
    p_coupon_id,p_user_id,v_order_id,p_reservation_token,
    now()+interval '10 minutes','test-reserve:'||p_request_id::text
  );

  -- Inject after reservation so rollback also proves the coupon projection and event ledger revert.
  if p_fail_after_debit then
    raise exception 'TEST CHECKOUT: injected failure after coupon reservation';
  end if;

  return jsonb_build_object('status','created','order_id',v_order_id,
    'attempt_id',v_attempt_id,'net_paid_usd',v_net,'coupon_status',v_result->>'status');
end;
$$;

revoke all on function baran_club_test.create_discounted_order(uuid,uuid,uuid,uuid,numeric,numeric,numeric,boolean) from public,anon,authenticated;
grant execute on function baran_club_test.create_discounted_order(uuid,uuid,uuid,uuid,numeric,numeric,numeric,boolean) to service_role;

insert into auth.users(id) values ('00000000-0000-0000-0000-000000000011')
on conflict do nothing;

insert into public.wallets(user_id,balance_usd)
values ('00000000-0000-0000-0000-000000000011',10.000000)
on conflict (user_id) do update set balance_usd=excluded.balance_usd;

insert into baran_club_private.coupons
 (id,user_id,code_hash,points_spent,discount_amount_usd,status,expires_at)
values
 ('30000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000011',decode('11','hex'),1000,1.00,'active',now()+interval '30 days'),
 ('30000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000011',decode('12','hex'),1000,1.00,'active',now()+interval '30 days'),
 ('30000000-0000-0000-0000-000000000013','00000000-0000-0000-0000-000000000011',decode('13','hex'),1000,1.00,'active',now()+interval '30 days')
on conflict (id) do nothing;

set role service_role;
do $$
declare
  v jsonb;
  v_order uuid;
  v_refund uuid;
  v_before numeric;
  v_after numeric;
begin
  select balance_usd into v_before from public.wallets
   where user_id='00000000-0000-0000-0000-000000000011';

  -- Injected failure after debit must roll back order, payment, reservation, and wallet.
  begin
    perform baran_club_test.create_discounted_order(
      '60000000-0000-0000-0000-000000000011',
      '00000000-0000-0000-0000-000000000011',
      '30000000-0000-0000-0000-000000000011',
      '40000000-0000-0000-0000-000000000011',
      5.00,1.00,1.00,true
    );
    raise exception 'FAIL: injected checkout failure was ignored';
  exception when raise_exception then
    if sqlerrm='FAIL: injected checkout failure was ignored' then raise; end if;
  end;

  select balance_usd into v_after from public.wallets
   where user_id='00000000-0000-0000-0000-000000000011';
  if v_after<>v_before
     or exists(select 1 from baran_club_test.checkout_requests where request_id='60000000-0000-0000-0000-000000000011')
     or (select status from baran_club_private.coupons where id='30000000-0000-0000-0000-000000000011')<>'active'
     or exists(select 1 from public.wallet_transactions where order_id in
       (select id from public.orders where product_code='TEST-CLUB-GAME')) then
    raise exception 'FAIL: checkout rollback left partial financial state';
  end if;

  -- Insufficient balance must reject without creating any financial rows.
  update public.wallets set balance_usd=3.50
   where user_id='00000000-0000-0000-0000-000000000011';
  begin
    perform baran_club_test.create_discounted_order(
      '60000000-0000-0000-0000-000000000012',
      '00000000-0000-0000-0000-000000000011',
      '30000000-0000-0000-0000-000000000011',
      '40000000-0000-0000-0000-000000000012',
      5.00,1.00,1.00,false
    );
    raise exception 'FAIL: insufficient wallet balance was accepted';
  exception when raise_exception then
    if sqlerrm='FAIL: insufficient wallet balance was accepted' then raise; end if;
  end;
  if exists(select 1 from baran_club_test.checkout_requests where request_id='60000000-0000-0000-0000-000000000012')
     or (select status from baran_club_private.coupons where id='30000000-0000-0000-0000-000000000011')<>'active' then
    raise exception 'FAIL: insufficient-balance checkout left partial state';
  end if;

  -- Restore funds; discounted checkout charges exactly net amount, not list amount.
  update public.wallets set balance_usd=10.00
   where user_id='00000000-0000-0000-0000-000000000011';
  -- A positive remaining profit is not enough: reject discounts above 25% of gross profit.
  begin
    perform baran_club_test.create_discounted_order(
      '60000000-0000-0000-0000-000000000015',
      '00000000-0000-0000-0000-000000000011',
      '30000000-0000-0000-0000-000000000013',
      '40000000-0000-0000-0000-000000000015',
      5.00,1.00,3.00,false
    );
    raise exception 'FAIL: checkout accepted coupon above 25%% gross-profit cap';
  exception when raise_exception then
    if sqlerrm='FAIL: checkout accepted coupon above 25% gross-profit cap' then raise; end if;
    if sqlerrm<>'TEST CHECKOUT: discount exceeds 25% verified gross profit cap' then raise; end if;
  end;
  if (select balance_usd from public.wallets
      where user_id='00000000-0000-0000-0000-000000000011')<>10.00
     or (select status from baran_club_private.coupons
      where id='30000000-0000-0000-0000-000000000013')<>'active'
     or exists(select 1 from baran_club_test.checkout_requests
      where request_id='60000000-0000-0000-0000-000000000015') then
    raise exception 'FAIL: margin-cap rejection left financial or coupon state';
  end if;

  v:=baran_club_test.create_discounted_order(
    '60000000-0000-0000-0000-000000000013',
    '00000000-0000-0000-0000-000000000011',
    '30000000-0000-0000-0000-000000000011',
    '40000000-0000-0000-0000-000000000013',
    5.00,1.00,1.00,false
  );
  if v->>'status'<>'created' or (v->>'net_paid_usd')::numeric<>4.00
     or v->>'coupon_status'<>'reserved' then
    raise exception 'FAIL: discounted checkout did not reserve and charge net amount: %',v;
  end if;
  v_order:=(v->>'order_id')::uuid;

  if (select total_price_usd from public.orders where id=v_order)<>4.00
     or (select amount from public.wallet_transactions where order_id=v_order and transaction_type='order_payment')<>4.00
     or (select balance_usd from public.wallets where user_id='00000000-0000-0000-0000-000000000011')<>6.00 then
    raise exception 'FAIL: order snapshot, wallet debit, and payment do not equal net paid amount';
  end if;

  -- Same request replay returns original order and does not debit again.
  v:=baran_club_test.create_discounted_order(
    '60000000-0000-0000-0000-000000000013',
    '00000000-0000-0000-0000-000000000011',
    '30000000-0000-0000-0000-000000000011',
    '40000000-0000-0000-0000-000000000013',
    5.00,1.00,1.00,false
  );
  if v->>'status'<>'duplicate' or (select balance_usd from public.wallets
    where user_id='00000000-0000-0000-0000-000000000011')<>6.00 then
    raise exception 'FAIL: duplicate request caused a second debit: %',v;
  end if;
  begin
    perform baran_club_test.create_discounted_order(
      '60000000-0000-0000-0000-000000000013',
      '00000000-0000-0000-0000-000000000011',
      '30000000-0000-0000-0000-000000000011',
      '40000000-0000-0000-0000-000000000013',
      6.00,1.00,3.00,false
    );
    raise exception 'FAIL: conflicting idempotency payload was accepted';
  exception when raise_exception then
    if sqlerrm='FAIL: conflicting idempotency payload was accepted' then raise; end if;
  end;
  if (select balance_usd from public.wallets
      where user_id='00000000-0000-0000-0000-000000000011')<>6.00 then
    raise exception 'FAIL: conflicting replay changed wallet balance';
  end if;

  -- Unknown supplier result keeps coupon reserved and does not refund.
  update baran_club_test.supplier_attempts set state='unknown' where order_id=v_order;
  update public.orders set status='awaiting_supplier' where id=v_order;
  update public.order_fulfillment set supplier_status='unknown',dispatch_state='awaiting_result'
   where order_id=v_order;
  v:=baran_club_private.expire_coupon('30000000-0000-0000-0000-000000000011','test-expire-unknown');
  if v->>'status'<>'reservation_pending_settlement'
     or (select balance_usd from public.wallets where user_id='00000000-0000-0000-0000-000000000011')<>6.00 then
    raise exception 'FAIL: unknown supplier outcome released coupon or refunded wallet';
  end if;

  -- Verified supplier success consumes exactly the reserved coupon.
  update baran_club_test.supplier_attempts set state='succeeded' where order_id=v_order;
  update public.orders set status='completed' where id=v_order;
  update public.order_fulfillment set supplier_status='completed',dispatch_state='succeeded',
    refund_status='not_required' where order_id=v_order;
  v:=baran_club_private.redeem_coupon(
    '30000000-0000-0000-0000-000000000011',
    '00000000-0000-0000-0000-000000000011',v_order,
    '40000000-0000-0000-0000-000000000013',1.00,5.00,
    'test-supplier-success:'||v_order::text,'test-redeem:'||v_order::text
  );
  if v->>'status'<>'redeemed'
     or (select status from baran_club_private.coupons where id='30000000-0000-0000-0000-000000000011')<>'redeemed' then
    raise exception 'FAIL: successful settlement did not redeem coupon';
  end if;

  -- Verified supplier failure refunds the exact net amount and releases the coupon.
  v:=baran_club_test.create_discounted_order(
    '60000000-0000-0000-0000-000000000014',
    '00000000-0000-0000-0000-000000000011',
    '30000000-0000-0000-0000-000000000012',
    '40000000-0000-0000-0000-000000000014',
    5.00,1.00,1.00,false
  );
  v_order:=(v->>'order_id')::uuid;
  select amount into v_after from public.wallet_transactions
   where order_id=v_order and transaction_type='order_payment';
  update public.wallets set balance_usd=balance_usd+v_after
   where user_id='00000000-0000-0000-0000-000000000011';
  insert into public.wallet_transactions(id,user_id,order_id,amount,currency,transaction_type)
  values('50000000-0000-0000-0000-000000000014','00000000-0000-0000-0000-000000000011',
    v_order,v_after,'USD','order_refund');
  -- Match production refund semantics: the order becomes rejected after full refund.
  update public.orders set status='rejected' where id=v_order;
  update public.order_fulfillment set supplier_status='failed',dispatch_state='refunded',
    refund_status='completed',refund_transaction_id='50000000-0000-0000-0000-000000000014'
   where order_id=v_order;
  v:=baran_club_private.release_coupon(
    '30000000-0000-0000-0000-000000000012',
    '00000000-0000-0000-0000-000000000011',v_order,
    '40000000-0000-0000-0000-000000000014','failed',
    '50000000-0000-0000-0000-000000000014','test-release:'||v_order::text
  );
  if v->>'status'<>'active'
     or (select status from baran_club_private.coupons where id='30000000-0000-0000-0000-000000000012')<>'active' then
    raise exception 'FAIL: verified failure/refund did not release coupon';
  end if;

  if (select count(*) from public.wallet_transactions
      where order_id=v_order and transaction_type='order_payment')<>1
     or (select count(*) from public.wallet_transactions
      where order_id=v_order and transaction_type='order_refund')<>1
     or (select sum(amount) from public.wallet_transactions
      where order_id=v_order and transaction_type in ('order_payment','order_refund')
        and currency='USD')<>2*v_after then
    raise exception 'FAIL: failed-order payment/refund totals do not reconcile';
  end if;

  if (select count(*) from baran_club_private.coupon_events
      where coupon_id in ('30000000-0000-0000-0000-000000000011','30000000-0000-0000-0000-000000000012')
        and event_type='reserved')<>2 then
    raise exception 'FAIL: expected one reservation event per checkout';
  end if;
end;
$$;
reset role;

select 'BARAN CLUB discounted checkout + wallet + supplier settlement integration: PASS' as result;
