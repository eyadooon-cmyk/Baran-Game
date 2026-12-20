\set ON_ERROR_STOP on
-- Disposable PostgreSQL integration tests for BARAN CLUB coupon lifecycle RPCs.
-- Isolated reference RPCs only; this does not integrate with production checkout.

insert into auth.users(id) values
 ('00000000-0000-0000-0000-000000000001')
on conflict do nothing;

insert into public.orders(id,user_id,product_code,status,total_price_usd) values
 ('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','GAME-USD','awaiting_supplier',2.000000),
 ('20000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','GAME-USD','awaiting_supplier',3.000000),
 ('20000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001','GAME-USD','awaiting_supplier',3.000000),
 ('20000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001','GAME-USD','awaiting_supplier',1.000000),
 ('20000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000001','GAME-USD','cancelled',3.000000);

insert into public.order_fulfillment
 (order_id,supplier_status,dispatch_state,refund_status,refund_transaction_id,supplier_total_cost,supplier_cost_currency,supplier_cost_exchange_rate)
values
 ('20000000-0000-0000-0000-000000000001','completed','succeeded','not_required',null,1.500000,'USD',null),
 ('20000000-0000-0000-0000-000000000002','failed','refunded','completed','50000000-0000-0000-0000-000000000002',1.500000,'USD',null),
 ('20000000-0000-0000-0000-000000000003','not_sent','not_queued','not_required',null,1.500000,'USD',null),
 ('20000000-0000-0000-0000-000000000004','completed','succeeded','not_required',null,0.500000,'USD',null);

insert into public.wallet_transactions(id,user_id,order_id,amount,currency,transaction_type) values
 ('50000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002',3.00,'USD','order_payment'),
 ('50000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002',3.00,'USD','order_refund');


insert into baran_club_private.coupons
 (id,user_id,code_hash,points_spent,discount_amount_usd,status,expires_at)
values
 ('30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',decode('01','hex'),1000,0.16,'active',now()+interval '30 days'),
 ('30000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001',decode('02','hex'),1000,0.16,'active',now()+interval '30 days'),
 ('30000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001',decode('03','hex'),1000,0.16,'active',now()+interval '30 days'),
 ('30000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001',decode('04','hex'),1000,0.18,'active',now()+interval '30 days'),
 ('30000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000001',decode('05','hex'),1000,0.16,'active',now()+interval '30 days');

do $$
begin
  if not has_function_privilege('service_role','baran_club_private.reserve_coupon(uuid,uuid,uuid,uuid,timestamptz,text)','EXECUTE')
     or not has_function_privilege('service_role','baran_club_private.redeem_coupon(uuid,uuid,uuid,uuid,numeric,numeric,text,text)','EXECUTE')
     or not has_function_privilege('service_role','baran_club_private.release_coupon(uuid,uuid,uuid,uuid,text,text,text)','EXECUTE') then
    raise exception 'FAIL: service_role is missing coupon RPC execution';
  end if;
  if has_function_privilege('authenticated','baran_club_private.reserve_coupon(uuid,uuid,uuid,uuid,timestamptz,text)','EXECUTE')
     or has_function_privilege('anon','baran_club_private.redeem_coupon(uuid,uuid,uuid,uuid,numeric,numeric,text,text)','EXECUTE') then
    raise exception 'FAIL: client role can execute coupon lifecycle RPCs';
  end if;
end;
$$;

set role service_role;
do $$
declare v jsonb;
begin
  v:=baran_club_private.reserve_coupon(
    '30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',
    now()+interval '1 second','reserve:coupon-1');
  if v->>'status'<>'reserved' then raise exception 'FAIL: reserve result %',v; end if;
  v:=baran_club_private.reserve_coupon(
    '30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',
    now()+interval '1 minute','reserve:coupon-1-replay');
  if v->>'status'<>'already_reserved' then raise exception 'FAIL: same-order reservation replay %',v; end if;
  begin
    perform baran_club_private.reserve_coupon(
      '30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',
      '20000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000002',
      now()+interval '1 minute','reserve:coupon-1-other-order');
    raise exception 'FAIL: coupon reserved for a second order';
  exception when raise_exception then
    if sqlerrm='FAIL: coupon reserved for a second order' then raise; end if;
  end;
  perform baran_club_private.reserve_coupon(
    '30000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000002',
    now()+interval '5 minutes','reserve:coupon-2');
  perform baran_club_private.reserve_coupon(
    '30000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000003','40000000-0000-0000-0000-000000000003',
    now()+interval '5 minutes','reserve:coupon-3');
  perform baran_club_private.reserve_coupon(
    '30000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000004','40000000-0000-0000-0000-000000000004',
    now()+interval '5 minutes','reserve:coupon-4');
  begin
    perform baran_club_private.reserve_coupon(
      '30000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000001',
      '20000000-0000-0000-0000-000000000005','40000000-0000-0000-0000-000000000005',
      now()+interval '5 minutes','reserve:cancelled-order');
    raise exception 'FAIL: coupon reservation on cancelled order was accepted';
  exception when raise_exception then
    if sqlerrm='FAIL: coupon reservation on cancelled order was accepted' then raise; end if;
  end;
end;
$$;
reset role;

select pg_sleep(1.1);
update public.orders set status='completed'
 where id in ('20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000004');
