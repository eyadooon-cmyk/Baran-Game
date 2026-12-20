\set ON_ERROR_STOP on
-- Disposable-only trusted order-time catalog provenance snapshot.
-- Production checkout must populate this from the server-owned catalog classification; no client input/default.
alter table public.orders add column if not exists catalog_fulfillment_class text not null default 'automatic_supplier'
  check (catalog_fulfillment_class in ('automatic_supplier','manual_only'));

-- Exercise current SQL draft, including server-only earning, SYP FX conversion, and concurrent replay.

insert into auth.users(id) values
 ('00000000-0000-0000-0000-000000000001'),
 ('00000000-0000-0000-0000-000000000002');

insert into baran_club_private.policy_versions
 (policy_version,is_simulation_only,profit_reward_rate,points_per_usd,effective_from)
 values ('sim-2pct',true,0.02,1000,now()-interval '1 day'),
        ('ci-2pct',false,0.02,1000,now()-interval '1 day');

insert into public.products(product_code,category) values
 ('GAME-USD','game'),('GAME-SYP','game'),('APP-ONLY','app'),('FUTURE-CATEGORY','new_future_category');

insert into public.orders(id,user_id,product_code,status,total_price_usd) values
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','GAME-USD','completed',1.100000),
 ('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','GAME-USD','pending',1.100000),
 ('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001','GAME-USD','completed',1.100000),
 ('10000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001','GAME-SYP','completed',1.100000),
 ('10000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000001','GAME-USD','completed',1.100000),
 ('10000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000002','GAME-USD','completed',1.100000),
 ('10000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000001','APP-ONLY','completed',1.100000),
 ('10000000-0000-0000-0000-000000000008','00000000-0000-0000-0000-000000000001','GAME-USD','completed',1.100000),
 ('10000000-0000-0000-0000-000000000009','00000000-0000-0000-0000-000000000001','GAME-SYP','completed',1.100000),
 ('10000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000001','GAME-USD','completed',1.100000),
 ('10000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000001','GAME-SYP','completed',1.100000),
 ('10000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000001','GAME-USD','completed',1.100000),
  ('10000000-0000-0000-0000-000000000013','00000000-0000-0000-0000-000000000001','FUTURE-CATEGORY','completed',1.100000),
 ('10000000-0000-0000-0000-000000000014','00000000-0000-0000-0000-000000000001','FUTURE-CATEGORY','completed',63.600000),
 ('10000000-0000-0000-0000-000000000015','00000000-0000-0000-0000-000000000001','FUTURE-CATEGORY','completed',2.000000),
 ('10000000-0000-0000-0000-000000000016','00000000-0000-0000-0000-000000000001','FUTURE-CATEGORY','completed',1.000000),
 ('10000000-0000-0000-0000-000000000017','00000000-0000-0000-0000-000000000001','FUTURE-CATEGORY','completed',2.000000),
 ('10000000-0000-0000-0000-000000000018','00000000-0000-0000-0000-000000000002','FUTURE-CATEGORY','completed',1.000000);

insert into public.order_fulfillment
 (order_id,supplier_status,dispatch_state,refund_status,supplier_total_cost,supplier_cost_currency,supplier_cost_exchange_rate)
 values
 ('10000000-0000-0000-0000-000000000001','completed','succeeded','not_required',1.000000,'USD',null),
 ('10000000-0000-0000-0000-000000000002','completed','succeeded','not_required',1.000000,'USD',null),
 ('10000000-0000-0000-0000-000000000004','completed','succeeded','not_required',10000.000000,'SYP',10000.000000),
 ('10000000-0000-0000-0000-000000000005','completed','succeeded','not_required',1.000000,'USD',null),
 ('10000000-0000-0000-0000-000000000006','completed','succeeded','not_required',1.000000,'USD',null),
 ('10000000-0000-0000-0000-000000000007','completed','succeeded','not_required',1.000000,'USD',null),
 ('10000000-0000-0000-0000-000000000008','completed','succeeded','pending',1.000000,'USD',null),
 ('10000000-0000-0000-0000-000000000009','completed','succeeded','not_required',10000.000000,'SYP',0),
 ('10000000-0000-0000-0000-000000000010','completed','succeeded','not_required',1.000000,'USD',null),
 ('10000000-0000-0000-0000-000000000011','completed','succeeded','not_required',9000.000000,'SYP',10000.000000),
 ('10000000-0000-0000-0000-000000000012','completed','succeeded','not_required',1.000000,'USD',null),
  ('10000000-0000-0000-0000-000000000013','completed','succeeded','not_required',1.000000,'USD',null),
 ('10000000-0000-0000-0000-000000000014','completed','succeeded','not_required',1.000000,'USD',null),
 ('10000000-0000-0000-0000-000000000015','completed','succeeded','not_required',1.000000,'USD',null),
 ('10000000-0000-0000-0000-000000000016','completed','succeeded','not_required',3.000000,'USD',null),
 ('10000000-0000-0000-0000-000000000017','completed','succeeded','not_required',1.000000,'USD',null),
 ('10000000-0000-0000-0000-000000000018','completed','succeeded','not_required',3.000000,'USD',null);

