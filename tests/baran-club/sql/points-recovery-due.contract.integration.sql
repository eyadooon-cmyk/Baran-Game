-- BARAN CLUB points recovery-due contract model.
-- Disposable PostgreSQL test only: this is NOT the application schema or production RPC implementation.
\set ON_ERROR_STOP on

create schema baran_club_recovery_contract;

create table baran_club_recovery_contract.accounts (
  user_id uuid primary key,
  available_points numeric(20,6) not null default 0 check (available_points >= 0),
  recovery_due_points numeric(20,6) not null default 0 check (recovery_due_points >= 0),
  lifetime_earned_points numeric(20,6) not null default 0 check (lifetime_earned_points >= 0)
);

create table baran_club_recovery_contract.earnings (
  id uuid primary key,
  user_id uuid not null references baran_club_recovery_contract.accounts(user_id),
  points numeric(20,6) not null check (points > 0)
);

create table baran_club_recovery_contract.events (
  id bigint generated always as identity primary key,
  user_id uuid not null references baran_club_recovery_contract.accounts(user_id),
  event_key text not null unique,
  event_type text not null check (event_type in ('earn','reversal','recovery_settlement')),
  points_delta numeric(20,6) not null check (points_delta <> 0),
  earning_id uuid references baran_club_recovery_contract.earnings(id),
  created_at timestamptz not null default now()
);

create table baran_club_recovery_contract.recovery_due_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references baran_club_recovery_contract.accounts(user_id),
  event_key text not null unique,
  event_type text not null check (event_type in ('created','settled')),
  points_delta numeric(20,6) not null check (points_delta <> 0),
  source_event_key text not null,
  created_at timestamptz not null default now()
);

create function baran_club_recovery_contract.reject_history_mutation()
returns trigger language plpgsql as $$
begin
  raise exception 'contract history is append-only';
end $$;

create trigger events_append_only before update or delete
on baran_club_recovery_contract.events
for each row execute function baran_club_recovery_contract.reject_history_mutation();

create trigger due_events_append_only before update or delete
on baran_club_recovery_contract.recovery_due_events
for each row execute function baran_club_recovery_contract.reject_history_mutation();

-- Fault injection used only by the rollback-atomicity contract test below.
create function baran_club_recovery_contract.inject_due_insert_failure()
returns trigger language plpgsql as $inject$
begin
  if new.event_key='due:create:refund:rollback-test' then
    raise exception 'injected recovery-due ledger failure';
  end if;
  return new;
end $inject$;

create trigger inject_due_insert_failure
before insert on baran_club_recovery_contract.recovery_due_events
for each row execute function baran_club_recovery_contract.inject_due_insert_failure();

create function baran_club_recovery_contract.reverse_earning(
  p_user_id uuid, p_earning_id uuid, p_event_key text, p_points numeric
) returns jsonb language plpgsql as $$
declare
  v_earning baran_club_recovery_contract.earnings%rowtype;
  v_existing baran_club_recovery_contract.events%rowtype;
  v_available numeric(20,6);
  v_due numeric(20,6);
  v_reversed numeric(20,6);
  v_take numeric(20,6);
  v_due_add numeric(20,6);
begin
  if p_points is null or p_points <= 0 or coalesce(length(btrim(p_event_key)),0)<3 then
    raise exception 'invalid reversal input';
  end if;
  perform 1 from baran_club_recovery_contract.accounts
   where user_id=p_user_id for update;
  if not found then raise exception 'account missing'; end if;

  select * into v_earning from baran_club_recovery_contract.earnings
   where id=p_earning_id and user_id=p_user_id for update;
  if not found then raise exception 'earning ownership mismatch'; end if;

  select * into v_existing from baran_club_recovery_contract.events where event_key=p_event_key;
  if found then
    if v_existing.user_id<>p_user_id or v_existing.event_type<>'reversal'
       or v_existing.points_delta<>-p_points or v_existing.earning_id<>p_earning_id then
      raise exception 'idempotency key payload mismatch';
    end if;
    return jsonb_build_object('status','already_processed');
  end if;

  select coalesce(sum(-points_delta),0) into v_reversed
    from baran_club_recovery_contract.events
   where earning_id=p_earning_id and event_type='reversal';
  if v_reversed+p_points>v_earning.points then raise exception 'reversal exceeds original earning'; end if;

  select available_points,recovery_due_points into v_available,v_due
    from baran_club_recovery_contract.accounts where user_id=p_user_id;
  v_take:=least(v_available,p_points);
  v_due_add:=p_points-v_take;

  insert into baran_club_recovery_contract.events(user_id,event_key,event_type,points_delta,earning_id)
  values(p_user_id,p_event_key,'reversal',-p_points,p_earning_id);

  update baran_club_recovery_contract.accounts
     set available_points=available_points-v_take,
         recovery_due_points=recovery_due_points+v_due_add
   where user_id=p_user_id;

  if v_due_add>0 then
    insert into baran_club_recovery_contract.recovery_due_events
      (user_id,event_key,event_type,points_delta,source_event_key)
    values(p_user_id,'due:create:'||p_event_key,'created',v_due_add,p_event_key);
  end if;
  return jsonb_build_object('status','reversed','points_removed',v_take,'recovery_due_added',v_due_add);
