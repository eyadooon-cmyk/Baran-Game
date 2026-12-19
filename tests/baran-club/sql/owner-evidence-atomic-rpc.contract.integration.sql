\set ON_ERROR_STOP on
-- Disposable PostgreSQL fixture for the atomic owner-evidence read contract.
-- This is intentionally synthetic: it is not a production migration or RPC.
create role baran_atomic_evidence_owner nologin;
create schema baran_atomic_evidence;
grant usage, create on schema baran_atomic_evidence to baran_atomic_evidence_owner;

create table baran_atomic_evidence.events (
  event_id bigint generated always as identity primary key,
  order_id uuid not null,
  event_reference text not null,
  order_reference text not null,
  supplier text not null,
  attempt_reference text not null,
  provider_order_id text not null,
  provider_status text not null check (provider_status in ('cancelled','rejected','pending','unclassified')),
  provider_price_usd numeric(20,8) not null check (provider_price_usd > 0),
  provider_currency text not null check (length(provider_currency)=3 and provider_currency=upper(provider_currency) and provider_currency ~ '^[A-Z][A-Z][A-Z]'),
  evidence_fingerprint text not null,
  received_at timestamptz not null,
  recorded_at timestamptz not null,
  evidence_classification text not null,
  assurance_note text not null,
  raw_response jsonb,
  player_id text
);
create table baran_atomic_evidence.audit (
  audit_id bigint generated always as identity primary key,
  actor_id uuid not null,
  request_id uuid not null,
  case_reference text not null,
  order_id uuid not null,
  result_kind text not null check (result_kind in ('success','zero_rows','rate_limited','failed')),
  event_count integer not null check (event_count >= 0),
  created_at timestamptz not null default now(),
  unique(actor_id, request_id)
);
create table baran_atomic_evidence.rate_state (
  actor_id uuid primary key,
  window_started_at timestamptz not null,
  request_count integer not null check (request_count >= 0)
);

alter table baran_atomic_evidence.events enable row level security;
alter table baran_atomic_evidence.events force row level security;
alter table baran_atomic_evidence.audit enable row level security;
alter table baran_atomic_evidence.audit force row level security;
alter table baran_atomic_evidence.rate_state enable row level security;
alter table baran_atomic_evidence.rate_state force row level security;

grant select on baran_atomic_evidence.events to baran_atomic_evidence_owner;
grant insert on baran_atomic_evidence.audit to baran_atomic_evidence_owner;
grant select,insert,update on baran_atomic_evidence.rate_state to baran_atomic_evidence_owner;
grant usage on sequence baran_atomic_evidence.events_event_id_seq,
                         baran_atomic_evidence.audit_audit_id_seq
to baran_atomic_evidence_owner;
create policy atomic_events_read on baran_atomic_evidence.events
  for select to baran_atomic_evidence_owner using (true);
create policy atomic_audit_insert on baran_atomic_evidence.audit
  for insert to baran_atomic_evidence_owner with check (true);
create policy atomic_rate_all on baran_atomic_evidence.rate_state
  for all to baran_atomic_evidence_owner using (true) with check (true);

insert into baran_atomic_evidence.events(
  order_id,event_reference,order_reference,supplier,attempt_reference,provider_order_id,
  provider_status,provider_price_usd,provider_currency,evidence_fingerprint,
  received_at,recorded_at,evidence_classification,assurance_note,raw_response,player_id
) values (
  'd1000000-0000-4000-8000-000000000001','event-mask-01','order-mask-01','homscard',
  'attempt-mask-01','HC-ATOMIC-1','cancelled',4.25000000,'USD','sha256:fixture',
  '2026-12-19T10:00:00Z','2026-12-19T10:00:01Z',
  'provider_cancelled_order_return_signal',
  'Authenticated HTTPS response; provider signature not documented',
  '{"api_token":"must-not-leak","raw":"private"}','PLAYER-SECRET'
);

create function baran_atomic_evidence.fail_audit_for_test()
returns trigger language plpgsql
set search_path=pg_catalog
as $test$
begin
  if new.case_reference='CASE-AUDIT-FAIL' then
    raise exception 'synthetic audit storage failure';
  end if;
  return new;
end
$test$;
create trigger atomic_audit_failure_fixture
before insert on baran_atomic_evidence.audit
for each row execute function baran_atomic_evidence.fail_audit_for_test();

create function baran_atomic_evidence.read_owner_evidence(
  p_actor_id uuid,
  p_case_reference text,
  p_order_id uuid,
  p_request_id uuid,
  p_force_read_failure boolean default false
) returns table(outcome text,audit_persisted boolean,event_count integer,events jsonb)
language plpgsql security definer
set search_path=pg_catalog,baran_atomic_evidence
as $atomic$
declare
  v_count integer := 0;
  v_events jsonb := '[]'::jsonb;
  v_outcome text;
  v_window timestamptz;
  v_requests integer;
  v_now timestamptz := clock_timestamp();