-- A normal USD-cost earning is accepted and calculated from realized profit.
insert into baran_club_private.ledger
 (user_id,source_order_id,event_key,event_type,points_delta,sale_usd,supplier_cost_usd,profit_usd,policy_version,reason_code,metadata)
 values
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',
  'earn:10000000-0000-0000-0000-000000000001','earn',2.000000,1.100000,1.000000,0.100000,'ci-2pct','completed_verified_order',jsonb_build_object('tier_code','bronze','reward_rate',0.020000));

-- SYP cost is converted using the recorded supplier exchange rate.
insert into baran_club_private.ledger
 (user_id,source_order_id,event_key,event_type,points_delta,sale_usd,supplier_cost_usd,profit_usd,policy_version,reason_code,metadata)
 values
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000004',
  'earn:10000000-0000-0000-0000-000000000004','earn',2.000000,1.100000,1.000000,0.100000,'ci-2pct','completed_verified_order',jsonb_build_object('tier_code','bronze','reward_rate',0.020000));

do $$
declare
  v_earn_id uuid;
  v_count integer;
begin
  select id into v_earn_id from baran_club_private.ledger
   where source_order_id='10000000-0000-0000-0000-000000000001' and event_type='earn';

  -- Duplicate award for the same order must be rejected by the unique order index.
  begin
    insert into baran_club_private.ledger
      (user_id,source_order_id,event_key,event_type,points_delta,sale_usd,supplier_cost_usd,profit_usd,policy_version,reason_code,metadata)
    values
      ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',
       'earn:duplicate-order','earn',2,1.1,1.0,0.1,'ci-2pct','duplicate',jsonb_build_object('tier_code','bronze','reward_rate',0.020000));
    raise exception 'FAIL: duplicate earning was accepted';
  exception when unique_violation then null;
  end;

  -- Pending order must not earn.
  begin
    insert into baran_club_private.ledger
      (user_id,source_order_id,event_key,event_type,points_delta,sale_usd,supplier_cost_usd,profit_usd,policy_version,reason_code)
    values
      ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002',
       'earn:pending-order','earn',2,1.1,1.0,0.1,'ci-2pct','must_reject');
    raise exception 'FAIL: pending order was accepted';
  exception when raise_exception then
    if sqlerrm = 'FAIL: pending order was accepted' then raise; end if;
  end;

  -- Missing fulfillment must not earn.
  begin
    insert into baran_club_private.ledger
      (user_id,source_order_id,event_key,event_type,points_delta,sale_usd,supplier_cost_usd,profit_usd,policy_version,reason_code)
    values
      ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000003',
       'earn:missing-fulfillment','earn',2,1.1,1.0,0.1,'ci-2pct','must_reject');
    raise exception 'FAIL: missing fulfillment was accepted';
  exception when raise_exception then
    if sqlerrm = 'FAIL: missing fulfillment was accepted' then raise; end if;
  end;

  -- Unresolved refund must not earn.
  begin
    insert into baran_club_private.ledger
      (user_id,source_order_id,event_key,event_type,points_delta,sale_usd,supplier_cost_usd,profit_usd,policy_version,reason_code)
    values
      ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000008',
       'earn:pending-refund','earn',2,1.1,1.0,0.1,'ci-2pct','must_reject');
    raise exception 'FAIL: pending refund was accepted';
  exception when raise_exception then
    if sqlerrm = 'FAIL: pending refund was accepted' then raise; end if;
  end;

  -- SYP supplier cost without a positive recorded FX rate must not earn.
  begin
    insert into baran_club_private.ledger
      (user_id,source_order_id,event_key,event_type,points_delta,sale_usd,supplier_cost_usd,profit_usd,policy_version,reason_code)
    values
      ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000009',
       'earn:invalid-fx','earn',2,1.1,1.0,0.1,'ci-2pct','must_reject');
    raise exception 'FAIL: SYP cost without valid FX was accepted';
  exception when raise_exception then
    if sqlerrm = 'FAIL: SYP cost without valid FX was accepted' then raise; end if;
  end;

  -- Wrong owner must not earn.
  begin
    insert into baran_club_private.ledger
      (user_id,source_order_id,event_key,event_type,points_delta,sale_usd,supplier_cost_usd,profit_usd,policy_version,reason_code)
    values
      ('00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001',
       'earn:wrong-owner','earn',2,1.1,1.0,0.1,'ci-2pct','must_reject');
    raise exception 'FAIL: wrong owner was accepted';
  exception when raise_exception then
    if sqlerrm = 'FAIL: wrong owner was accepted' then raise; end if;
  end;

  -- App and a newly introduced category are both covered even though the policy metadata lists only game.
  insert into baran_club_private.ledger
    (user_id,source_order_id,event_key,event_type,points_delta,sale_usd,supplier_cost_usd,profit_usd,policy_version,reason_code,metadata)
  values
    ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000007',
     'earn:app-category','earn',2,1.1,1.0,0.1,'ci-2pct','completed_verified_order',jsonb_build_object('tier_code','bronze','reward_rate',0.020000)),
    ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000013',
     'earn:future-category','earn',2,1.1,1.0,0.1,'ci-2pct','completed_verified_order',jsonb_build_object('tier_code','bronze','reward_rate',0.020000));

  -- Keep the tier qualification history separate from points; seed signed profit for manual guard fixtures.
  insert into baran_club_private.realized_profit_events
    (user_id,source_order_id,event_key,event_type,profit_usd,sale_usd,supplier_cost_usd,policy_version,reason_code)
  values
    ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','profit:fixture-1','realized',0.1,1.1,1.0,'ci-2pct','verified_fixture'),
    ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000004','profit:fixture-4','realized',0.1,1.1,1.0,'ci-2pct','verified_fixture'),
    ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000007','profit:fixture-7','realized',0.1,1.1,1.0,'ci-2pct','verified_fixture'),
    ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000013','profit:fixture-13','realized',0.1,1.1,1.0,'ci-2pct','verified_fixture');

  -- A simulation-only policy must never create a ledger earning.
  begin
    insert into baran_club_private.ledger
      (user_id,source_order_id,event_key,event_type,points_delta,sale_usd,supplier_cost_usd,profit_usd,policy_version,reason_code)
    values
      ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000005',
       'earn:simulation-policy','earn',2,1.1,1.0,0.1,'sim-2pct','must_reject');
    raise exception 'FAIL: simulation-only policy was accepted';
  exception when raise_exception then
    if sqlerrm = 'FAIL: simulation-only policy was accepted' then raise; end if;
  end;

  -- Forged reward amount must not pass the database-side calculation.
  begin
    insert into baran_club_private.ledger
      (user_id,source_order_id,event_key,event_type,points_delta,sale_usd,supplier_cost_usd,profit_usd,policy_version,reason_code)
    values
      ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000005',
       'earn:forged-points','earn',200,1.1,1.0,0.1,'ci-2pct','must_reject');
    raise exception 'FAIL: forged points were accepted';
  exception when raise_exception then
    if sqlerrm = 'FAIL: forged points were accepted' then raise; end if;
  end;

  -- Partial reversals may total the original earning, but never exceed it.
  insert into baran_club_private.ledger
    (user_id,event_key,event_type,points_delta,reverses_ledger_id,reason_code)
  values
    ('00000000-0000-0000-0000-000000000001','reverse:part-1','reversal',-1,v_earn_id,'partial_refund'),
    ('00000000-0000-0000-0000-000000000001','reverse:part-2','reversal',-1,v_earn_id,'partial_refund');

  begin
    insert into baran_club_private.ledger
      (user_id,event_key,event_type,points_delta,reverses_ledger_id,reason_code)
    values
      ('00000000-0000-0000-0000-000000000001','reverse:over','reversal',-0.01,v_earn_id,'over_refund');
    raise exception 'FAIL: excessive reversal was accepted';
  exception when raise_exception then
    if sqlerrm = 'FAIL: excessive reversal was accepted' then raise; end if;
  end;

  -- Append-only ledger rejects updates.
  begin
    update baran_club_private.ledger set reason_code='tampered' where id=v_earn_id;
    raise exception 'FAIL: ledger update was accepted';
  exception when raise_exception then
    if sqlerrm = 'FAIL: ledger update was accepted' then raise; end if;
  end;

  select count(*) into v_count from baran_club_private.ledger
   where source_order_id in ('10000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000004',
                             '10000000-0000-0000-0000-000000000007','10000000-0000-0000-0000-000000000013')
     and event_type='earn';
  if v_count <> 4 then raise exception 'FAIL: expected four valid earn rows including app and future categories, got %',v_count; end if;

  if has_schema_privilege('anon','baran_club_private','USAGE')
     or has_table_privilege('authenticated','baran_club_private.ledger','SELECT') then
    raise exception 'FAIL: client role has private schema/table access';
  end if;

  if not (select relrowsecurity from pg_class where oid='baran_club_private.ledger'::regclass) then
    raise exception 'FAIL: RLS is not enabled on ledger';
  end if;