end $$;

create function baran_club_recovery_contract.earn_points(
  p_user_id uuid,p_event_key text,p_points numeric
) returns jsonb language plpgsql as $$
declare v_due numeric(20,6); v_settle numeric(20,6); v_available numeric(20,6);
  v_existing baran_club_recovery_contract.events%rowtype;
begin
  if p_points is null or p_points<=0 or coalesce(length(btrim(p_event_key)),0)<3 then
    raise exception 'invalid earning input';
  end if;
  perform 1 from baran_club_recovery_contract.accounts where user_id=p_user_id for update;
  if not found then raise exception 'account missing'; end if;
  select * into v_existing from baran_club_recovery_contract.events where event_key=p_event_key;
  if found then
    if v_existing.user_id<>p_user_id or v_existing.event_type<>'earn'
       or v_existing.points_delta<>p_points then
      raise exception 'idempotency key payload mismatch';
    end if;
    return jsonb_build_object('status','already_processed');
  end if;
  select recovery_due_points into v_due from baran_club_recovery_contract.accounts where user_id=p_user_id;
  v_settle:=least(v_due,p_points);
  v_available:=p_points-v_settle;
  insert into baran_club_recovery_contract.events(user_id,event_key,event_type,points_delta)
  values(p_user_id,p_event_key,'earn',p_points);
  update baran_club_recovery_contract.accounts
     set recovery_due_points=recovery_due_points-v_settle,
         available_points=available_points+v_available,
         lifetime_earned_points=lifetime_earned_points+p_points
   where user_id=p_user_id;
  if v_settle>0 then
    insert into baran_club_recovery_contract.recovery_due_events
      (user_id,event_key,event_type,points_delta,source_event_key)
    values(p_user_id,'due:settle:'||p_event_key,'settled',-v_settle,p_event_key);
    insert into baran_club_recovery_contract.events(user_id,event_key,event_type,points_delta)
    values(p_user_id,'settlement:'||p_event_key,'recovery_settlement',-v_settle);
  end if;
  return jsonb_build_object('status','earned','points_earned',p_points,
    'points_to_recovery',v_settle,'points_available',v_available);
end $$;

create function baran_club_recovery_contract.assert_redeemable(p_user_id uuid)
returns void language plpgsql as $$
declare v_due numeric(20,6);
begin
  select recovery_due_points into v_due
    from baran_club_recovery_contract.accounts where user_id=p_user_id for update;
  if not found then raise exception 'account missing'; end if;
  if v_due>0 then raise exception 'redemption blocked while recovery due remains'; end if;
end $$;

insert into baran_club_recovery_contract.accounts(user_id,available_points)
values('00000000-0000-0000-0000-000000000001',45);
insert into baran_club_recovery_contract.earnings(id,user_id,points)
values('10000000-0000-0000-0000-000000000001',
       '00000000-0000-0000-0000-000000000001',120);

