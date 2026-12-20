\set ON_ERROR_STOP on
-- Isolated model: propagate corrected realized profit into original-policy points
-- and recovery-due ledger. Not a production BARAN CLUB RPC integration.

alter table baran_refund_evidence_contract.orders
  add constraint orders_order_user_unique unique(order_id,user_id);

create table baran_refund_evidence_contract.club_accounts (
  user_id uuid primary key,
  available_points numeric(20,6) not null default 0 check(available_points>=0),
  recovery_due_points numeric(20,6) not null default 0 check(recovery_due_points>=0),
  lifetime_earned_points numeric(20,6) not null default 0 check(lifetime_earned_points>=0)
);

create table baran_refund_evidence_contract.order_reward_snapshots (
  order_id uuid primary key references baran_refund_evidence_contract.orders(order_id),
  user_id uuid not null,
  original_profit_usd numeric(20,6) not null,
  original_reward_rate numeric(12,8) not null check(original_reward_rate>=0),
  points_per_usd numeric(20,6) not null check(points_per_usd>0),
  policy_version text not null,
  pre_order_tier text not null,
  last_target_points numeric(20,6) not null check(last_target_points>=0),
  max_target_points_ever numeric(20,6) not null check(max_target_points_ever>=0),
  foreign key(order_id,user_id)
    references baran_refund_evidence_contract.orders(order_id,user_id)
);

create table baran_refund_evidence_contract.points_correction_applications (
  correction_id bigint primary key references baran_refund_evidence_contract.profit_corrections(correction_id),
  order_id uuid not null references baran_refund_evidence_contract.orders(order_id),
  target_points numeric(20,6) not null,
  delta_points numeric(20,6) not null,
  applied_at timestamptz not null default now()
);

create table baran_refund_evidence_contract.club_points_events (
  event_id bigint generated always as identity primary key,
  user_id uuid not null,
  order_id uuid,
  event_key text not null unique,
  event_type text not null check(event_type in ('original_earn','correction','future_earn')),
  points_delta numeric(20,6) not null,
  reason text not null,
  created_at timestamptz not null default now()
);

create table baran_refund_evidence_contract.club_recovery_due_events (
  event_id bigint generated always as identity primary key,
  user_id uuid not null,
  event_key text not null unique,
  event_type text not null check(event_type in ('created','settled')),
  points_delta numeric(20,6) not null check(
    (event_type='created' and points_delta>0) or
    (event_type='settled' and points_delta<0)
  ),
  source_event_key text not null,
  created_at timestamptz not null default now()
);

create function baran_refund_evidence_contract.reject_points_history_mutation()
returns trigger language plpgsql as $body$
begin
  raise exception 'club points/recovery history is append-only';
end $body$;

create trigger club_points_events_append_only
before update or delete on baran_refund_evidence_contract.club_points_events
for each row execute function baran_refund_evidence_contract.reject_points_history_mutation();
create trigger club_recovery_due_events_append_only
before update or delete on baran_refund_evidence_contract.club_recovery_due_events
for each row execute function baran_refund_evidence_contract.reject_points_history_mutation();
create trigger points_correction_applications_append_only
before update or delete on baran_refund_evidence_contract.points_correction_applications
for each row execute function baran_refund_evidence_contract.reject_points_history_mutation();

create function baran_refund_evidence_contract.apply_profit_correction_to_points(p_correction_id bigint)
returns jsonb language plpgsql as $$
declare
  v_correction baran_refund_evidence_contract.profit_corrections%rowtype;
  v_snapshot baran_refund_evidence_contract.order_reward_snapshots%rowtype;
  v_account baran_refund_evidence_contract.club_accounts%rowtype;
  v_target numeric(20,6);
  v_delta numeric(20,6);
  v_reverse numeric(20,6);
  v_take numeric(20,6);
  v_due_add numeric(20,6);
  v_settle numeric(20,6);
  v_available_add numeric(20,6);
  v_lifetime_delta numeric(20,6);
  v_existing baran_refund_evidence_contract.points_correction_applications%rowtype;