begin
  if current_setting('request.jwt.claim.role',true) is distinct from 'service_role' then
    raise exception 'trusted server role required';
  end if;
  if p_actor_id is distinct from '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid
     or p_order_id is null or p_request_id is null
     or coalesce(length(btrim(p_case_reference)),0) not between 1 and 100 then
    raise exception 'verified owner and bounded read scope required';
  end if;

  -- Test-only rate policy: 3 calls per 60 seconds. Production thresholds remain undecided.
  perform pg_advisory_xact_lock(hashtextextended(p_actor_id::text,0));
  insert into baran_atomic_evidence.rate_state(actor_id,window_started_at,request_count)
  values(p_actor_id,v_now,0)
  on conflict(actor_id) do nothing;
  select window_started_at,request_count into v_window,v_requests
  from baran_atomic_evidence.rate_state where actor_id=p_actor_id for update;
  if v_now >= v_window + interval '60 seconds' then
    update baran_atomic_evidence.rate_state
       set window_started_at=v_now,request_count=0 where actor_id=p_actor_id;
    v_requests := 0;
  end if;
  v_requests := v_requests + 1;
  update baran_atomic_evidence.rate_state
     set request_count=v_requests where actor_id=p_actor_id;

  if v_requests > 3 then
    v_outcome := 'rate_limited';
  else
    begin
      if p_force_read_failure then
        raise exception 'synthetic evidence query failure';
      end if;
      select count(*),
             coalesce(jsonb_agg(jsonb_build_object(
               'event_reference',e.event_reference,
               'order_reference',e.order_reference,
               'supplier',e.supplier,
               'attempt_reference',e.attempt_reference,
               'provider_order_reference',e.provider_order_id,
               'provider_status',e.provider_status,
               'provider_amount',to_char(e.provider_price_usd,'FM999999999999990.00000000'),
               'provider_currency',e.provider_currency,
               'evidence_fingerprint',e.evidence_fingerprint,
               'received_at',e.received_at,
               'recorded_at',e.recorded_at,
               'evidence_classification',e.evidence_classification,
               'assurance_note',e.assurance_note
             ) order by e.event_id),'[]'::jsonb)
        into v_count,v_events
      from baran_atomic_evidence.events e where e.order_id=p_order_id;
      v_outcome := case when v_count=0 then 'zero_rows' else 'success' end;
    exception when others then
      v_count := 0;
      v_events := '[]'::jsonb;
      v_outcome := 'failed';
    end;
  end if;

  -- The audit insert is outside the read exception block but inside this same transaction.
  -- If it fails, PostgreSQL aborts the statement and returns no evidence/result row.
  insert into baran_atomic_evidence.audit
    (actor_id,request_id,case_reference,order_id,result_kind,event_count)
  values(p_actor_id,p_request_id,p_case_reference,p_order_id,v_outcome,v_count);

  return query select v_outcome,true,v_count,v_events;
end
$atomic$;

alter function baran_atomic_evidence.read_owner_evidence(uuid,text,uuid,uuid,boolean)
  owner to baran_atomic_evidence_owner;
revoke create on schema baran_atomic_evidence from baran_atomic_evidence_owner;
revoke all on schema baran_atomic_evidence from public,anon,authenticated,service_role;
revoke all on all tables in schema baran_atomic_evidence from public,anon,authenticated,service_role;
revoke all on all sequences in schema baran_atomic_evidence from public,anon,authenticated,service_role;
revoke all on function baran_atomic_evidence.read_owner_evidence(uuid,text,uuid,uuid,boolean)
  from public,anon,authenticated,service_role;
grant usage on schema baran_atomic_evidence to service_role;
grant execute on function baran_atomic_evidence.read_owner_evidence(uuid,text,uuid,uuid,boolean)
  to service_role;

set role service_role;
select set_config('request.jwt.claim.role','service_role',false);
do $assert$
declare r record;
begin
  select * into r from baran_atomic_evidence.read_owner_evidence(
    '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-SUCCESS',
    'd1000000-0000-4000-8000-000000000001',
    'e1000000-0000-4000-8000-000000000001');
  if r.outcome<>'success' or not r.audit_persisted or r.event_count<>1
     or jsonb_array_length(r.events)<>1
     or not (r.events->0 ? 'provider_amount')
     or (r.events->0 ? 'raw_response')
     or (r.events->0 ? 'player_id')
     or (r.events->0 ? 'api_token') then
    raise exception 'FAIL success read projection was not allowlisted and atomically audited';
  end if;

  select * into r from baran_atomic_evidence.read_owner_evidence(
    '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-ZERO',
    'd1000000-0000-4000-8000-000000000099',
    'e1000000-0000-4000-8000-000000000002');
  if r.outcome<>'zero_rows' or not r.audit_persisted or r.event_count<>0 or r.events<>'[]'::jsonb then
    raise exception 'FAIL zero-row read was not atomically audited';
  end if;

  select * into r from baran_atomic_evidence.read_owner_evidence(
    '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-READ-FAIL',
    'd1000000-0000-4000-8000-000000000001',
    'e1000000-0000-4000-8000-000000000003',true);
  if r.outcome<>'failed' or not r.audit_persisted or r.event_count<>0 or r.events<>'[]'::jsonb then
    raise exception 'FAIL read error was not safely audited';
  end if;

  select * into r from baran_atomic_evidence.read_owner_evidence(
    '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-RATE-LIMIT',
    'd1000000-0000-4000-8000-000000000001',
    'e1000000-0000-4000-8000-000000000004');
  if r.outcome<>'rate_limited' or not r.audit_persisted or r.event_count<>0 or r.events<>'[]'::jsonb then
    raise exception 'FAIL rate-limited request returned evidence or missed audit';
  end if;

  -- Reusing an actor/request UUID is rejected by the unique audit key; retries need a new UUID.
  begin
    perform * from baran_atomic_evidence.read_owner_evidence(
      '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-DUPLICATE-REQUEST',
      'd1000000-0000-4000-8000-000000000001',
      'e1000000-0000-4000-8000-000000000001');
    raise exception 'FAIL duplicate request ID unexpectedly returned a result';
  exception when unique_violation then null;
  end;

  begin
    perform * from baran_atomic_evidence.read_owner_evidence(
      '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-AUDIT-FAIL',
      'd1000000-0000-4000-8000-000000000001',
      'e1000000-0000-4000-8000-000000000005');
    raise exception 'FAIL audit failure unexpectedly returned a result';
  exception when raise_exception then
    if sqlerrm='FAIL audit failure unexpectedly returned a result' then raise; end if;
    if sqlerrm<>'synthetic audit storage failure' then raise; end if;
  end;