end;
$$;

-- The server-only earning RPC is callable by service_role, but not client roles.
do $$
declare
  v_first jsonb;
  v_second jsonb;
begin
  if not has_function_privilege('service_role','baran_club_private.award_completed_order(uuid)','EXECUTE') then
    raise exception 'FAIL: service_role cannot execute award function';
  end if;
  if has_function_privilege('authenticated','baran_club_private.award_completed_order(uuid)','EXECUTE')
     or has_function_privilege('anon','baran_club_private.award_completed_order(uuid)','EXECUTE') then
    raise exception 'FAIL: client role can execute award function';
  end if;
end;
$$;

set role service_role;
do $$
declare
  v_first jsonb;
  v_second jsonb;
  v_syp jsonb;
  v_silver_entry jsonb;
  v_silver_rate jsonb;
begin
  v_first := baran_club_private.award_completed_order('10000000-0000-0000-0000-000000000010');
  v_second := baran_club_private.award_completed_order('10000000-0000-0000-0000-000000000010');
  v_syp := baran_club_private.award_completed_order('10000000-0000-0000-0000-000000000011');
  v_silver_entry := baran_club_private.award_completed_order('10000000-0000-0000-0000-000000000014');
  v_silver_rate := baran_club_private.award_completed_order('10000000-0000-0000-0000-000000000015');
  if v_first->>'status' <> 'awarded' or (v_first->>'points')::numeric <> 2 then
    raise exception 'FAIL: first server award returned %',v_first;
  end if;
  if v_second->>'status' <> 'already_processed' or (v_second->>'points')::numeric <> 2 then
    raise exception 'FAIL: repeated server award was not idempotent: %',v_second;
  end if;
  if v_syp->>'status' <> 'awarded' or (v_syp->>'points')::numeric <> 4 then
    raise exception 'FAIL: SYP-converted server award returned %',v_syp;
  end if;
  if v_silver_entry->>'tier_applied' <> 'bronze'
     or v_silver_entry->>'tier_after_award' <> 'silver'
     or (v_silver_entry->>'points')::numeric <> 1252 then
    raise exception 'FAIL: threshold-crossing order must earn at Bronze rate then promote to Silver: %',v_silver_entry;
  end if;
  if v_silver_rate->>'tier_applied' <> 'silver'
     or (v_silver_rate->>'reward_rate')::numeric <> 0.021
     or (v_silver_rate->>'points')::numeric <> 21 then
    raise exception 'FAIL: following order did not use Silver reward rate: %',v_silver_rate;
  end if;
  -- A verified $2 loss reduces rolling tier profit, creates no points, and demotes Silver to Bronze.
  v_silver_entry := baran_club_private.award_completed_order('10000000-0000-0000-0000-000000000016');
  if v_silver_entry->>'status'<>'not_rewardable'
     or v_silver_entry->>'reason'<>'verified_realized_loss'
     or (v_silver_entry->>'realized_profit_usd')::numeric<>-2
     or v_silver_entry->>'tier_applied'<>'silver'
     or v_silver_entry->>'tier_after_award'<>'bronze'
     or (v_silver_entry->>'points')::numeric<>0 then
    raise exception 'FAIL: verified loss did not reduce tier without awarding points: %',v_silver_entry;
  end if;

  -- The next profitable order uses the pre-order Bronze rate, then restores Silver after its profit event.
  v_silver_rate := baran_club_private.award_completed_order('10000000-0000-0000-0000-000000000017');
  if v_silver_rate->>'status'<>'awarded'
     or v_silver_rate->>'tier_applied'<>'bronze'
     or (v_silver_rate->>'tier_after_award')<>'silver'
     or (v_silver_rate->>'points')::numeric<>20 then
    raise exception 'FAIL: order after loss did not use Bronze pre-order rate: %',v_silver_rate;
  end if;

  -- A fully verified loss can produce a negative rolling total without violating the account projection.
  v_silver_entry := baran_club_private.award_completed_order('10000000-0000-0000-0000-000000000018');
  if v_silver_entry->>'status'<>'not_rewardable'
     or (v_silver_entry->>'rolling_365d_profit_after_usd')::numeric<>-2
     or v_silver_entry->>'tier_after_award'<>'bronze' then
    raise exception 'FAIL: negative rolling net profit was not preserved: %',v_silver_entry;
  end if;