begin
  select * into v_correction
    from baran_refund_evidence_contract.profit_corrections
   where correction_id=p_correction_id;
  if not found then raise exception 'profit correction not found'; end if;

  perform 1 from baran_refund_evidence_contract.orders
   where order_id=v_correction.order_id for update;

  select * into v_snapshot
    from baran_refund_evidence_contract.order_reward_snapshots
   where order_id=v_correction.order_id for update;
  if not found then raise exception 'original reward policy snapshot not found'; end if;

  insert into baran_refund_evidence_contract.club_accounts(user_id)
  values(v_snapshot.user_id) on conflict(user_id) do nothing;
  select * into v_account from baran_refund_evidence_contract.club_accounts
   where user_id=v_snapshot.user_id for update;

  select * into v_existing
    from baran_refund_evidence_contract.points_correction_applications
   where correction_id=p_correction_id;
  if found then
    return jsonb_build_object('status','replayed','target_points',v_existing.target_points,
      'delta_points',v_existing.delta_points,
      'available_points',v_account.available_points,
      'recovery_due_points',v_account.recovery_due_points);
  end if;

  -- Only positive corrected profit earns points, using the original order's
  -- immutable policy version, pre-order tier rate, and points-per-USD factor.
  v_target:=round(greatest(v_correction.corrected_profit_usd,0)
    *v_snapshot.original_reward_rate*v_snapshot.points_per_usd,6);
  v_delta:=v_target-v_snapshot.last_target_points;

  if v_delta<0 then
    v_reverse:=abs(v_delta);
    v_take:=least(v_account.available_points,v_reverse);
    v_due_add:=v_reverse-v_take;
    update baran_refund_evidence_contract.club_accounts
       set available_points=available_points-v_take,
           recovery_due_points=recovery_due_points+v_due_add
     where user_id=v_snapshot.user_id;
    insert into baran_refund_evidence_contract.club_points_events
      (user_id,order_id,event_key,event_type,points_delta,reason)
    values(v_snapshot.user_id,v_correction.order_id,
      'correction:'||p_correction_id,'correction',v_delta,'confirmed_profit_reversal');
    if v_due_add>0 then
      insert into baran_refund_evidence_contract.club_recovery_due_events
        (user_id,event_key,event_type,points_delta,source_event_key)
      values(v_snapshot.user_id,'due:create:correction:'||p_correction_id,
        'created',v_due_add,'correction:'||p_correction_id);
    end if;
  elsif v_delta>0 then
    -- Restoring a previously reversed award clears recovery due, but is not
    -- a second lifetime earning. Count only points above this order's prior
    -- historical high-water mark.
    v_lifetime_delta:=greatest(v_target-v_snapshot.max_target_points_ever,0);
    v_settle:=least(v_account.recovery_due_points,v_delta);
    v_available_add:=v_delta-v_settle;
    update baran_refund_evidence_contract.club_accounts
       set recovery_due_points=recovery_due_points-v_settle,
           available_points=available_points+v_available_add,
           lifetime_earned_points=lifetime_earned_points+v_lifetime_delta
     where user_id=v_snapshot.user_id;
    insert into baran_refund_evidence_contract.club_points_events
      (user_id,order_id,event_key,event_type,points_delta,reason)
    values(v_snapshot.user_id,v_correction.order_id,
      'correction:'||p_correction_id,'correction',v_delta,'confirmed_profit_increase');
    if v_settle>0 then
      insert into baran_refund_evidence_contract.club_recovery_due_events
        (user_id,event_key,event_type,points_delta,source_event_key)
      values(v_snapshot.user_id,'due:settle:correction:'||p_correction_id,
        'settled',-v_settle,'correction:'||p_correction_id);
    end if;
  end if;

  update baran_refund_evidence_contract.order_reward_snapshots
     set last_target_points=v_target,
         max_target_points_ever=greatest(max_target_points_ever,v_target)
   where order_id=v_correction.order_id;

  insert into baran_refund_evidence_contract.points_correction_applications
    (correction_id,order_id,target_points,delta_points)
  values(p_correction_id,v_correction.order_id,v_target,v_delta);

  select * into v_account from baran_refund_evidence_contract.club_accounts
   where user_id=v_snapshot.user_id;
  return jsonb_build_object('status','applied','target_points',v_target,
    'delta_points',v_delta,'available_points',v_account.available_points,
    'recovery_due_points',v_account.recovery_due_points);
end $$;

create function baran_refund_evidence_contract.apply_future_earning(
  p_user_id uuid,p_event_key text,p_earned_points numeric
) returns jsonb language plpgsql as $$
declare v_account baran_refund_evidence_contract.club_accounts%rowtype;
  v_settle numeric(20,6); v_available numeric(20,6);
  v_existing baran_refund_evidence_contract.club_points_events%rowtype;
