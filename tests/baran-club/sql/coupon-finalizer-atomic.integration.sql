\set ON_ERROR_STOP on
-- Disposable PostgreSQL only.
-- Extends the captured production finalizer contract with coupon transitions
-- inside the same transaction. This is a test harness override, NOT production code.

create or replace function public.baran_supplier_finalize_order(
 p_order_id uuid,p_result text,p_supplier_reference text default null,
 p_supplier_unit_cost numeric default null,p_cost_currency text default null,
 p_reason text default null
) returns jsonb
language plpgsql security definer set search_path=''
as $function$
declare
 v_order public.orders%rowtype;
 v_f public.order_fulfillment%rowtype;
 v_coupon baran_club_private.coupons%rowtype;
 v_allocation private.baran_club_order_discount_allocations%rowtype;
 v_total_cost numeric;
 v_refund jsonb;
 v_coupon_result jsonb;
 v_award_result jsonb;
 v_attempt_id uuid;
 v_attempt_uuid uuid;
 v_attempt_status text;
begin
 if p_order_id is null or p_result not in ('succeeded','failed','unknown') then
  raise exception 'invalid result' using errcode='22023';
 end if;
 select * into v_order from public.orders where id=p_order_id for update;
 if not found then raise exception 'order not found' using errcode='P0002'; end if;
 select * into v_f from public.order_fulfillment where order_id=p_order_id for update;
 if not found or v_f.supplier_id is null or v_f.supplier_order_uuid is null then
  raise exception 'verified supplier identity missing' using errcode='55000';
 end if;
 select a.id,a.supplier_order_uuid,a.attempt_status
 into v_attempt_id,v_attempt_uuid,v_attempt_status
 from private.baran_supplier_order_attempts a
 where a.order_id=p_order_id and a.supplier_id=v_f.supplier_id
 order by a.attempt_number desc limit 1 for update;
 if v_attempt_id is null or v_attempt_uuid is distinct from v_f.supplier_order_uuid then
  raise exception 'supplier attempt UUID mismatch' using errcode='55000';
 end if;
 if v_attempt_status='succeeded' and p_result<>'succeeded' then
  raise exception 'successful supplier attempt cannot be reversed' using errcode='55000';
 end if;
 if v_f.refund_status='completed' or v_f.dispatch_state='refunded' then
  return jsonb_build_object('success',true,'duplicate',true,'result','refunded');
 end if;
 if v_order.status='completed' then
  return jsonb_build_object('success',true,'duplicate',true,'result','succeeded');
 end if;

 if p_result='unknown' then
  update private.baran_supplier_order_attempts set attempt_status='unknown',
   error_message=left(coalesce(p_reason,'unknown supplier outcome'),500) where id=v_attempt_id;
  update public.order_fulfillment set supplier_status='processing',dispatch_state='awaiting_result',
   next_retry_at=now()+interval '1 minute',failure_reason=left(coalesce(p_reason,'awaiting supplier'),500),
   updated_at=now() where order_id=p_order_id;
  if v_order.status<>'awaiting_supplier' then
   update public.orders set status='awaiting_supplier' where id=p_order_id;
   insert into public.order_status_events(order_id,old_status,new_status,customer_message)
   values(p_order_id,v_order.status,'awaiting_supplier','Supplier outcome is unresolved.');
  end if;
  -- Intentionally do not release or redeem a coupon while supplier settlement is unknown.
  return jsonb_build_object('success',true,'result','unknown','refunded',false);
 elsif p_result='failed' then
  update private.baran_supplier_order_attempts set attempt_status='failed',
   supplier_reference=nullif(btrim(coalesce(p_supplier_reference,'')),''),
   error_message=left(coalesce(p_reason,'supplier failure'),500),completed_at=now()
   where id=v_attempt_id;
  update public.order_fulfillment set supplier_status='failed',dispatch_state='failed',
   refund_status='pending',failure_reason=left(coalesce(p_reason,'supplier failure'),500),
   updated_at=now() where order_id=p_order_id;
  v_refund:=public.baran_refund_failed_supplier_order(p_order_id,coalesce(p_reason,'supplier failure'));

  -- The refund RPC has now persisted the exact refund transaction. Release the
  -- matching reservation before this outer transaction can commit.
  select * into v_coupon from baran_club_private.coupons
   where reserved_order_id=p_order_id and status='reserved' for update;
  if v_coupon.id is not null then
   v_coupon_result:=baran_club_private.release_coupon(
    v_coupon.id,v_order.user_id,p_order_id,v_coupon.reservation_token,
    'failed',v_refund->>'transaction_id',
    'coupon-release:'||p_order_id::text
   );
  end if;
  return jsonb_build_object('success',true,'result','failed','refund',v_refund,
   'coupon',v_coupon_result);
 else
  if p_supplier_reference is null or length(btrim(p_supplier_reference))<1
   or length(p_supplier_reference)>160 or p_supplier_unit_cost is null
   or p_supplier_unit_cost<0 or p_cost_currency not in ('USD','SYP')
   or coalesce(v_order.exchange_rate,0)<=0 then
   raise exception 'invalid supplier settlement data' using errcode='22023';
  end if;
  v_total_cost:=round(p_supplier_unit_cost*v_order.quantity,8);
  update private.baran_supplier_order_attempts set attempt_status='succeeded',
   supplier_reference=p_supplier_reference,http_status=200,error_message=null,
   completed_at=now() where id=v_attempt_id;
  update public.order_fulfillment set supplier_reference=p_supplier_reference,
   supplier_status='completed',supplier_unit_cost=p_supplier_unit_cost,
   supplier_total_cost=v_total_cost,supplier_cost_currency=p_cost_currency,
   supplier_cost_exchange_rate=v_order.exchange_rate,dispatch_state='succeeded',
   refund_status='not_required',next_retry_at=null,failure_reason=null,updated_at=now()
   where order_id=p_order_id;
  update public.orders set status='completed' where id=p_order_id;
  insert into public.order_status_events(order_id,old_status,new_status,customer_message)
  values(p_order_id,v_order.status,'completed','Supplier fulfillment completed.');

  -- Redemption runs after authoritative fulfillment fields are written, but
  -- before this same finalizer transaction commits. Any coupon rejection rolls
  -- back order, fulfillment, attempt and coupon state together.
  select * into v_coupon from baran_club_private.coupons
   where reserved_order_id=p_order_id and status='reserved' for update;
  if v_coupon.id is not null then
   select * into v_allocation from private.baran_club_order_discount_allocations
    where order_id=p_order_id for update;
   if not found then
    raise exception 'verified gross/discount/net allocation is required for coupon redemption';
   end if;
   v_coupon_result:=baran_club_private.redeem_coupon(
    v_coupon.id,v_order.user_id,p_order_id,v_coupon.reservation_token,
    v_allocation.discount_amount_usd,
    v_allocation.gross_amount_usd,
    'supplier-settlement:'||v_attempt_uuid::text,
    'coupon-redeem:'||p_order_id::text
   );
  end if;

  -- Award only after verified completion and coupon redemption, in this same
  -- transaction. A failed award rolls back settlement and coupon state too.
  v_award_result:=baran_club_private.award_completed_order(p_order_id);
  return jsonb_build_object('success',true,'result','succeeded',
   'supplier_reference',p_supplier_reference,'supplier_total_cost',v_total_cost,
   'cost_currency',p_cost_currency,'coupon',v_coupon_result,'award',v_award_result);
 end if;