end
$assert$;
reset role;

-- Verify the durable outcomes and audit-failure rollback as the disposable DB owner.
do $assert$
declare n integer;
begin
  select count(*) into n from baran_atomic_evidence.audit;
  if n<>4 then raise exception 'FAIL expected four committed audit events, got %',n; end if;
  if exists(select 1 from baran_atomic_evidence.audit where case_reference='CASE-AUDIT-FAIL') then
    raise exception 'FAIL failed audit unexpectedly persisted';
  end if;
  if exists(select 1 from baran_atomic_evidence.audit where request_id='e1000000-0000-4000-8000-000000000005') then
    raise exception 'FAIL failed audit request left a partial record';
  end if;
end
$assert$;

-- Untrusted roles cannot call the function or inspect the private tables.
set role authenticated;
select set_config('request.jwt.claim.role','authenticated',false);
do $assert$
begin
  begin
    perform * from baran_atomic_evidence.read_owner_evidence(
      '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-DENIED',
      'd1000000-0000-4000-8000-000000000001',
      'e1000000-0000-4000-8000-000000000006');
    raise exception 'FAIL authenticated role unexpectedly invoked RPC';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from baran_atomic_evidence.events;
    raise exception 'FAIL authenticated role unexpectedly read evidence';
  exception when insufficient_privilege then null;
  end;
end
$assert$;
reset role;

select 'PASS isolated atomic owner-evidence RPC transaction contract' as result;
),
  evidence_fingerprint text not null,
  received_at timestamptz not null,
  recorded_at timestamptz not null,
  evidence_classification text not null,
  assurance_note text not null,
  raw_response jsonb,
  player_id text
);
create table baran_atomic_evidence.audit (
  audit_id bigint generated always as identity primary key,
  actor_id uuid not null,
  request_id uuid not null,
  case_reference text not null,
  order_id uuid not null,
  outcome text not null check (outcome in ('success','zero_rows','rate_limited','failed')),
  event_count integer not null check (event_count >= 0),
  created_at timestamptz not null default now(),
  unique(actor_id, request_id)
);
create table baran_atomic_evidence.rate_state (
  actor_id uuid primary key,
  window_started_at timestamptz not null,
  request_count integer not null check (request_count >= 0)
);

alter table baran_atomic_evidence.events enable row level security;
alter table baran_atomic_evidence.events force row level security;
alter table baran_atomic_evidence.audit enable row level security;
alter table baran_atomic_evidence.audit force row level security;
alter table baran_atomic_evidence.rate_state enable row level security;
alter table baran_atomic_evidence.rate_state force row level security;

grant select on baran_atomic_evidence.events to baran_atomic_evidence_owner;
grant insert on baran_atomic_evidence.audit to baran_atomic_evidence_owner;
grant select,insert,update on baran_atomic_evidence.rate_state to baran_atomic_evidence_owner;
grant usage on sequence baran_atomic_evidence.events_event_id_seq,
                         baran_atomic_evidence.audit_audit_id_seq
to baran_atomic_evidence_owner;
create policy atomic_events_read on baran_atomic_evidence.events
  for select to baran_atomic_evidence_owner using (true);
create policy atomic_audit_insert on baran_atomic_evidence.audit
  for insert to baran_atomic_evidence_owner with check (true);
create policy atomic_rate_all on baran_atomic_evidence.rate_state
  for all to baran_atomic_evidence_owner using (true) with check (true);

insert into baran_atomic_evidence.events(order_id,provider_order_id,provider_price_usd)
values ('d1000000-0000-4000-8000-000000000001','HC-ATOMIC-1',4.25000000);

create function baran_atomic_evidence.fail_audit_for_test()
returns trigger language plpgsql
set search_path=pg_catalog
as $test$
begin
  if new.case_reference='CASE-AUDIT-FAIL' then
    raise exception 'synthetic audit storage failure';
  end if;
  return new;
end
$test$;
create trigger atomic_audit_failure_fixture
before insert on baran_atomic_evidence.audit
for each row execute function baran_atomic_evidence.fail_audit_for_test();

create function baran_atomic_evidence.read_owner_evidence(
  p_actor_id uuid,
  p_case_reference text,
  p_order_id uuid,
  p_request_id uuid,
  p_force_read_failure boolean default false
) returns table(outcome text,audit_persisted boolean,event_count integer)
language plpgsql security definer
set search_path=pg_catalog,baran_atomic_evidence
as $atomic$
declare
  v_count integer := 0;
  v_outcome text;
  v_window timestamptz;
  v_requests integer;
  v_now timestamptz := clock_timestamp();