do $$
declare v jsonb; v_available numeric; v_due numeric; v_count integer;
begin
  -- Partial reversal: remove all 45 spendable points and carry the remaining 75 as due.
  v:=baran_club_recovery_contract.reverse_earning(
    '00000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000001','refund:partial-1',120);
  if v->>'status'<>'reversed' or (v->>'points_removed')::numeric<>45
     or (v->>'recovery_due_added')::numeric<>75 then
    raise exception 'FAIL: partial reversal result %',v;
  end if;
  select available_points,recovery_due_points into v_available,v_due
    from baran_club_recovery_contract.accounts
   where user_id='00000000-0000-0000-0000-000000000001';
  if v_available<>0 or v_due<>75 then raise exception 'FAIL: partial reversal projection %, %',v_available,v_due; end if;

  -- Redemption remains blocked until the recovery due is fully settled.
  begin
    perform baran_club_recovery_contract.assert_redeemable('00000000-0000-0000-0000-000000000001');
    raise exception 'FAIL: redemption passed with outstanding recovery due';
  exception when raise_exception then
    if sqlerrm='FAIL: redemption passed with outstanding recovery due' then raise; end if;
  end;

  -- Duplicate event replay must not debit points or create another due amount.
  v:=baran_club_recovery_contract.reverse_earning(
    '00000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000001','refund:partial-1',120);
  if v->>'status'<>'already_processed' then raise exception 'FAIL: reversal replay %',v; end if;

  -- Reusing the same key with a different amount or operation must fail closed.
  begin
    perform baran_club_recovery_contract.reverse_earning(
      '00000000-0000-0000-0000-000000000001',
      '10000000-0000-0000-0000-000000000001','refund:partial-1',119);
    raise exception 'FAIL: idempotency key accepted changed reversal amount';
  exception when raise_exception then
    if sqlerrm='FAIL: idempotency key accepted changed reversal amount' then raise; end if;
    if sqlerrm<>'idempotency key payload mismatch' then raise; end if;
  end;
  begin
    perform baran_club_recovery_contract.earn_points(
      '00000000-0000-0000-0000-000000000001','refund:partial-1',120);
    raise exception 'FAIL: reversal key accepted as earning key';
  exception when raise_exception then
    if sqlerrm='FAIL: reversal key accepted as earning key' then raise; end if;
    if sqlerrm<>'idempotency key payload mismatch' then raise; end if;
  end;

  -- A later earning of 30 is fully applied to recovery due, not made spendable.
  v:=baran_club_recovery_contract.earn_points(
    '00000000-0000-0000-0000-000000000001','earn:later-30',30);
  if (v->>'points_to_recovery')::numeric<>30 or (v->>'points_available')::numeric<>0 then
    raise exception 'FAIL: first recovery settlement %',v;
  end if;
  select available_points,recovery_due_points into v_available,v_due
    from baran_club_recovery_contract.accounts
   where user_id='00000000-0000-0000-0000-000000000001';
  if v_available<>0 or v_due<>45 then raise exception 'FAIL: after first settlement %, %',v_available,v_due; end if;

  -- A later earning of 60 settles the remaining 45 and releases only 15 as spendable.
  v:=baran_club_recovery_contract.earn_points(
    '00000000-0000-0000-0000-000000000001','earn:later-60',60);
  if (v->>'points_to_recovery')::numeric<>45 or (v->>'points_available')::numeric<>15 then
    raise exception 'FAIL: final recovery settlement %',v;
  end if;
  perform baran_club_recovery_contract.assert_redeemable('00000000-0000-0000-0000-000000000001');
  select available_points,recovery_due_points into v_available,v_due
    from baran_club_recovery_contract.accounts
   where user_id='00000000-0000-0000-0000-000000000001';
  if v_available<>15 or v_due<>0 then raise exception 'FAIL: final projection %, %',v_available,v_due; end if;

  -- Event histories are append-only and all due movements reconcile to the account projection.
  begin
    update baran_club_recovery_contract.recovery_due_events set points_delta=0;
    raise exception 'FAIL: due history update was accepted';
  exception when raise_exception then
    if sqlerrm='FAIL: due history update was accepted' then raise; end if;
  end;
  select count(*) into v_count from baran_club_recovery_contract.recovery_due_events;
  if v_count<>3 then raise exception 'FAIL: expected create + two settlements, got %',v_count; end if;

  -- A different reversal key cannot exceed the original earning, even after the first reversal.
  begin
    perform baran_club_recovery_contract.reverse_earning(
      '00000000-0000-0000-0000-000000000001',
      '10000000-0000-0000-0000-000000000001','refund:over',0.01);
    raise exception 'FAIL: over-reversal was accepted';
  exception when raise_exception then
    if sqlerrm='FAIL: over-reversal was accepted' then raise; end if;
  end;
end $$;

-- Mid-operation failure must roll back the reversal event and account projection atomically.
insert into baran_club_recovery_contract.accounts(user_id,available_points)
values('00000000-0000-0000-0000-000000000002',10);
insert into baran_club_recovery_contract.earnings(id,user_id,points)
values('10000000-0000-0000-0000-000000000002',
       '00000000-0000-0000-0000-000000000002',20);

do $$
declare v_available numeric; v_due numeric; v_events integer; v_due_events integer;
begin
  begin
    perform baran_club_recovery_contract.reverse_earning(
      '00000000-0000-0000-0000-000000000002',
      '10000000-0000-0000-0000-000000000002','refund:rollback-test',20);
    raise exception 'FAIL: injected failure did not abort reversal';
  exception when raise_exception then
    if sqlerrm='FAIL: injected failure did not abort reversal' then raise; end if;
    if sqlerrm<>'injected recovery-due ledger failure' then raise; end if;
  end;

  select available_points,recovery_due_points into v_available,v_due
    from baran_club_recovery_contract.accounts
   where user_id='00000000-0000-0000-0000-000000000002';
  select count(*) into v_events from baran_club_recovery_contract.events
   where event_key='refund:rollback-test';
  select count(*) into v_due_events from baran_club_recovery_contract.recovery_due_events
   where source_event_key='refund:rollback-test';

  if v_available<>10 or v_due<>0 or v_events<>0 or v_due_events<>0 then
    raise exception 'FAIL: rollback was not atomic; available %, due %, events %, due events %',
      v_available,v_due,v_events,v_due_events;
  end if;
end $$;

select 'BARAN CLUB points recovery-due contract model: PASS' as result;