end;
$$;
reset role;

-- Authenticated membership read is self-scoped and recalculates the rolling tier at read time.
do $membership_test$
begin
  if not has_function_privilege('authenticated','public.baran_club_get_my_membership()','EXECUTE')
     or has_function_privilege('anon','public.baran_club_get_my_membership()','EXECUTE') then
    raise exception 'FAIL: membership read RPC grants are incorrect';
  end if;
end;
$membership_test$;

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
set role authenticated;
do $membership_test$
declare
  v_membership jsonb;
begin
  v_membership := public.baran_club_get_my_membership();
  if v_membership->>'status' <> 'ok'
     or v_membership->>'tier_code' <> 'silver'
     or (v_membership->>'rolling_365d_profit_usd')::numeric <> 63.300000
     or (v_membership->>'points_balance')::numeric <> 1299
     or (v_membership->>'tier_threshold_syp')::integer <> 10000
     or (v_membership->>'next_tier_threshold_syp')::integer <> 30000 then
    raise exception 'FAIL: authenticated membership read returned %',v_membership;
  end if;
end;
$membership_test$;
reset role;

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
set role authenticated;
do $membership_test$
declare
  v_membership jsonb;
begin
  v_membership := public.baran_club_get_my_membership();
  if v_membership->>'tier_code' <> 'bronze'
     or (v_membership->>'rolling_365d_profit_usd')::numeric <> -2
     or (v_membership->>'points_balance')::numeric <> 0 then
    raise exception 'FAIL: membership read leaked another customer account: %',v_membership;
  end if;