begin
  if current_setting('request.jwt.claim.role',true) is distinct from 'service_role' then
    raise exception 'trusted server role required';
  end if;
  if p_actor_id is distinct from '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid
     or p_order_id is null or p_request_id is null
     or coalesce(length(btrim(p_case_reference)),0) not between 1 and 100 then
    raise exception 'verified owner and bounded read scope required';
  end if;

  -- Test-only rate policy: 3 calls per 60 seconds. Production thresholds remain undecided.
  perform pg_advisory_xact_lock(hashtextextended(p_actor_id::text,0));
  insert into baran_atomic_evidence.rate_state(actor_id,window_started_at,request_count)
  values(p_actor_id,v_now,0)
  on conflict(actor_id) do nothing;
  select window_started_at,request_count into v_window,v_requests
  from baran_atomic_evidence.rate_state where actor_id=p_actor_id for update;
  if v_now >= v_window + interval '60 seconds' then
    update baran_atomic_evidence.rate_state
       set window_started_at=v_now,request_count=0 where actor_id=p_actor_id;
    v_requests := 0;
  end if;
  v_requests := v_requests + 1;
  update baran_atomic_evidence.rate_state
     set request_count=v_requests where actor_id=p_actor_id;

  if v_requests > 3 then
    v_outcome := 'rate_limited';
  else
    begin
      if p_force_read_failure then
        raise exception 'synthetic evidence query failure';
      end if;
      select count(*) into v_count
      from baran_atomic_evidence.events e where e.order_id=p_order_id;
      v_outcome := case when v_count=0 then 'zero_rows' else 'success' end;
    exception when others then
      v_count := 0;
      v_outcome := 'failed';
    end;
  end if;

  -- The audit insert is outside the read exception block but inside this same transaction.
  -- If it fails, PostgreSQL aborts the statement and returns no evidence/result row.
  insert into baran_atomic_evidence.audit
    (actor_id,request_id,case_reference,order_id,outcome,event_count)
  values(p_actor_id,p_request_id,p_case_reference,p_order_id,v_outcome,v_count);

  return query select v_outcome,true,v_count;
end
$atomic$;

alter function baran_atomic_evidence.read_owner_evidence(uuid,text,uuid,uuid,boolean)
  owner to baran_atomic_evidence_owner;
revoke create on schema baran_atomic_evidence from baran_atomic_evidence_owner;
revoke all on schema baran_atomic_evidence from public,anon,authenticated,service_role;
revoke all on all tables in schema baran_atomic_evidence from public,anon,authenticated,service_role;
revoke all on all sequences in schema baran_atomic_evidence from public,anon,authenticated,service_role;
revoke all on function baran_atomic_evidence.read_owner_evidence(uuid,text,uuid,uuid,boolean)
  from public,anon,authenticated,service_role;
grant usage on schema baran_atomic_evidence to service_role;
grant execute on function baran_atomic_evidence.read_owner_evidence(uuid,text,uuid,uuid,boolean)
  to service_role;

set role service_role;
select set_config('request.jwt.claim.role','service_role',false);
do $assert$
declare r record;
begin
  select * into r from baran_atomic_evidence.read_owner_evidence(
    '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-SUCCESS',
    'd1000000-0000-4000-8000-000000000001',
    'e1000000-0000-4000-8000-000000000001');
  if r.outcome<>'success' or not r.audit_persisted or r.event_count<>1 then
    raise exception 'FAIL success read was not atomically audited';
  end if;

  select * into r from baran_atomic_evidence.read_owner_evidence(
    '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-ZERO',
    'd1000000-0000-4000-8000-000000000099',
    'e1000000-0000-4000-8000-000000000002');
  if r.outcome<>'zero_rows' or not r.audit_persisted or r.event_count<>0 then
    raise exception 'FAIL zero-row read was not atomically audited';
  end if;

  select * into r from baran_atomic_evidence.read_owner_evidence(
    '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-READ-FAIL',
    'd1000000-0000-4000-8000-000000000001',
    'e1000000-0000-4000-8000-000000000003',true);
  if r.outcome<>'failed' or not r.audit_persisted or r.event_count<>0 then
    raise exception 'FAIL read error was not safely audited';
  end if;

  select * into r from baran_atomic_evidence.read_owner_evidence(
    '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-RATE-LIMIT',
    'd1000000-0000-4000-8000-000000000001',
    'e1000000-0000-4000-8000-000000000004');
  if r.outcome<>'rate_limited' or not r.audit_persisted or r.event_count<>0 then
    raise exception 'FAIL rate-limited request returned evidence or missed audit';
  end if;

  -- Reusing an actor/request UUID is rejected by the unique audit key; retries need a new UUID.
  begin
    perform * from baran_atomic_evidence.read_owner_evidence(
      '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-DUPLICATE-REQUEST',
      'd1000000-0000-4000-8000-000000000001',
      'e1000000-0000-4000-8000-000000000001');
    raise exception 'FAIL duplicate request ID unexpectedly returned a result';
  exception when unique_violation then null;
  end;

  begin
    perform * from baran_atomic_evidence.read_owner_evidence(
      '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-AUDIT-FAIL',
      'd1000000-0000-4000-8000-000000000001',
      'e1000000-0000-4000-8000-000000000005');
    raise exception 'FAIL audit failure unexpectedly returned a result';
  exception when raise_exception then
    if sqlerrm='FAIL audit failure unexpectedly returned a result' then raise; end if;
    if sqlerrm<>'synthetic audit storage failure' then raise; end if;
  end;
end
$assert$;
reset role;

-- Verify the durable outcomes and audit-failure rollback as the disposable DB owner.
do $assert$
declare n integer;
begin
  select count(*) into n from baran_atomic_evidence.audit;
  if n<>4 then raise exception 'FAIL expected four committed audit events, got %',n; end if;
  if exists(select 1 from baran_atomic_evidence.audit where case_reference='CASE-AUDIT-FAIL') then
    raise exception 'FAIL failed audit unexpectedly persisted';
  end if;
  if exists(select 1 from baran_atomic_evidence.audit where request_id='e1000000-0000-4000-8000-000000000005') then
    raise exception 'FAIL failed audit request left a partial record';
  end if;
end
$assert$;