begin
  if p_earned_points is null or p_earned_points<=0 then
    raise exception 'future earned points must be positive';
  end if;
  insert into baran_refund_evidence_contract.club_accounts(user_id)
    values(p_user_id) on conflict(user_id) do nothing;
  select * into v_account from baran_refund_evidence_contract.club_accounts
   where user_id=p_user_id for update;
  select * into v_existing from baran_refund_evidence_contract.club_points_events
   where event_key=p_event_key;
  if found then
    if v_existing.user_id<>p_user_id or v_existing.points_delta<>p_earned_points
       or v_existing.event_type<>'future_earn' then
      raise exception 'future earning idempotency payload mismatch';
    end if;
    return jsonb_build_object('status','replayed',
      'available_points',v_account.available_points,
      'recovery_due_points',v_account.recovery_due_points);
  end if;
  v_settle:=least(v_account.recovery_due_points,p_earned_points);
  v_available:=p_earned_points-v_settle;
  update baran_refund_evidence_contract.club_accounts
     set recovery_due_points=recovery_due_points-v_settle,
         available_points=available_points+v_available,
         lifetime_earned_points=lifetime_earned_points+p_earned_points
   where user_id=p_user_id;
  insert into baran_refund_evidence_contract.club_points_events
    (user_id,event_key,event_type,points_delta,reason)
  values(p_user_id,p_event_key,'future_earn',p_earned_points,'future_earning');
  if v_settle>0 then
    insert into baran_refund_evidence_contract.club_recovery_due_events
      (user_id,event_key,event_type,points_delta,source_event_key)
    values(p_user_id,'due:settle:'||p_event_key,'settled',-v_settle,p_event_key);
  end if;
  select * into v_account from baran_refund_evidence_contract.club_accounts
   where user_id=p_user_id;
  return jsonb_build_object('status','applied','settled_to_due',v_settle,
    'available_added',v_available,'available_points',v_account.available_points,
    'recovery_due_points',v_account.recovery_due_points);
end $$;

-- Existing completed/partial-refund evidence test has generated corrections for
-- order 101 in arrival order: refund 20, refund 15, then supplier recovery 25.
-- Original policy snapshot is intentionally retained across all corrections.
insert into baran_refund_evidence_contract.club_accounts
  (user_id,available_points,recovery_due_points,lifetime_earned_points)
values('a1900000-0000-4000-8000-000000000101',10,0,60);

insert into baran_refund_evidence_contract.order_reward_snapshots
  (order_id,user_id,original_profit_usd,original_reward_rate,points_per_usd,
   policy_version,pre_order_tier,last_target_points,max_target_points_ever)
values('a2900000-0000-4000-8000-000000000101',
 'a1900000-0000-4000-8000-000000000101',30,0.02,100,
 'fixture-policy-v1','Silver',60,60);

