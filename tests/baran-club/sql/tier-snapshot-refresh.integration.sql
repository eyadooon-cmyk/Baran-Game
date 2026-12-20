\set ON_ERROR_STOP on
-- Isolated CI test for the daily materialized tier snapshot refresh.
-- Runs only against the disposable PostgreSQL service, never production.

do $$
declare
  v_as_of timestamptz := clock_timestamp();
  v_first jsonb;
  v_second jsonb;
  v_ledger_count bigint;
  v_available numeric(20,6);
  v_lifetime numeric(20,6);
  v_tier text;
  v_profit numeric(20,6);
  v_calculated_at timestamptz;
  v_policy_version text;
  v_cursor uuid;
begin
  insert into auth.users(id) values
    ('00000000-0000-0000-0000-000000000091'),
    ('00000000-0000-0000-0000-000000000092');

  insert into public.products(product_code,category)
  values ('TIER-REFRESH-FIXTURE','game');

  insert into public.orders(id,user_id,product_code,status,total_price_usd)
  values
    ('20000000-0000-0000-0000-000000000091','00000000-0000-0000-0000-000000000091',
     'TIER-REFRESH-FIXTURE','completed',351.000000);

  insert into public.order_fulfillment
    (order_id,supplier_status,dispatch_state,refund_status,supplier_total_cost,supplier_cost_currency)
  values
    ('20000000-0000-0000-0000-000000000091','completed','succeeded','not_required',1.000000,'USD');

  -- This $350 realized-profit event is older than the rolling 365-day window.
  insert into baran_club_private.realized_profit_events
    (user_id,source_order_id,event_key,event_type,profit_usd,sale_usd,supplier_cost_usd,
     policy_version,reason_code,created_at)
  values
    ('00000000-0000-0000-0000-000000000091','20000000-0000-0000-0000-000000000091',
     'profit:tier-refresh-expired-fixture','realized',350.000000,351.000000,1.000000,
     'ci-2pct','expired_profit_fixture',v_as_of-interval '366 days');

  insert into baran_club_private.accounts
    (user_id,available_points,lifetime_earned_points,rolling_365d_eligible_profit_usd,
     tier_code,tier_calculated_at)
  values
    ('00000000-0000-0000-0000-000000000091',75,200,350,'gold',v_as_of-interval '2 days'),
    ('00000000-0000-0000-0000-000000000092',23,99,900,'platinum',v_as_of-interval '2 days');

  select count(*) into v_ledger_count from baran_club_private.ledger;

  -- Resume immediately before the two dedicated fixtures so unrelated earlier
  -- ledger-test accounts do not affect the deterministic one-row page assertions.
  update baran_club_private.tier_refresh_state
     set last_user_id='00000000-0000-0000-0000-000000000090'
   where singleton=true;

  v_first := baran_club_private.refresh_tier_snapshots(v_as_of,1,1);
  if (v_first->>'processed_accounts')::integer<>1
     or (v_first->>'batches')::integer<>1
     or (v_first->>'cycle_complete')::boolean
     or v_first->>'next_user_id'<>'00000000-0000-0000-0000-000000000091' then
    raise exception 'FAIL: first bounded tier-refresh page did not persist its cursor: %',v_first;
  end if;

  select tier_code,rolling_365d_eligible_profit_usd,tier_calculated_at,tier_policy_version
    into v_tier,v_profit,v_calculated_at,v_policy_version
    from baran_club_private.accounts
   where user_id='00000000-0000-0000-0000-000000000091';
  if v_tier<>'bronze' or v_profit<>0 or v_calculated_at<>v_as_of
     or v_policy_version is distinct from (v_first->>'policy_version') then
    raise exception 'FAIL: expired profit snapshot mismatch: tier=%, profit=%, calculated_at=%, expected_as_of=%, policy=%, expected_policy=%',
      v_tier, v_profit, v_calculated_at, v_as_of, v_policy_version, v_first->>'policy_version';
  end if;

  select tier_code into v_tier from baran_club_private.accounts
   where user_id='00000000-0000-0000-0000-000000000092';
  if v_tier<>'platinum' then
    raise exception 'FAIL: second page was processed before its bounded turn';
  end if;

  v_second := baran_club_private.refresh_tier_snapshots(v_as_of,1,1);
  if (v_second->>'processed_accounts')::integer<>1
     or not (v_second->>'cycle_complete')::boolean
     or v_second->>'next_user_id' is not null then
    raise exception 'FAIL: final tier-refresh page did not complete and reset cursor: %',v_second;
  end if;

  select tier_code,rolling_365d_eligible_profit_usd,tier_calculated_at,tier_policy_version
    into v_tier,v_profit,v_calculated_at,v_policy_version
    from baran_club_private.accounts
   where user_id='00000000-0000-0000-0000-000000000092';
  if v_tier<>'bronze' or v_profit<>0 or v_calculated_at<>v_as_of
     or v_policy_version is distinct from (v_second->>'policy_version') then
    raise exception 'FAIL: stale Platinum snapshot did not refresh to Bronze';
  end if;

  select available_points,lifetime_earned_points into v_available,v_lifetime
    from baran_club_private.accounts
   where user_id='00000000-0000-0000-0000-000000000091';
  if v_available<>75 or v_lifetime<>200 then
    raise exception 'FAIL: tier refresh changed spendable or lifetime points';
  end if;

  select available_points,lifetime_earned_points into v_available,v_lifetime
    from baran_club_private.accounts
   where user_id='00000000-0000-0000-0000-000000000092';
  if v_available<>23 or v_lifetime<>99 then
    raise exception 'FAIL: tier refresh changed second member point balances';
  end if;

  if (select count(*) from baran_club_private.ledger)<>v_ledger_count then
    raise exception 'FAIL: tier refresh wrote to the points ledger';
  end if;

  if (select last_policy_version from baran_club_private.tier_refresh_state where singleton=true)
       is distinct from (v_second->>'policy_version')
     or (select last_completed_at from baran_club_private.tier_refresh_state where singleton=true)<>v_as_of then
    raise exception 'FAIL: refresh audit state did not record completion and policy version';
  end if;

  -- Replaying the same as-of snapshot is idempotent for all derived values and points.
  perform baran_club_private.refresh_tier_snapshots(v_as_of,1,1);
  select tier_code,rolling_365d_eligible_profit_usd into v_tier,v_profit
    from baran_club_private.accounts
   where user_id='00000000-0000-0000-0000-000000000091';
  if v_tier<>'bronze' or v_profit<>0 then
    raise exception 'FAIL: replay changed the derived tier snapshot';
  end if;
  select available_points,lifetime_earned_points into v_available,v_lifetime
    from baran_club_private.accounts
   where user_id='00000000-0000-0000-0000-000000000091';
  if v_available<>75 or v_lifetime<>200
     or (select count(*) from baran_club_private.ledger)<>v_ledger_count then
    raise exception 'FAIL: replay changed points or ledger history';
  end if;

  -- Keep subsequent CI steps independent from this cursor test.
  update baran_club_private.tier_refresh_state
     set last_user_id=null
   where singleton=true;
end $$;

do $$
begin
  begin
    perform baran_club_private.refresh_tier_snapshots(now(),0,1);
    raise exception 'FAIL: invalid batch size was accepted';
  exception when raise_exception then
    if sqlerrm='FAIL: invalid batch size was accepted' then raise; end if;
    if sqlerrm not like 'BARAN CLUB: invalid tier refresh bounds%' then raise; end if;
  end;
end $$;

\echo 'BARAN CLUB daily tier snapshot refresh integration: PASS'