-- Untrusted roles cannot call the function or inspect the private tables.
set role authenticated;
select set_config('request.jwt.claim.role','authenticated',false);
do $assert$
begin
  begin
    perform * from baran_atomic_evidence.read_owner_evidence(
      '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-DENIED',
      'd1000000-0000-4000-8000-000000000001',
      'e1000000-0000-4000-8000-000000000006');
    raise exception 'FAIL authenticated role unexpectedly invoked RPC';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from baran_atomic_evidence.events;
    raise exception 'FAIL authenticated role unexpectedly read evidence';
  exception when insufficient_privilege then null;
  end;
end
$assert$;
reset role;

select 'PASS isolated atomic owner-evidence RPC transaction contract' as result;
),
  evidence_fingerprint text not null,
  received_at timestamptz not null,
  recorded_at timestamptz not null,
  evidence_classification text not null,
  assurance_note text not null,
  raw_response jsonb,
  player_id text
);
create table baran_atomic_evidence.audit (
  audit_id bigint generated always as identity primary key,
  actor_id uuid not null,
  request_id uuid not null,
  case_reference text not null,
  order_id uuid not null,
  outcome text not null check (outcome in ('success','zero_rows','rate_limited','failed')),
  event_count integer not null check (event_count >= 0),
  created_at timestamptz not null default now(),
  unique(actor_id, request_id)
);
create table baran_atomic_evidence.rate_state (
  actor_id uuid primary key,
  window_started_at timestamptz not null,
  request_count integer not null check (request_count >= 0)
);

alter table baran_atomic_evidence.events enable row level security;
alter table baran_atomic_evidence.events force row level security;
alter table baran_atomic_evidence.audit enable row level security;
alter table baran_atomic_evidence.audit force row level security;
alter table baran_atomic_evidence.rate_state enable row level security;
alter table baran_atomic_evidence.rate_state force row level security;

grant select on baran_atomic_evidence.events to baran_atomic_evidence_owner;
grant insert on baran_atomic_evidence.audit to baran_atomic_evidence_owner;
grant select,insert,update on baran_atomic_evidence.rate_state to baran_atomic_evidence_owner;
grant usage on sequence baran_atomic_evidence.events_event_id_seq,
                         baran_atomic_evidence.audit_audit_id_seq
to baran_atomic_evidence_owner;
create policy atomic_events_read on baran_atomic_evidence.events
  for select to baran_atomic_evidence_owner using (true);
create policy atomic_audit_insert on baran_atomic_evidence.audit
  for insert to baran_atomic_evidence_owner with check (true);
create policy atomic_rate_all on baran_atomic_evidence.rate_state
  for all to baran_atomic_evidence_owner using (true) with check (true);

insert into baran_atomic_evidence.events(
  order_id,event_reference,order_reference,supplier,attempt_reference,provider_order_id,
  provider_status,provider_price_usd,provider_currency,evidence_fingerprint,
  received_at,recorded_at,evidence_classification,assurance_note,raw_response,player_id
) values (
  'd1000000-0000-4000-8000-000000000001','event-mask-01','order-mask-01','homscard',
  'attempt-mask-01','HC-ATOMIC-1','cancelled',4.25000000,'USD','sha256:fixture',
  '2026-12-19T10:00:00Z','2026-12-19T10:00:01Z',
  'provider_cancelled_order_return_signal',
  'Authenticated HTTPS response; provider signature not documented',
  '{"api_token":"must-not-leak","raw":"private"}','PLAYER-SECRET'
);

create function baran_atomic_evidence.fail_audit_for_test()
returns trigger language plpgsql
set search_path=pg_catalog
as $test$
begin
  if new.case_reference='CASE-AUDIT-FAIL' then
    raise exception 'synthetic audit storage failure';
  end if;
  return new;
end
$test$;
create trigger atomic_audit_failure_fixture
before insert on baran_atomic_evidence.audit
for each row execute function baran_atomic_evidence.fail_audit_for_test();

create function baran_atomic_evidence.read_owner_evidence(
  p_actor_id uuid,
  p_case_reference text,
  p_order_id uuid,
  p_request_id uuid,
  p_force_read_failure boolean default false
) returns table(outcome text,audit_persisted boolean,event_count integer,events jsonb)
language plpgsql security definer
set search_path=pg_catalog,baran_atomic_evidence
as $atomic$
declare
  v_count integer := 0;
  v_events jsonb := '[]'::jsonb;
  v_outcome text;
  v_window timestamptz;
  v_requests integer;
  v_now timestamptz := clock_timestamp();