end;
$function$;

revoke all on function public.baran_supplier_finalize_order(uuid,text,text,numeric,text,text)
 from public,anon,authenticated;
grant execute on function public.baran_supplier_finalize_order(uuid,text,text,numeric,text,text)
 to service_role;

-- Test-only, narrowly scoped read helper: service_role can assert ledger
-- idempotency without granting itself direct SELECT on the protected ledger.
create or replace function baran_club_private.ci_earn_count(p_order_id uuid)
returns integer
language sql
security definer
set search_path=''
as $ci$
 select count(*)::integer
 from baran_club_private.ledger
 where source_order_id=p_order_id and event_type='earn';
$ci$;
revoke all on function baran_club_private.ci_earn_count(uuid) from public,anon,authenticated;
grant execute on function baran_club_private.ci_earn_count(uuid) to service_role;

create or replace function baran_club_private.ci_available_points(p_user_id uuid)
returns numeric
language sql
security definer
set search_path=''
as $ci$
 select available_points
 from baran_club_private.accounts
 where user_id=p_user_id;
$ci$;
revoke all on function baran_club_private.ci_available_points(uuid) from public,anon,authenticated;
grant execute on function baran_club_private.ci_available_points(uuid) to service_role;

-- A production-shaped policy is installed only in this disposable CI database.
insert into baran_club_private.policy_versions
 (policy_version,is_simulation_only,profit_reward_rate,points_per_usd,effective_from)
 values ('ci-coupon-finalizer-2pct',false,0.02,1000,now());