do $$
declare v jsonb; v_id bigint; n integer;
begin
  select correction_id into v_id
    from baran_refund_evidence_contract.profit_corrections
   where caused_by='wallet-event-101';
  v:=baran_refund_evidence_contract.apply_profit_correction_to_points(v_id);
  if v->>'delta_points'<>'-40.000000' or v->>'available_points'<>'0.000000'
     or v->>'recovery_due_points'<>'30.000000' then
    raise exception 'FAIL first point reversal/due state: %',v;
  end if;

  -- Exact replay of the same profit correction must not reverse points twice.
  v:=baran_refund_evidence_contract.apply_profit_correction_to_points(v_id);
  if v->>'status'<>'replayed' or v->>'recovery_due_points'<>'30.000000' then
    raise exception 'FAIL correction replay: %',v;
  end if;

  select correction_id into v_id
    from baran_refund_evidence_contract.profit_corrections
   where caused_by='wallet-event-102';
  v:=baran_refund_evidence_contract.apply_profit_correction_to_points(v_id);
  if v->>'delta_points'<>'-20.000000' or v->>'recovery_due_points'<>'50.000000' then
    raise exception 'FAIL second point reversal/due state: %',v;
  end if;

  select correction_id into v_id
    from baran_refund_evidence_contract.profit_corrections
   where caused_by='supplier-credit-101';
  v:=baran_refund_evidence_contract.apply_profit_correction_to_points(v_id);
  if v->>'delta_points'<>'40.000000' or v->>'recovery_due_points'<>'10.000000'
     or v->>'available_points'<>'0.000000' then
    raise exception 'FAIL positive correction should settle due first: %',v;
  end if;
  if (select lifetime_earned_points from baran_refund_evidence_contract.club_accounts
       where user_id='a1900000-0000-4000-8000-000000000101')<>60 then
    raise exception 'FAIL restoring previously earned points inflated lifetime earned';
  end if;

  -- A later independent supplier credit raises the target above the order's
  -- previous high-water mark: only the newly earned excess counts toward lifetime.
  v:=baran_refund_evidence_contract.record_supplier_recovery(
    'a2900000-0000-4000-8000-000000000101','HOMSCARD','HC-ORDER-101',
    'supplier-credit-102','idem-supplier-credit-102',25,
    'confirmed_supplier_credit','confirmed_final');
  select correction_id into v_id
    from baran_refund_evidence_contract.profit_corrections
   where caused_by='supplier-credit-102';
  v:=baran_refund_evidence_contract.apply_profit_correction_to_points(v_id);
  if v->>'delta_points'<>'50.000000' or v->>'recovery_due_points'<>'0.000000'
     or v->>'available_points'<>'40.000000' then
    raise exception 'FAIL new profit above prior reward high-water mark: %',v;
  end if;
  if (select lifetime_earned_points from baran_refund_evidence_contract.club_accounts
       where user_id='a1900000-0000-4000-8000-000000000101')<>90 then
    raise exception 'FAIL lifetime should increase only by 30 points above the previous 60-point high-water mark';
  end if;

  -- A future earning clears any remaining due first; only the remainder is spendable.
  v:=baran_refund_evidence_contract.apply_future_earning(
    'a1900000-0000-4000-8000-000000000101','future-earn-after-refund-101',15);
  if v->>'settled_to_due'<>'0.000000' or v->>'available_added'<>'15.000000'
     or v->>'recovery_due_points'<>'0.000000' or v->>'available_points'<>'55.000000' then
    raise exception 'FAIL future earning due settlement: %',v;
  end if;
  if (select lifetime_earned_points from baran_refund_evidence_contract.club_accounts
       where user_id='a1900000-0000-4000-8000-000000000101')<>105 then
    raise exception 'FAIL future earning did not increment lifetime by only the new 15 points';
  end if;

  -- Replayed future earning is idempotent; altered payload is rejected.
  v:=baran_refund_evidence_contract.apply_future_earning(
    'a1900000-0000-4000-8000-000000000101','future-earn-after-refund-101',15);
  if v->>'status'<>'replayed' or v->>'available_points'<>'55.000000' then
    raise exception 'FAIL future earning replay: %',v;
  end if;
  begin
    perform baran_refund_evidence_contract.apply_future_earning(
      'a1900000-0000-4000-8000-000000000101','future-earn-after-refund-101',16);
    raise exception 'FAIL altered future earning replay accepted';
  exception when raise_exception then
    if sqlerrm='FAIL altered future earning replay accepted' then raise; end if;
    if sqlerrm<>'future earning idempotency payload mismatch' then raise; end if;
  end;

  select count(*) into n from baran_refund_evidence_contract.points_correction_applications;
  if n<>3 then raise exception 'FAIL expected 3 applied point corrections, got %',n; end if;
  select count(*) into n from baran_refund_evidence_contract.club_recovery_due_events;
  if n<>4 then raise exception 'FAIL expected create/create/settle/settle due events, got %',n; end if;
  select count(*) into n from baran_refund_evidence_contract.club_points_events
   where event_type='correction';
  if n<>3 then raise exception 'FAIL expected 3 append-only correction point events, got %',n; end if;

  -- Append-only protections apply to both points and recovery-due history.
  begin
    update baran_refund_evidence_contract.club_points_events set points_delta=0
     where event_key='correction:'||(
       select correction_id::text from baran_refund_evidence_contract.points_correction_applications
       order by correction_id limit 1);
    raise exception 'FAIL point event was mutable';
  exception when raise_exception then
    if sqlerrm='FAIL point event was mutable' then raise; end if;
    if sqlerrm<>'club points/recovery history is append-only' then raise; end if;
  end;
end $$;

select 'BARAN refund profit-to-points/recovery-due correction model: PASS (isolated contract model only)' as result;