begin
  if current_setting('request.jwt.claim.role',true) is distinct from 'service_role' then
    raise exception 'trusted server role required';
  end if;
  if p_actor_id is distinct from '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid
     or p_order_id is null or p_request_id is null
     or coalesce(length(btrim(p_case_reference)),0) not between 1 and 100 then
    raise exception 'verified owner and bounded read scope required';
  end if;

  -- Test-only rate policy: 3 calls per 60 seconds. Production thresholds remain undecided.
  perform pg_advisory_xact_lock(hashtextextended(p_actor_id::text,0));
  insert into baran_atomic_evidence.rate_state(actor_id,window_started_at,request_count)
  values(p_actor_id,v_now,0)
  on conflict(actor_id) do nothing;
  select window_started_at,request_count into v_window,v_requests
  from baran_atomic_evidence.rate_state where actor_id=p_actor_id for update;
  if v_now >= v_window + interval '60 seconds' then
    update baran_atomic_evidence.rate_state
       set window_started_at=v_now,request_count=0 where actor_id=p_actor_id;
    v_requests := 0;
  end if;
  v_requests := v_requests + 1;
  update baran_atomic_evidence.rate_state
     set request_count=v_requests where actor_id=p_actor_id;

  if v_requests > 3 then
    v_outcome := 'rate_limited';
  else
    begin
      if p_force_read_failure then
        raise exception 'synthetic evidence query failure';
      end if;
      select count(*),
             coalesce(jsonb_agg(jsonb_build_object(
               'event_reference',e.event_reference,
               'order_reference',e.order_reference,
               'supplier',e.supplier,
               'attempt_reference',e.attempt_reference,
               'provider_order_reference',e.provider_order_id,
               'provider_status',e.provider_status,
               'provider_amount',to_char(e.provider_price_usd,'FM999999999999990.00000000'),
               'provider_currency',e.provider_currency,
               'evidence_fingerprint',e.evidence_fingerprint,
               'received_at',e.received_at,
               'recorded_at',e.recorded_at,
               'evidence_classification',e.evidence_classification,
               'assurance_note',e.assurance_note
             ) order by e.event_id),'[]'::jsonb)
        into v_count,v_events
      from baran_atomic_evidence.events e where e.order_id=p_order_id;
      v_outcome := case when v_count=0 then 'zero_rows' else 'success' end;
    exception when others then
      v_count := 0;
      v_events := '[]'::jsonb;
      v_outcome := 'failed';
    end;
  end if;

  -- The audit insert is outside the read exception block but inside this same transaction.
  -- If it fails, PostgreSQL aborts the statement and returns no evidence/result row.
  insert into baran_atomic_evidence.audit
    (actor_id,request_id,case_reference,order_id,outcome,event_count)
  values(p_actor_id,p_request_id,p_case_reference,p_order_id,v_outcome,v_count);

  return query select v_outcome,true,v_count,v_events;
end
$atomic$;

alter function baran_atomic_evidence.read_owner_evidence(uuid,text,uuid,uuid,boolean)
  owner to baran_atomic_evidence_owner;
revoke create on schema baran_atomic_evidence from baran_atomic_evidence_owner;
revoke all on schema baran_atomic_evidence from public,anon,authenticated,service_role;
revoke all on all tables in schema baran_atomic_evidence from public,anon,authenticated,service_role;
revoke all on all sequences in schema baran_atomic_evidence from public,anon,authenticated,service_role;
revoke all on function baran_atomic_evidence.read_owner_evidence(uuid,text,uuid,uuid,boolean)
  from public,anon,authenticated,service_role;
grant usage on schema baran_atomic_evidence to service_role;
grant execute on function baran_atomic_evidence.read_owner_evidence(uuid,text,uuid,uuid,boolean)
  to service_role;

set role service_role;
select set_config('request.jwt.claim.role','service_role',false);
do $assert$
declare r record;
begin
  select * into r from baran_atomic_evidence.read_owner_evidence(
    '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-SUCCESS',
    'd1000000-0000-4000-8000-000000000001',
    'e1000000-0000-4000-8000-000000000001');
  if r.outcome<>'success' or not r.audit_persisted or r.event_count<>1
     or jsonb_array_length(r.events)<>1
     or not (r.events->0 ? 'provider_amount')
     or (r.events->0 ? 'raw_response')
     or (r.events->0 ? 'player_id')
     or (r.events->0 ? 'api_token') then
    raise exception 'FAIL success read projection was not allowlisted and atomically audited';
  end if;

  select * into r from baran_atomic_evidence.read_owner_evidence(
    '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-ZERO',
    'd1000000-0000-4000-8000-000000000099',
    'e1000000-0000-4000-8000-000000000002');
  if r.outcome<>'zero_rows' or not r.audit_persisted or r.event_count<>0 or r.events<>'[]'::jsonb then
    raise exception 'FAIL zero-row read was not atomically audited';
  end if;

  select * into r from baran_atomic_evidence.read_owner_evidence(
    '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-READ-FAIL',
    'd1000000-0000-4000-8000-000000000001',
    'e1000000-0000-4000-8000-000000000003',true);
  if r.outcome<>'failed' or not r.audit_persisted or r.event_count<>0 or r.events<>'[]'::jsonb then
    raise exception 'FAIL read error was not safely audited';
  end if;

  select * into r from baran_atomic_evidence.read_owner_evidence(
    '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-RATE-LIMIT',
    'd1000000-0000-4000-8000-000000000001',
    'e1000000-0000-4000-8000-000000000004');
  if r.outcome<>'rate_limited' or not r.audit_persisted or r.event_count<>0 or r.events<>'[]'::jsonb then
    raise exception 'FAIL rate-limited request returned evidence or missed audit';
  end if;

  -- Reusing an actor/request UUID is rejected by the unique audit key; retries need a new UUID.
  begin
    perform * from baran_atomic_evidence.read_owner_evidence(
      '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-DUPLICATE-REQUEST',
      'd1000000-0000-4000-8000-000000000001',
      'e1000000-0000-4000-8000-000000000001');
    raise exception 'FAIL duplicate request ID unexpectedly returned a result';
  exception when unique_violation then null;
  end;

  begin
    perform * from baran_atomic_evidence.read_owner_evidence(
      '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-AUDIT-FAIL',
      'd1000000-0000-4000-8000-000000000001',
      'e1000000-0000-4000-8000-000000000005');
    raise exception 'FAIL audit failure unexpectedly returned a result';
  exception when raise_exception then
    if sqlerrm='FAIL audit failure unexpectedly returned a result' then raise; end if;
    if sqlerrm<>'synthetic audit storage failure' then raise; end if;
  end;
end
$assert$;
reset role;

