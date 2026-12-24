\set ON_ERROR_STOP on
-- Tests recovery-due settlement inside the actual isolated BARAN CLUB SQL draft.
-- Disposable PostgreSQL only; no production RPC or database is used.

insert into auth.users(id) values
 ('00000000-0000-0000-0000-000000000003'),
 ('00000000-0000-0000-0000-000000000004');

insert into public.products(product_code,category) values
 ('RECOVERY-DUE-SETTLE','future_automatic_category'),
 ('RECOVERY-DUE-COUPON','future_automatic_category');

insert into public.orders(id,user_id,product_code,status,total_price_usd) values
 ('30000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000003','RECOVERY-DUE-SETTLE','completed',2.500000),
 ('30000000-0000-0000-0000-000000000032','00000000-0000-0000-0000-000000000003','RECOVERY-DUE-SETTLE','completed',4.000000),
 ('30000000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000004','RECOVERY-DUE-COUPON','completed',4.000000);

insert into public.order_fulfillment
 (order_id,supplier_status,dispatch_state,refund_status,supplier_total_cost,supplier_cost_currency)
 values
 ('30000000-0000-0000-0000-000000000031','completed','succeeded','not_required',1.000000,'USD'),
 ('30000000-0000-0000-0000-000000000032','completed','succeeded','not_required',1.000000,'USD'),
 ('30000000-0000-0000-0000-000000000041','completed','succeeded','not_required',1.000000,'USD');

insert into baran_club_private.accounts(user_id,available_points,recovery_due_points,lifetime_earned_points)
values
 ('00000000-0000-0000-0000-000000000003',0,75,0),
 ('00000000-0000-0000-0000-000000000004',20,10,20);

insert into baran_club_private.recovery_due_events
 (user_id,event_key,event_type,points_delta,source_event_key)
values
 ('00000000-0000-0000-0000-000000000003','fixture:due:user3','created',75,'fixture:refund:user3'),
 ('00000000-0000-0000-0000-000000000004','fixture:due:user4','created',10,'fixture:refund:user4');

insert into baran_club_private.coupons
 (id,user_id,code_hash,points_spent,discount_amount_usd,status,reserved_order_id,reservation_token,reserved_until)
values
 ('40000000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000004',
  decode('aabbccdd','hex'),1000,1.00,'reserved',
  '30000000-0000-0000-0000-000000000041',
  '50000000-0000-0000-0000-000000000041',now()+interval '10 minutes');

set role service_role;
do $recovery$
declare
  v_first jsonb;
  v_replay jsonb;
  v_second jsonb;
  v_due numeric(20,6);
  v_available numeric(20,6);
  v_lifetime numeric(20,6);
  v_settlements integer;
begin
  -- CLUB earning depends on completed fulfillment plus verified supplier cost/profit only.
  -- No HomsCard cash-settlement event/table is created or consulted by this award test.
  -- First 30-point earning settles 30 of the 75 due; nothing becomes spendable.
  v_first:=baran_club_private.award_completed_order('30000000-0000-0000-0000-000000000031');
  if (v_first->>'points')::numeric<>30
     or (v_first->>'points_to_recovery_due')::numeric<>30
     or (v_first->>'points_available')::numeric<>0
     or (v_first->>'recovery_due_remaining')::numeric<>45 then
    raise exception 'FAIL: first earning did not settle due before available points: %',v_first;
  end if;

  -- Replay of the same completed order must not create another settlement event.
  v_replay:=baran_club_private.award_completed_order('30000000-0000-0000-0000-000000000031');
  if v_replay->>'status'<>'already_processed' then
    raise exception 'FAIL: repeated earning was not idempotent: %',v_replay;
  end if;

  -- Second 60-point earning settles the remaining 45 and credits only 15 spendable.
  v_second:=baran_club_private.award_completed_order('30000000-0000-0000-0000-000000000032');
  if (v_second->>'points')::numeric<>60
     or (v_second->>'points_to_recovery_due')::numeric<>45
     or (v_second->>'points_available')::numeric<>15
     or (v_second->>'recovery_due_remaining')::numeric<>0 then
    raise exception 'FAIL: final earning did not clear due and credit only the remainder: %',v_second;
  end if;

  -- A member with outstanding due cannot redeem a coupon, even with a reserved coupon.
  begin
    perform baran_club_private.redeem_coupon(
      '40000000-0000-0000-0000-000000000041',
      '00000000-0000-0000-0000-000000000004',
      '30000000-0000-0000-0000-000000000041',
      '50000000-0000-0000-0000-000000000041',
      1.00,5.00,'settlement-proof-41','redeem-event-41');
    raise exception 'FAIL: coupon redemption passed while recovery due remained';
  exception when raise_exception then
    if sqlerrm='FAIL: coupon redemption passed while recovery due remained' then raise; end if;
    if sqlerrm not like '%coupon redemption is blocked while points recovery due remains%' then raise; end if;
  end;
