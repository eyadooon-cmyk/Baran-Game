\set ON_ERROR_STOP on
-- Isolated model for provider-confirmed HomsCard failed-order balance returns.
-- NOT production schema/RPC integration. No production wallet/order/supplier data.

create schema baran_failed_supplier_recovery_contract;

create table baran_failed_supplier_recovery_contract.attempts (
  order_id uuid primary key,
  supplier_id text not null check (supplier_id='HOMSCARD'),
  supplier_order_uuid uuid not null unique,
  provider_order_id text unique,
  attempted_price_usd numeric(20,8) not null check (attempted_price_usd>0),
  outcome text not null check (outcome in ('dispatched','cancelled','rejected_114','unknown')),
  check ((outcome='cancelled' and provider_order_id is not null)
      or outcome<>'cancelled')
);

create table baran_failed_supplier_recovery_contract.recovery_events (
  event_id bigint generated always as identity primary key,
  order_id uuid not null references baran_failed_supplier_recovery_contract.attempts(order_id),
  supplier_order_uuid uuid not null,
  provider_order_id text,
  provider_event_id text not null unique,
  idempotency_key text not null unique,
  evidence_kind text not null check (evidence_kind in ('check_cancelled','error_114')),
  provider_price_usd numeric(20,8) not null check(provider_price_usd>0),
  currency text not null check(currency='USD'),
  authenticated_source boolean not null check(authenticated_source),
  finality text not null check(finality='confirmed_final'),
  created_at timestamptz not null default now()
);

create function baran_failed_supplier_recovery_contract.reject_mutation()
returns trigger language plpgsql as $body$
begin
  raise exception 'supplier recovery evidence is append-only';
end $body$;

create trigger recovery_events_append_only
before update or delete on baran_failed_supplier_recovery_contract.recovery_events
for each row execute function baran_failed_supplier_recovery_contract.reject_mutation();

create function baran_failed_supplier_recovery_contract.record_recovery(
  p_order_id uuid,
  p_supplier_order_uuid uuid,
  p_provider_order_id text,
  p_provider_event_id text,
  p_idempotency_key text,
  p_evidence_kind text,
  p_provider_price_usd numeric,
  p_currency text,
  p_authenticated_source boolean,
  p_finality text
) returns bigint language plpgsql as $$
declare
  v_attempt baran_failed_supplier_recovery_contract.attempts%rowtype;
  v_existing baran_failed_supplier_recovery_contract.recovery_events%rowtype;
  v_id bigint;
begin
  select * into v_attempt
    from baran_failed_supplier_recovery_contract.attempts
   where order_id=p_order_id for update;
  if not found then raise exception 'supplier attempt not found'; end if;

  select * into v_existing
    from baran_failed_supplier_recovery_contract.recovery_events
   where provider_event_id=p_provider_event_id or idempotency_key=p_idempotency_key;
  if found then
    if v_existing.order_id<>p_order_id
       or v_existing.supplier_order_uuid<>p_supplier_order_uuid
       or v_existing.provider_order_id is distinct from p_provider_order_id
       or v_existing.provider_event_id<>p_provider_event_id
       or v_existing.idempotency_key<>p_idempotency_key
       or v_existing.evidence_kind<>p_evidence_kind
       or v_existing.provider_price_usd<>p_provider_price_usd
       or v_existing.currency<>p_currency
       or v_existing.authenticated_source<>p_authenticated_source
       or v_existing.finality<>p_finality then
      raise exception 'supplier recovery replay payload mismatch';
    end if;
    return v_existing.event_id;
  end if;

  if p_supplier_order_uuid is distinct from v_attempt.supplier_order_uuid then
    raise exception 'supplier UUID mismatch';
  end if;
  if p_provider_price_usd is null or p_provider_price_usd<=0
     or p_provider_price_usd<>v_attempt.attempted_price_usd then
    raise exception 'provider price missing or does not match attempted debit';
  end if;
  if p_currency is distinct from 'USD' then raise exception 'unexpected supplier recovery currency'; end if;
  if p_authenticated_source is not true then raise exception 'provider evidence is not authenticated'; end if;
  if p_finality is distinct from 'confirmed_final' then raise exception 'supplier outcome is not final'; end if;
  if coalesce(length(btrim(p_provider_event_id)),0)=0
     or coalesce(length(btrim(p_idempotency_key)),0)=0 then
    raise exception 'provider event and idempotency keys required';
  end if;

  if p_evidence_kind='check_cancelled' then
    if v_attempt.outcome<>'cancelled'
       or coalesce(length(btrim(p_provider_order_id)),0)=0
       or p_provider_order_id is distinct from v_attempt.provider_order_id then
      raise exception 'cancelled check does not match exact final provider order';
    end if;
  elsif p_evidence_kind='error_114' then
    if v_attempt.outcome<>'rejected_114' then
      raise exception 'error 114 evidence does not match recorded rejection';
    end if;
    -- The provider response must itself expose a verifiable amount; never
    -- substitute customer refund amount or an aggregate balance movement.
  else
    raise exception 'unsupported provider evidence kind';
  end if;

  insert into baran_failed_supplier_recovery_contract.recovery_events
    (order_id,supplier_order_uuid,provider_order_id,provider_event_id,
     idempotency_key,evidence_kind,provider_price_usd,currency,
     authenticated_source,finality)
  values
    (p_order_id,p_supplier_order_uuid,p_provider_order_id,p_provider_event_id,
     p_idempotency_key,p_evidence_kind,p_provider_price_usd,p_currency,
     p_authenticated_source,p_finality)
  returning event_id into v_id;
  return v_id;