-- Verify the durable outcomes and audit-failure rollback as the disposable DB owner.
do $assert$
declare n integer;
begin
  select count(*) into n from baran_atomic_evidence.audit;
  if n<>4 then raise exception 'FAIL expected four committed audit events, got %',n; end if;
  if exists(select 1 from baran_atomic_evidence.audit where case_reference='CASE-AUDIT-FAIL') then
    raise exception 'FAIL failed audit unexpectedly persisted';
  end if;
  if exists(select 1 from baran_atomic_evidence.audit where request_id='e1000000-0000-4000-8000-000000000005') then
    raise exception 'FAIL failed audit request left a partial record';
  end if;
end
$assert$;

-- Untrusted roles cannot call the function or inspect the private tables.
set role authenticated;
select set_config('request.jwt.claim.role','authenticated',false);
do $assert$
begin
  begin
    perform * from baran_atomic_evidence.read_owner_evidence(
      '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-DENIED',
      'd1000000-0000-4000-8000-000000000001',
      'e1000000-0000-4000-8000-000000000006');
    raise exception 'FAIL authenticated role unexpectedly invoked RPC';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from baran_atomic_evidence.events;
    raise exception 'FAIL authenticated role unexpectedly read evidence';
  exception when insufficient_privilege then null;
  end;
end
$assert$;
reset role;

select 'PASS isolated atomic owner-evidence RPC transaction contract' as result;
),
  evidence_fingerprint text not null,
  received_at timestamptz not null,
  recorded_at timestamptz not null,
  evidence_classification text not null,
  assurance_note text not null,
  raw_response jsonb,
  player_id text
);
create table baran_atomic_evidence.audit (
  audit_id bigint generated always as identity primary key,
  actor_id uuid not null,
  request_id uuid not null,
  case_reference text not null,
  order_id uuid not null,
  outcome text not null check (outcome in ('success','zero_rows','rate_limited','failed')),
  event_count integer not null check (event_count >= 0),
  created_at timestamptz not null default now(),
  unique(actor_id, request_id)
);
create table baran_atomic_evidence.rate_state (
  actor_id uuid primary key,
  window_started_at timestamptz not null,
  request_count integer not null check (request_count >= 0)
);

alter table baran_atomic_evidence.events enable row level security;
alter table baran_atomic_evidence.events force row level security;
alter table baran_atomic_evidence.audit enable row level security;
alter table baran_atomic_evidence.audit force row level security;
alter table baran_atomic_evidence.rate_state enable row level security;
alter table baran_atomic_evidence.rate_state force row level security;

grant select on baran_atomic_evidence.events to baran_atomic_evidence_owner;
grant insert on baran_atomic_evidence.audit to baran_atomic_evidence_owner;
grant select,insert,update on baran_atomic_evidence.rate_state to baran_atomic_evidence_owner;
grant usage on sequence baran_atomic_evidence.events_event_id_seq,
                         baran_atomic_evidence.audit_audit_id_seq
to baran_atomic_evidence_owner;
create policy atomic_events_read on baran_atomic_evidence.events
  for select to baran_atomic_evidence_owner using (true);
create policy atomic_audit_insert on baran_atomic_evidence.audit
  for insert to baran_atomic_evidence_owner with check (true);
create policy atomic_rate_all on baran_atomic_evidence.rate_state
  for all to baran_atomic_evidence_owner using (true) with check (true);

insert into baran_atomic_evidence.events(order_id,provider_order_id,provider_price_usd)
values ('d1000000-0000-4000-8000-000000000001','HC-ATOMIC-1',4.25000000);

create function baran_atomic_evidence.fail_audit_for_test()
returns trigger language plpgsql
set search_path=pg_catalog
as $test$
begin
  if new.case_reference='CASE-AUDIT-FAIL' then
    raise exception 'synthetic audit storage failure';
  end if;
  return new;
end
$test$;
create trigger atomic_audit_failure_fixture
before insert on baran_atomic_evidence.audit
for each row execute function baran_atomic_evidence.fail_audit_for_test();

create function baran_atomic_evidence.read_owner_evidence(
  p_actor_id uuid,
  p_case_reference text,
  p_order_id uuid,
  p_request_id uuid,
  p_force_read_failure boolean default false
) returns table(outcome text,audit_persisted boolean,event_count integer)
language plpgsql security definer
set search_path=pg_catalog,baran_atomic_evidence
as $atomic$
declare
  v_count integer := 0;
  v_outcome text;
  v_window timestamptz;
  v_requests integer;
  v_now timestamptz := clock_timestamp();
begin
  if current_setting('request.jwt.claim.role',true) is distinct from 'service_role' then
    raise exception 'trusted server role required';
  end if;
  if p_actor_id is distinct from '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid
     or p_order_id is null or p_request_id is null
     or coalesce(length(btrim(p_case_reference)),0) not between 1 and 100 then
    raise exception 'verified owner and bounded read scope required';
  end if;

  -- Test-only rate policy: 3 calls per 60 seconds. Production thresholds remain undecided.
  perform pg_advisory_xact_lock(hashtextextended(p_actor_id::text,0));
  insert into baran_atomic_evidence.rate_state(actor_id,window_started_at,request_count)
  values(p_actor_id,v_now,0)
  on conflict(actor_id) do nothing;
  select window_started_at,request_count into v_window,v_requests
  from baran_atomic_evidence.rate_state where actor_id=p_actor_id for update;
  if v_now >= v_window + interval '60 seconds' then
    update baran_atomic_evidence.rate_state
       set window_started_at=v_now,request_count=0 where actor_id=p_actor_id;
    v_requests := 0;
  end if;
  v_requests := v_requests + 1;
  update baran_atomic_evidence.rate_state
     set request_count=v_requests where actor_id=p_actor_id;

  if v_requests > 3 then
    v_outcome := 'rate_limited';
  else
    begin
      if p_force_read_failure then
        raise exception 'synthetic evidence query failure';
      end if;
      select count(*) into v_count
      from baran_atomic_evidence.events e where e.order_id=p_order_id;
      v_outcome := case when v_count=0 then 'zero_rows' else 'success' end;
    exception when others then
      v_count := 0;
      v_outcome := 'failed';
    end;
  end if;

  -- The audit insert is outside the read exception block but inside this same transaction.
  -- If it fails, PostgreSQL aborts the statement and returns no evidence/result row.
  insert into baran_atomic_evidence.audit
    (actor_id,request_id,case_reference,order_id,outcome,event_count)
  values(p_actor_id,p_request_id,p_case_reference,p_order_id,v_outcome,v_count);

  return query select v_outcome,true,v_count;