-- The captured production price-snapshot trigger requires a live, positive-priced product.
update public.products
   set price_usd=4.00,price_syp=60000,is_active=true,catalog_group='game'
 where product_code='TEST-GAME';
DO $fixture$
begin
 if not exists(select 1 from public.products where product_code='TEST-GAME'
   and is_active=true and price_usd>0) then
  raise exception 'FAIL: TEST-GAME price fixture is not valid for order snapshots';
 end if;
end;
$fixture$;

-- Four independent orders: success, failure, unresolved, and forced coupon rejection.
insert into public.orders(id,user_id,product_code,status,total_price_usd,quantity,payment_currency,total_price_syp,exchange_rate) values
 ('21000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000021','TEST-GAME','awaiting_supplier',4,1,'USD',60000,15000),
 ('21000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000021','TEST-GAME','awaiting_supplier',4,1,'USD',60000,15000),
 ('21000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000021','TEST-GAME','awaiting_supplier',4,1,'USD',60000,15000),
 ('21000000-0000-0000-0000-000000000008','00000000-0000-0000-0000-000000000021','TEST-GAME','awaiting_supplier',4,1,'USD',60000,15000);
insert into public.order_fulfillment(order_id,supplier_status,dispatch_state,refund_status,refund_transaction_id,
 supplier_total_cost,supplier_cost_currency,supplier_cost_exchange_rate,supplier_id,supplier_order_uuid) values
 ('21000000-0000-0000-0000-000000000005','sent','sending','not_required',null,0,'USD',15000,'31000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000005'),
 ('21000000-0000-0000-0000-000000000006','sent','sending','not_required',null,0,'USD',15000,'31000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000006'),
 ('21000000-0000-0000-0000-000000000007','sent','sending','not_required',null,0,'USD',15000,'31000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000007'),
 ('21000000-0000-0000-0000-000000000008','sent','sending','not_required',null,0,'USD',15000,'31000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000008');
insert into private.baran_supplier_order_attempts(id,order_id,supplier_id,attempt_number,attempt_status,supplier_order_uuid) values
 ('51000000-0000-0000-0000-000000000005','21000000-0000-0000-0000-000000000005','31000000-0000-0000-0000-000000000001',1,'sent','41000000-0000-0000-0000-000000000005'),
 ('51000000-0000-0000-0000-000000000006','21000000-0000-0000-0000-000000000006','31000000-0000-0000-0000-000000000001',1,'sent','41000000-0000-0000-0000-000000000006'),
 ('51000000-0000-0000-0000-000000000007','21000000-0000-0000-0000-000000000007','31000000-0000-0000-0000-000000000001',1,'sent','41000000-0000-0000-0000-000000000007'),
 ('51000000-0000-0000-0000-000000000008','21000000-0000-0000-0000-000000000008','31000000-0000-0000-0000-000000000001',1,'sent','41000000-0000-0000-0000-000000000008');

insert into public.wallet_transactions(id,user_id,order_id,amount,currency,transaction_type) values
 ('52000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000021','21000000-0000-0000-0000-000000000006',4,'USD','order_payment');

insert into baran_club_private.coupons(id,user_id,code_hash,points_spent,discount_amount_usd,status,expires_at) values
 ('30000000-0000-0000-0000-000000009001','00000000-0000-0000-0000-000000000021',decode('15','hex'),1000,0.25,'active',now()+interval '30 days'),
 ('30000000-0000-0000-0000-000000009002','00000000-0000-0000-0000-000000000021',decode('16','hex'),1000,0.25,'active',now()+interval '30 days'),
 ('30000000-0000-0000-0000-000000009003','00000000-0000-0000-0000-000000000021',decode('17','hex'),1000,0.25,'active',now()+interval '30 days'),
 ('30000000-0000-0000-0000-000000009004','00000000-0000-0000-0000-000000000021',decode('18','hex'),1000,0.25,'active',now()+interval '30 days'),
 ('30000000-0000-0000-0000-000000009005','00000000-0000-0000-0000-000000000021',decode('19','hex'),1000,0.20,'active',now()+interval '30 days');