end;
$recovery$;
reset role;

-- Verify the private projections as the database owner, not by broadening service-role table grants.
do $recovery$
declare
  v_due numeric(20,6);
  v_available numeric(20,6);
  v_lifetime numeric(20,6);
  v_settlements integer;
begin
  select recovery_due_points,available_points,lifetime_earned_points
    into v_due,v_available,v_lifetime
    from baran_club_private.accounts
   where user_id='00000000-0000-0000-0000-000000000003';
  if v_due<>0 or v_available<>15 or v_lifetime<>90 then
    raise exception 'FAIL: recovery account projection mismatch: due %, available %, lifetime %',
      v_due,v_available,v_lifetime;
  end if;
  select count(*) into v_settlements
    from baran_club_private.recovery_due_events
   where user_id='00000000-0000-0000-0000-000000000003' and event_type='settled';
  if v_settlements<>2 then
    raise exception 'FAIL: expected exactly two append-only due settlement events, got %',v_settlements;
  end if;
end;
$recovery$;

-- Disposable active-policy fixture exercises customer-facing tier progress.
-- This policy exists only inside this throwaway CI database.
insert into baran_club_private.policy_versions
  (policy_version,is_simulation_only,profit_reward_rate,points_per_usd,effective_from)
values
  ('customer-tier-progress-ci-v1',false,0.020000,1000,now());

insert into baran_club_private.realized_profit_events
  (user_id,source_order_id,event_key,event_type,profit_usd,sale_usd,supplier_cost_usd,policy_version,reason_code)
values
  ('00000000-0000-0000-0000-000000000004',
   '30000000-0000-0000-0000-000000000041',
   'fixture:customer-tier-progress:user4','realized',3.000000,4.000000,1.000000,
   'customer-tier-progress-ci-v1','verified_realized_profit');

-- Customer membership read exposes due separately and flags redemption as blocked.
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',false);
set role authenticated;
do $$
declare v_membership jsonb;
begin
  v_membership:=public.baran_club_get_my_membership();
  if (v_membership->>'points_balance')::numeric<>20
     or (v_membership->>'points_recovery_due')::numeric<>10
     or (v_membership->>'redemption_allowed')::boolean is distinct from false then
    raise exception 'FAIL: customer membership did not expose due and redemption guard: %',v_membership;
  end if;
  if v_membership->>'tier_code'<>'bronze'
     or v_membership->>'next_tier_code'<>'silver'
     or (v_membership->>'next_tier_threshold_usd')::numeric<>62.60
     or (v_membership->>'profit_to_next_tier_usd')::numeric<>59.60
     or (v_membership->>'tier_progress_percent')::numeric<>4.7923
     or (v_membership->>'next_tier_threshold_syp')::integer<>10000
     or (v_membership->>'profit_to_next_tier_syp')::integer<>9521 then
    raise exception 'FAIL: customer membership tier progress is incorrect: %',v_membership;
  end if;
end;
$$;
reset role;

-- Recovery due history is immutable.
do $$
begin
  begin
    update baran_club_private.recovery_due_events
       set points_delta=points_delta
     where event_key='fixture:due:user3';
    raise exception 'FAIL: recovery due history update was accepted';
  exception when raise_exception then
    if sqlerrm='FAIL: recovery due history update was accepted' then raise; end if;
    if sqlerrm not like '%immutable history or policy cannot be changed%' then raise; end if;
  end;
end;
$$;

select 'BARAN CLUB recovery-due award integration: PASS' as result;