end
$atomic$;

alter function baran_atomic_evidence.read_owner_evidence(uuid,text,uuid,uuid,boolean)
  owner to baran_atomic_evidence_owner;
revoke create on schema baran_atomic_evidence from baran_atomic_evidence_owner;
revoke all on schema baran_atomic_evidence from public,anon,authenticated,service_role;
revoke all on all tables in schema baran_atomic_evidence from public,anon,authenticated,service_role;
revoke all on all sequences in schema baran_atomic_evidence from public,anon,authenticated,service_role;
revoke all on function baran_atomic_evidence.read_owner_evidence(uuid,text,uuid,uuid,boolean)
  from public,anon,authenticated,service_role;
grant usage on schema baran_atomic_evidence to service_role;
grant execute on function baran_atomic_evidence.read_owner_evidence(uuid,text,uuid,uuid,boolean)
  to service_role;

set role service_role;
select set_config('request.jwt.claim.role','service_role',false);
do $assert$
declare r record;
begin
  select * into r from baran_atomic_evidence.read_owner_evidence(
    '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-SUCCESS',
    'd1000000-0000-4000-8000-000000000001',
    'e1000000-0000-4000-8000-000000000001');
  if r.outcome<>'success' or not r.audit_persisted or r.event_count<>1 then
    raise exception 'FAIL success read was not atomically audited';
  end if;

  select * into r from baran_atomic_evidence.read_owner_evidence(
    '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-ZERO',
    'd1000000-0000-4000-8000-000000000099',
    'e1000000-0000-4000-8000-000000000002');
  if r.outcome<>'zero_rows' or not r.audit_persisted or r.event_count<>0 then
    raise exception 'FAIL zero-row read was not atomically audited';
  end if;

  select * into r from baran_atomic_evidence.read_owner_evidence(
    '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-READ-FAIL',
    'd1000000-0000-4000-8000-000000000001',
    'e1000000-0000-4000-8000-000000000003',true);
  if r.outcome<>'failed' or not r.audit_persisted or r.event_count<>0 then
    raise exception 'FAIL read error was not safely audited';
  end if;

  select * into r from baran_atomic_evidence.read_owner_evidence(
    '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-RATE-LIMIT',
    'd1000000-0000-4000-8000-000000000001',
    'e1000000-0000-4000-8000-000000000004');
  if r.outcome<>'rate_limited' or not r.audit_persisted or r.event_count<>0 then
    raise exception 'FAIL rate-limited request returned evidence or missed audit';
  end if;

  -- Reusing an actor/request UUID is rejected by the unique audit key; retries need a new UUID.
  begin
    perform * from baran_atomic_evidence.read_owner_evidence(
      '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-DUPLICATE-REQUEST',
      'd1000000-0000-4000-8000-000000000001',
      'e1000000-0000-4000-8000-000000000001');
    raise exception 'FAIL duplicate request ID unexpectedly returned a result';
  exception when unique_violation then null;
  end;

  begin
    perform * from baran_atomic_evidence.read_owner_evidence(
      '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-AUDIT-FAIL',
      'd1000000-0000-4000-8000-000000000001',
      'e1000000-0000-4000-8000-000000000005');
    raise exception 'FAIL audit failure unexpectedly returned a result';
  exception when raise_exception then
    if sqlerrm='FAIL audit failure unexpectedly returned a result' then raise; end if;
    if sqlerrm<>'synthetic audit storage failure' then raise; end if;
  end;
end
$assert$;
reset role;

-- Verify the durable outcomes and audit-failure rollback as the disposable DB owner.
do $assert$
declare n integer;
begin
  select count(*) into n from baran_atomic_evidence.audit;
  if n<>4 then raise exception 'FAIL expected four committed audit events, got %',n; end if;
  if exists(select 1 from baran_atomic_evidence.audit where case_reference='CASE-AUDIT-FAIL') then
    raise exception 'FAIL failed audit unexpectedly persisted';
  end if;
  if exists(select 1 from baran_atomic_evidence.audit where request_id='e1000000-0000-4000-8000-000000000005') then
    raise exception 'FAIL failed audit request left a partial record';
  end if;
end
$assert$;

-- Untrusted roles cannot call the function or inspect the private tables.
set role authenticated;
select set_config('request.jwt.claim.role','authenticated',false);
do $assert$
begin
  begin
    perform * from baran_atomic_evidence.read_owner_evidence(
      '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-DENIED',
      'd1000000-0000-4000-8000-000000000001',
      'e1000000-0000-4000-8000-000000000006');
    raise exception 'FAIL authenticated role unexpectedly invoked RPC';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from baran_atomic_evidence.events;
    raise exception 'FAIL authenticated role unexpectedly read evidence';
  exception when insufficient_privilege then null;
  end;
end
$assert$;
reset role;

select 'PASS isolated atomic owner-evidence RPC transaction contract' as result;