-- Same net-order totals feed existing finance/refund code; gross and discount stay in the private allocation ledger.
insert into private.baran_club_order_discount_allocations(
 order_id,gross_amount_usd,discount_amount_usd,net_amount_usd,
 gross_amount_syp,discount_amount_syp,net_amount_syp,fx_snapshot
) values
 ('21000000-0000-0000-0000-000000000005',4.25,0.25,4,63750,3750,60000,15000),
 ('21000000-0000-0000-0000-000000000006',4.25,0.25,4,63750,3750,60000,15000),
 ('21000000-0000-0000-0000-000000000007',4.25,0.25,4,63750,3750,60000,15000),
 ('21000000-0000-0000-0000-000000000008',4.25,0.25,4,63750,3750,60000,15000);

set role service_role;
do $$
declare v jsonb; v_token uuid;
begin
 -- Reserve all coupons against their exact order and stable reservation token.
 perform baran_club_private.reserve_coupon('30000000-0000-0000-0000-000000009001',
  '00000000-0000-0000-0000-000000000021','21000000-0000-0000-0000-000000000005',
  '61000000-0000-0000-0000-000000000005',now()+interval '5 minutes','coupon-finalizer-reserve-5');
 perform baran_club_private.reserve_coupon('30000000-0000-0000-0000-000000009002',
  '00000000-0000-0000-0000-000000000021','21000000-0000-0000-0000-000000000006',
  '61000000-0000-0000-0000-000000000006',now()+interval '5 minutes','coupon-finalizer-reserve-6');
 perform baran_club_private.reserve_coupon('30000000-0000-0000-0000-000000009003',
  '00000000-0000-0000-0000-000000000021','21000000-0000-0000-0000-000000000007',
  '61000000-0000-0000-0000-000000000007',now()+interval '5 minutes','coupon-finalizer-reserve-7');
 perform baran_club_private.reserve_coupon('30000000-0000-0000-0000-000000009004',
  '00000000-0000-0000-0000-000000000021','21000000-0000-0000-0000-000000000008',
  '61000000-0000-0000-0000-000000000008',now()+interval '5 minutes','coupon-finalizer-reserve-8');

 -- Unknown result must retain the coupon reservation and never refund.
 v:=public.baran_supplier_finalize_order('21000000-0000-0000-0000-000000000007',
  'unknown',null,null,null,'ambiguous supplier response');
 if v->>'result'<>'unknown'
  or (select status from baran_club_private.coupons where id='30000000-0000-0000-0000-000000009003')<>'reserved'
  or exists(select 1 from public.wallet_transactions where order_id='21000000-0000-0000-0000-000000000007' and transaction_type='order_refund')
  or exists(select 1 from public.admin_finance_entries where order_id='21000000-0000-0000-0000-000000000007') then
  raise exception 'FAIL: unknown finalizer result changed coupon or refunded wallet';
 end if;

 -- Success consumes coupon in the finalizer transaction; callback replay is idempotent.
 v:=public.baran_supplier_finalize_order('21000000-0000-0000-0000-000000000005',
  'succeeded','SUPPLIER-5',3.00,'USD',null);
 if v->>'result'<>'succeeded' or v->'coupon'->>'status'<>'redeemed'
  or v->'award'->>'status'<>'awarded' or (v->'award'->>'points')::numeric<>20
  or (select status from baran_club_private.coupons where id='30000000-0000-0000-0000-000000009001')<>'redeemed'
  or (select count(*) from baran_club_private.coupon_events where coupon_id='30000000-0000-0000-0000-000000009001' and event_type='redeemed')<>1
  or (select count(*) from public.admin_finance_entries where order_id='21000000-0000-0000-0000-000000000005')<>2
  or (select amount from public.admin_finance_entries where order_id='21000000-0000-0000-0000-000000000005' and currency='USD') is distinct from 4.00
  or (select cost_amount from public.admin_finance_entries where order_id='21000000-0000-0000-0000-000000000005' and currency='USD') is distinct from 3.00
  or (select amount from public.admin_finance_entries where order_id='21000000-0000-0000-0000-000000000005' and currency='SYP') is distinct from 60000
  or (select cost_amount from public.admin_finance_entries where order_id='21000000-0000-0000-0000-000000000005' and currency='SYP') is distinct from 45000
  or (select gross_amount_usd from private.baran_club_order_discount_allocations where order_id='21000000-0000-0000-0000-000000000005') is distinct from 4.25
  or (select discount_amount_usd from private.baran_club_order_discount_allocations where order_id='21000000-0000-0000-0000-000000000005') is distinct from 0.25 then
  raise exception 'FAIL: success finalizer did not atomically redeem exactly once; result=% coupon=% event_count=% finance=% allocation=% earn_count=% points=%',
   v,
   (select to_jsonb(c) from baran_club_private.coupons c where id='30000000-0000-0000-0000-000000009001'),
   (select count(*) from baran_club_private.coupon_events where coupon_id='30000000-0000-0000-0000-000000009001' and event_type='redeemed'),
   (select coalesce(jsonb_agg(to_jsonb(f)),'[]'::jsonb) from public.admin_finance_entries f where order_id='21000000-0000-0000-0000-000000000005'),
   (select to_jsonb(a) from private.baran_club_order_discount_allocations a where order_id='21000000-0000-0000-0000-000000000005'),
   baran_club_private.ci_earn_count('21000000-0000-0000-0000-000000000005'),
   baran_club_private.ci_available_points('00000000-0000-0000-0000-000000000021');
 end if;
 v:=public.baran_supplier_finalize_order('21000000-0000-0000-0000-000000000005',
  'succeeded','SUPPLIER-5',3.00,'USD',null);
 if v->>'duplicate'<>'true'
  or (select count(*) from baran_club_private.coupon_events where coupon_id='30000000-0000-0000-0000-000000009001' and event_type='redeemed')<>1
  or baran_club_private.ci_earn_count('21000000-0000-0000-0000-000000000005')<>1
  or baran_club_private.ci_available_points('00000000-0000-0000-0000-000000000021')<>20 then
  raise exception 'FAIL: duplicate success callback repeated coupon redemption or loyalty award';
 end if;

 -- Failure performs the exact wallet refund and releases the reservation in the same outer transaction.
 update public.wallets set balance_usd=1 where user_id='00000000-0000-0000-0000-000000000021';
 v:=public.baran_supplier_finalize_order('21000000-0000-0000-0000-000000000006',
  'failed',null,null,null,'supplier confirmed failure');
 if v->>'result'<>'failed' or v->'coupon'->>'status'<>'active'
  or (select status from baran_club_private.coupons where id='30000000-0000-0000-0000-000000009002')<>'active'
  or (select balance_usd from public.wallets where user_id='00000000-0000-0000-0000-000000000021')<>5
  or (select count(*) from public.wallet_transactions where order_id='21000000-0000-0000-0000-000000000006' and transaction_type='order_refund')<>1
  or (select amount from public.wallet_transactions where order_id='21000000-0000-0000-0000-000000000006' and transaction_type='order_refund') is distinct from 4.00
  or (select gross_amount_usd from private.baran_club_order_discount_allocations where order_id='21000000-0000-0000-0000-000000000006') is distinct from 4.25
  or (select discount_amount_usd from private.baran_club_order_discount_allocations where order_id='21000000-0000-0000-0000-000000000006') is distinct from 0.25
  or exists(select 1 from public.admin_finance_entries where order_id='21000000-0000-0000-0000-000000000006') then
  raise exception 'FAIL: failure finalizer did not atomically refund and release coupon';
 end if;
 v:=public.baran_supplier_finalize_order('21000000-0000-0000-0000-000000000006',
  'failed',null,null,null,'duplicate failure callback');
 if v->>'duplicate'<>'true'
  or (select count(*) from baran_club_private.coupon_events where coupon_id='30000000-0000-0000-0000-000000009002' and event_type='released')<>1
  or baran_club_private.ci_earn_count('21000000-0000-0000-0000-000000000006')<>0 then
  raise exception 'FAIL: duplicate failure callback repeated coupon release or failure earned points';
 end if;

 -- A non-positive realized margin rejects coupon redemption and rolls the entire
 -- finalizer transaction back, leaving order, attempt, fulfillment and reservation unchanged.
 begin
  perform public.baran_supplier_finalize_order('21000000-0000-0000-0000-000000000008',
   'succeeded','SUPPLIER-8',4.50,'USD',null);
  raise exception 'FAIL: non-positive margin settlement was accepted';
 exception when others then
  if sqlerrm='FAIL: non-positive margin settlement was accepted' then raise; end if;
 end;
 if (select status from public.orders where id='21000000-0000-0000-0000-000000000008')<>'awaiting_supplier'
  or (select attempt_status from private.baran_supplier_order_attempts where order_id='21000000-0000-0000-0000-000000000008')<>'sent'
  or (select dispatch_state from public.order_fulfillment where order_id='21000000-0000-0000-0000-000000000008')<>'sending'
  or (select status from baran_club_private.coupons where id='30000000-0000-0000-0000-000000009004')<>'reserved'
  or exists(select 1 from baran_club_private.coupon_events where coupon_id='30000000-0000-0000-0000-000000009004' and event_type='redeemed')
  or baran_club_private.ci_earn_count('21000000-0000-0000-0000-000000000008')<>0
  or exists(select 1 from public.admin_finance_entries where order_id='21000000-0000-0000-0000-000000000008') then
  raise exception 'FAIL: rejected coupon settlement left partial state or awarded points';
 end if;