-- Production's failed-supplier refund routine sets orders.status='rejected'.
update public.orders set status='rejected'
 where id='20000000-0000-0000-0000-000000000002';
update public.orders set status='cancelled'
 where id='20000000-0000-0000-0000-000000000003';
update baran_club_private.coupons set expires_at=now()-interval '1 second'
 where id='30000000-0000-0000-0000-000000000003';

set role service_role;
do $$
declare v jsonb;
begin
  v:=baran_club_private.expire_coupon('30000000-0000-0000-0000-000000000001','expire:coupon-1');
  if v->>'status'<>'reservation_pending_settlement' then
    raise exception 'FAIL: reservation timer released coupon: %',v;
  end if;

  begin
    perform baran_club_private.redeem_coupon(
      '30000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001',
      '20000000-0000-0000-0000-000000000004','40000000-0000-0000-0000-000000000004',
      0.18,1.18,'supplier-success-4','redeem:bad-margin');
    raise exception 'FAIL: 25-percent gross-profit cap violation was accepted';
  exception when raise_exception then
    if sqlerrm='FAIL: 25-percent gross-profit cap violation was accepted' then raise; end if;
  end;
  v:=baran_club_private.redeem_coupon(
    '30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',
    0.16,2.16,'supplier-success-1','redeem:coupon-1');
  if v->>'status'<>'redeemed' then raise exception 'FAIL: verified redemption %',v; end if;
  v:=baran_club_private.redeem_coupon(
    '30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',
    0.16,2.16,'supplier-success-1','redeem:coupon-1-replay');
  if v->>'status'<>'already_redeemed' then raise exception 'FAIL: duplicate redemption %',v; end if;
  begin
    perform baran_club_private.redeem_coupon(
      '30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',
      '20000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',
      0.16,2.16,'different-supplier-proof','redeem:conflicting-replay');
    raise exception 'FAIL: conflicting settlement replay was accepted';
  exception when raise_exception then
    if sqlerrm='FAIL: conflicting settlement replay was accepted' then raise; end if;
  end;

  begin
    perform baran_club_private.release_coupon(
      '30000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001',
      '20000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000002',
      'failed',null,'release:coupon-2-no-proof');
    raise exception 'FAIL: release without proof was accepted';
  exception when raise_exception then
    if sqlerrm='FAIL: release without proof was accepted' then raise; end if;
  end;
  v:=baran_club_private.release_coupon(
    '30000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000002',
    'failed','50000000-0000-0000-0000-000000000002','release:coupon-2');
  if v->>'status'<>'active' then raise exception 'FAIL: verified failure did not release coupon %',v; end if;
  v:=baran_club_private.release_coupon(
    '30000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000002',
    'failed','50000000-0000-0000-0000-000000000002','release:coupon-2-replay');
  if v->>'status'<>'already_released' then raise exception 'FAIL: verified release replay %',v; end if;

  v:=baran_club_private.expire_coupon('30000000-0000-0000-0000-000000000003','expire:coupon-3-held');
  if v->>'status'<>'reservation_pending_settlement' then
    raise exception 'FAIL: reserved coupon expired while outcome unresolved %',v;
  end if;
  begin
    perform baran_club_private.release_coupon(
      '30000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001',
      '20000000-0000-0000-0000-000000000003','40000000-0000-0000-0000-000000000003',
      'failed','50000000-0000-0000-0000-000000000003','release:coupon-3');
    raise exception 'FAIL: unsupported cancellation release was accepted';
  exception when raise_exception then
    if sqlerrm='FAIL: unsupported cancellation release was accepted' then raise; end if;
  end;
end;
$$;
reset role;

do $$
declare v_count integer;
begin
  select count(*) into v_count from baran_club_private.coupon_events
   where coupon_id='30000000-0000-0000-0000-000000000001' and event_type='redeemed';
  if v_count<>1 then raise exception 'FAIL: expected one redeemed event, got %',v_count; end if;
  begin
    update baran_club_private.coupon_events set reason_code='tampered'
     where event_key='redeem:coupon-1';
    raise exception 'FAIL: coupon event update was accepted';
  exception when raise_exception then
    if sqlerrm='FAIL: coupon event update was accepted' then raise; end if;
  end;
  if (select status from baran_club_private.coupons where id='30000000-0000-0000-0000-000000000001')<>'redeemed'
     or (select status from baran_club_private.coupons where id='30000000-0000-0000-0000-000000000002')<>'active'
     or (select status from baran_club_private.coupons where id='30000000-0000-0000-0000-000000000003')<>'reserved' then
    raise exception 'FAIL: final coupon projections are inconsistent';
  end if;
end;
$$;


-- Two independent open orders contend for one synthetic coupon in the concurrency shell test.
insert into public.orders(id,user_id,product_code,status,total_price_usd) values
 ('20000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000001','GAME-USD','awaiting_supplier',2.000000),
 ('20000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000001','GAME-USD','awaiting_supplier',2.000000);
insert into baran_club_private.coupons
 (id,user_id,code_hash,points_spent,discount_amount_usd,status,expires_at)
values
 ('30000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000001',decode('06','hex'),1000,0.16,'active',now()+interval '30 days');

select 'BARAN CLUB PostgreSQL coupon lifecycle integration: PASS' as result;