end $$;

insert into baran_failed_supplier_recovery_contract.attempts
(order_id,supplier_id,supplier_order_uuid,provider_order_id,attempted_price_usd,outcome)
values
('b2900000-0000-4000-8000-000000000101','HOMSCARD','b3900000-0000-4000-8000-000000000101','HC-101',3.25000000,'cancelled'),
('b2900000-0000-4000-8000-000000000102','HOMSCARD','b3900000-0000-4000-8000-000000000102',null,7.50000000,'rejected_114'),
('b2900000-0000-4000-8000-000000000103','HOMSCARD','b3900000-0000-4000-8000-000000000103','HC-103',2.00000000,'unknown'),
('b2900000-0000-4000-8000-000000000104','HOMSCARD','b3900000-0000-4000-8000-000000000104',null,4.00000000,'dispatched');

do $$
declare v bigint; n integer;
begin
  -- Exact cancelled provider order, UUID and price are accepted.
  v:=baran_failed_supplier_recovery_contract.record_recovery(
    'b2900000-0000-4000-8000-000000000101',
    'b3900000-0000-4000-8000-000000000101','HC-101',
    'homs-event-cancel-101','idem-cancel-101','check_cancelled',
    3.25000000,'USD',true,'confirmed_final');
  if v is null then raise exception 'FAIL cancelled recovery was not recorded'; end if;

  -- Exact immediate code 114 may be recorded only with authenticated amount.
  v:=baran_failed_supplier_recovery_contract.record_recovery(
    'b2900000-0000-4000-8000-000000000102',
    'b3900000-0000-4000-8000-000000000102',null,
    'homs-event-114-102','idem-114-102','error_114',
    7.50000000,'USD',true,'confirmed_final');
  if v is null then raise exception 'FAIL error 114 recovery was not recorded'; end if;

  -- Exact replay returns the same event; altered amount is rejected.
  if baran_failed_supplier_recovery_contract.record_recovery(
    'b2900000-0000-4000-8000-000000000101',
    'b3900000-0000-4000-8000-000000000101','HC-101',
    'homs-event-cancel-101','idem-cancel-101','check_cancelled',
    3.25000000,'USD',true,'confirmed_final')<>1 then
    raise exception 'FAIL exact replay created a new event';
  end if;
  begin
    perform baran_failed_supplier_recovery_contract.record_recovery(
      'b2900000-0000-4000-8000-000000000101',
      'b3900000-0000-4000-8000-000000000101','HC-101',
      'homs-event-cancel-101','idem-cancel-101','check_cancelled',
      3.26000000,'USD',true,'confirmed_final');
    raise exception 'FAIL altered replay payload accepted';
  exception when raise_exception then
    if sqlerrm='FAIL altered replay payload accepted' then raise; end if;
    if sqlerrm<>'supplier recovery replay payload mismatch' then raise; end if;
  end;

  -- No recovery from unrelated rejection codes / unresolved attempts.
  begin
    perform baran_failed_supplier_recovery_contract.record_recovery(
      'b2900000-0000-4000-8000-000000000103',
      'b3900000-0000-4000-8000-000000000103','HC-103',
      'homs-event-pending-103','idem-pending-103','check_cancelled',
      2.00000000,'USD',true,'confirmed_final');
    raise exception 'FAIL unknown/pending attempt credited';
  exception when raise_exception then
    if sqlerrm='FAIL unknown/pending attempt credited' then raise; end if;
    if sqlerrm<>'cancelled check does not match exact final provider order' then raise; end if;
  end;

  -- Wrong UUID, wrong provider order, mismatched price, unauthenticated
  -- evidence, non-final state and unsupported error type all fail closed.
  begin
    perform baran_failed_supplier_recovery_contract.record_recovery(
      'b2900000-0000-4000-8000-000000000101',
      'b3900000-0000-4000-8000-000000000199','HC-101',
      'homs-event-wrong-uuid','idem-wrong-uuid','check_cancelled',
      3.25000000,'USD',true,'confirmed_final');
    raise exception 'FAIL wrong UUID accepted';
  exception when raise_exception then
    if sqlerrm='FAIL wrong UUID accepted' then raise; end if;
    if sqlerrm<>'supplier UUID mismatch' then raise; end if;
  end;
  begin
    perform baran_failed_supplier_recovery_contract.record_recovery(
      'b2900000-0000-4000-8000-000000000101',
      'b3900000-0000-4000-8000-000000000101','HC-WRONG',
      'homs-event-wrong-order','idem-wrong-order','check_cancelled',
      3.25000000,'USD',true,'confirmed_final');
    raise exception 'FAIL wrong provider order accepted';
  exception when raise_exception then
    if sqlerrm='FAIL wrong provider order accepted' then raise; end if;
    if sqlerrm<>'cancelled check does not match exact final provider order' then raise; end if;
  end;
  begin
    perform baran_failed_supplier_recovery_contract.record_recovery(
      'b2900000-0000-4000-8000-000000000101',
      'b3900000-0000-4000-8000-000000000101','HC-101',
      'homs-event-wrong-price','idem-wrong-price','check_cancelled',
      3.24000000,'USD',true,'confirmed_final');
    raise exception 'FAIL mismatched price accepted';
  exception when raise_exception then
    if sqlerrm='FAIL mismatched price accepted' then raise; end if;
    if sqlerrm<>'provider price missing or does not match attempted debit' then raise; end if;
  end;
  begin
    perform baran_failed_supplier_recovery_contract.record_recovery(
      'b2900000-0000-4000-8000-000000000101',
      'b3900000-0000-4000-8000-000000000101','HC-101',
      'homs-event-unauth','idem-unauth','check_cancelled',
      3.25000000,'USD',false,'confirmed_final');
    raise exception 'FAIL unauthenticated evidence accepted';
  exception when raise_exception then
    if sqlerrm='FAIL unauthenticated evidence accepted' then raise; end if;
    if sqlerrm<>'provider evidence is not authenticated' then raise; end if;
  end;
  begin
    perform baran_failed_supplier_recovery_contract.record_recovery(
      'b2900000-0000-4000-8000-000000000101',
      'b3900000-0000-4000-8000-000000000101','HC-101',
      'homs-event-pending-finality','idem-pending-finality','check_cancelled',
      3.25000000,'USD',true,'pending');
    raise exception 'FAIL non-final evidence accepted';
  exception when raise_exception then
    if sqlerrm='FAIL non-final evidence accepted' then raise; end if;
    if sqlerrm<>'supplier outcome is not final' then raise; end if;
  end;
  begin
    perform baran_failed_supplier_recovery_contract.record_recovery(
      'b2900000-0000-4000-8000-000000000104',
      'b3900000-0000-4000-8000-000000000104',null,
      'homs-event-other-code','idem-other-code','error_103',
      4.00000000,'USD',true,'confirmed_final');
    raise exception 'FAIL non-114 error created recovery';
  exception when raise_exception then
    if sqlerrm='FAIL non-114 error created recovery' then raise; end if;
    if sqlerrm<>'unsupported provider evidence kind' then raise; end if;
  end;

  select count(*) into n from baran_failed_supplier_recovery_contract.recovery_events;
  if n<>2 then raise exception 'FAIL expected exactly two proven recoveries, got %',n; end if;
  if exists (
    select 1 from baran_failed_supplier_recovery_contract.recovery_events
    where currency<>'USD' or finality<>'confirmed_final' or not authenticated_source
  ) then raise exception 'FAIL weak evidence persisted'; end if;
end $$;

do $$
begin
  begin
    update baran_failed_supplier_recovery_contract.recovery_events
       set provider_price_usd=0;
    raise exception 'FAIL mutable evidence accepted';
  exception when raise_exception then
    if sqlerrm='FAIL mutable evidence accepted' then raise; end if;
    if sqlerrm<>'supplier recovery evidence is append-only' then raise; end if;
  end;
end $$;

select 'PASS isolated failed-supplier recovery evidence contract' as result;