end;
$$;

-- Cross-boundary checkout -> supplier settlement -> coupon redemption -> award.
-- The selected-order call is the disposable live-cost/coupon contract model above;
-- the production-shaped public finalizer/finance/refund copies run in this same DO
-- transaction. This is still not an invocation of deployed production RPCs.
do $e2e$
declare
 v_order_id uuid;
 v_final jsonb;
 v_award jsonb;
 v_order_syp_id uuid;
 v_final_syp jsonb;
 v_award_syp jsonb;
begin
 select reserved_order_id into v_order_id
 from baran_club_private.coupons
 where id='30000000-0000-0000-0000-000000009006' and status='reserved';
 if v_order_id is null then
  raise exception 'FAIL: captured coupon-aware production checkout did not reserve coupon 9006';
 end if;

 v_final:=public.baran_supplier_finalize_order(
  v_order_id,'succeeded','SUPPLIER-E2E-CLUB',4.00,'USD',null
 );
 v_award:=v_final->'award';
 if v_final->>'result' is distinct from 'succeeded'
  or v_final->'coupon'->>'status' is distinct from 'redeemed'
  or v_award->>'status' is distinct from 'awarded'
  or (v_award->>'points')::numeric is distinct from 12
  or (select status from public.orders where id=v_order_id) is distinct from 'completed'
  or (select total_price_usd from public.orders where id=v_order_id) is distinct from 8.60
  or (select total_price_syp from public.orders where id=v_order_id) is distinct from 1374
  or (select amount from public.wallet_transactions where order_id=v_order_id and transaction_type='order_payment') is distinct from 8.60
  or (select amount from public.admin_finance_entries where order_id=v_order_id and currency='USD') is distinct from 8.60
  or (select cost_amount from public.admin_finance_entries where order_id=v_order_id and currency='USD') is distinct from 8.00
  or (select amount from public.admin_finance_entries where order_id=v_order_id and currency='SYP') is distinct from 1374
  or (select cost_amount from public.admin_finance_entries where order_id=v_order_id and currency='SYP') is distinct from 1278
  or (select gross_amount_usd from private.baran_club_order_discount_allocations where order_id=v_order_id) is distinct from 8.80
  or (select discount_amount_usd from private.baran_club_order_discount_allocations where order_id=v_order_id) is distinct from 0.20
  or (select coupon_face_value_usd from private.baran_club_order_discount_allocations where order_id=v_order_id) is distinct from 0.25
  or (select status from baran_club_private.coupons where id='30000000-0000-0000-0000-000000009006') is distinct from 'redeemed'
  or (select count(*) from baran_club_private.coupon_events where coupon_id='30000000-0000-0000-0000-000000009006' and event_type='redeemed')<>1
  or baran_club_private.ci_earn_count(v_order_id)<>1
  or baran_club_private.ci_available_points('00000000-0000-0000-0000-000000000021')<>32 then
  raise exception 'FAIL: captured coupon checkout -> finalizer -> net finance -> award contract diverged: %',v_final;
 end if;

 select reserved_order_id into v_order_syp_id
 from baran_club_private.coupons
 where id='30000000-0000-0000-0000-000000009008' and status='reserved';
 if v_order_syp_id is null then
  raise exception 'FAIL: captured SYP coupon checkout did not reserve coupon 9008';
 end if;
 v_final_syp:=public.baran_supplier_finalize_order(
  v_order_syp_id,'succeeded','SUPPLIER-E2E-CLUB-SYP',4.00,'USD',null
 );
 v_award_syp:=v_final_syp->'award';
 if v_final_syp->>'result' is distinct from 'succeeded'
  or v_final_syp->'coupon'->>'status' is distinct from 'redeemed'
  or v_award_syp->>'status' is distinct from 'awarded'
  or (v_award_syp->>'points')::numeric is distinct from 12.018780
  or (select status from public.orders where id=v_order_syp_id) is distinct from 'completed'
  or (select total_price_usd from public.orders where id=v_order_syp_id) is distinct from 8.600939
  or (select total_price_syp from public.orders where id=v_order_syp_id) is distinct from 1374
  or (select amount from public.wallet_transactions where order_id=v_order_syp_id and transaction_type='order_payment') is distinct from 1374
  or (select amount from private.baran_payment_intents where order_id=v_order_syp_id and provider_key='wallet') is distinct from 1374
  or (select currency from private.baran_payment_intents where order_id=v_order_syp_id and provider_key='wallet') is distinct from 'SYP'
  or (select amount from public.admin_finance_entries where order_id=v_order_syp_id and currency='USD') is distinct from 8.60
  or (select cost_amount from public.admin_finance_entries where order_id=v_order_syp_id and currency='USD') is distinct from 8.00
  or (select amount from public.admin_finance_entries where order_id=v_order_syp_id and currency='SYP') is distinct from 1374
  or (select cost_amount from public.admin_finance_entries where order_id=v_order_syp_id and currency='SYP') is distinct from 1278
  or (select discount_amount_usd from private.baran_club_order_discount_allocations where order_id=v_order_syp_id) is distinct from 0.19906103
  or (select discount_amount_syp from private.baran_club_order_discount_allocations where order_id=v_order_syp_id) is distinct from 32
  or (select status from baran_club_private.coupons where id='30000000-0000-0000-0000-000000009008') is distinct from 'redeemed'
  or (select count(*) from baran_club_private.coupon_events where coupon_id='30000000-0000-0000-0000-000000009008' and event_type='redeemed')<>1
  or baran_club_private.ci_earn_count(v_order_syp_id)<>1
  or baran_club_private.ci_available_points('00000000-0000-0000-0000-000000000021')<>44.018780 then
  raise exception 'FAIL: SYP E2E mismatch finalizer %, order_usd %, order_syp %, pay_tx %, pay_intent %, finance_usd %, cost_usd %, finance_syp %, cost_syp %, alloc_discount_usd %, alloc_discount_syp %, coupon_status %, redeemed_events %, earn_count %, points_total %',
   v_final_syp,
   (select total_price_usd from public.orders where id=v_order_syp_id),
   (select total_price_syp from public.orders where id=v_order_syp_id),
   (select amount from public.wallet_transactions where order_id=v_order_syp_id and transaction_type='order_payment'),
   (select amount from private.baran_payment_intents where order_id=v_order_syp_id and provider_key='wallet'),
   (select amount from public.admin_finance_entries where order_id=v_order_syp_id and currency='USD'),
   (select cost_amount from public.admin_finance_entries where order_id=v_order_syp_id and currency='USD'),
   (select amount from public.admin_finance_entries where order_id=v_order_syp_id and currency='SYP'),
   (select cost_amount from public.admin_finance_entries where order_id=v_order_syp_id and currency='SYP'),
   (select discount_amount_usd from private.baran_club_order_discount_allocations where order_id=v_order_syp_id),
   (select discount_amount_syp from private.baran_club_order_discount_allocations where order_id=v_order_syp_id),
   (select status from baran_club_private.coupons where id='30000000-0000-0000-0000-000000009008'),
   (select count(*) from baran_club_private.coupon_events where coupon_id='30000000-0000-0000-0000-000000009008' and event_type='redeemed'),
   baran_club_private.ci_earn_count(v_order_syp_id),
   baran_club_private.ci_available_points('00000000-0000-0000-0000-000000000021');
 end if;
end;
$e2e$;

reset role;

select 'BARAN CLUB coupon + production-shaped finalizer atomic integration: PASS' as result;