end;
$membership_test$;
reset role;

select set_config('request.jwt.claim.sub','',false);
set role authenticated;
do $membership_test$
begin
  begin
    perform public.baran_club_get_my_membership();
    raise exception 'FAIL: unauthenticated membership read was accepted';
  exception when raise_exception then
    if sqlerrm = 'FAIL: unauthenticated membership read was accepted' then raise; end if;
  end;
end;
$membership_test$;
reset role;

do $membership_test$
declare
  v_balance numeric;
  v_lifetime numeric;
  v_count integer;
begin
  select available_points,lifetime_earned_points
    into v_balance,v_lifetime
    from baran_club_private.accounts
   where user_id='00000000-0000-0000-0000-000000000001';
  if v_balance <> 1299 or v_lifetime <> 1299 then
    raise exception 'FAIL: account balance projection mismatch: %, %',v_balance,v_lifetime;
  end if;
  select count(*) into v_count
    from baran_club_private.ledger
   where source_order_id in ('10000000-0000-0000-0000-000000000010','10000000-0000-0000-0000-000000000011',
                             '10000000-0000-0000-0000-000000000014','10000000-0000-0000-0000-000000000015',
                             '10000000-0000-0000-0000-000000000017')
     and event_type='earn';
  if v_count <> 5 then
    raise exception 'FAIL: expected one award per profitable server-processed order, got %',v_count;
  end if;
  if not exists (
    select 1 from baran_club_private.accounts
     where user_id='00000000-0000-0000-0000-000000000001'
       and tier_code='silver'
       and rolling_365d_eligible_profit_usd=63.300000
  ) then
    raise exception 'FAIL: account tier/profit projection did not refresh after awards';
  end if;
end;
$membership_test$;

select 'BARAN CLUB PostgreSQL ledger guard integration: PASS' as result;
