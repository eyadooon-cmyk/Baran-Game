-- BARAN CLUB atomic membership-profit correction contract.
-- TEST ONLY: disposable PostgreSQL CI. No Supabase or production objects.
\set ON_ERROR_STOP on
begin;
create schema baran_club_membership_correction_contract;
set local search_path = baran_club_membership_correction_contract, pg_catalog;

create table order_financials (
  order_id text primary key,
  customer_id text not null,
  policy_version text not null,
  sale_syp numeric(20,6) not null check (sale_syp > 0),
  supplier_cost_syp numeric(20,6) not null check (supplier_cost_syp >= 0),
  base_direct_cost_syp numeric(20,6) not null check (base_direct_cost_syp >= 0),
  supplier_source_currency text not null check (supplier_source_currency in ('USD','SYP_NEW')),
  supplier_source_amount numeric(20,6) not null check (supplier_source_amount >= 0),
  supplier_fx_snapshot_id text,
  supplier_fx_rate_syp_per_usd numeric(20,6),
  activated_at timestamptz not null,
  settled_at timestamptz not null,
  initial_evidence_digest text not null,
  check (
    (supplier_source_currency='USD' and supplier_fx_snapshot_id is not null
      and supplier_fx_rate_syp_per_usd > 0)
    or
    (supplier_source_currency='SYP_NEW' and supplier_fx_snapshot_id is null
      and supplier_fx_rate_syp_per_usd is null)
  )
);

create table correction_evidence (
  evidence_id text primary key,
  order_id text not null references order_financials(order_id),
  evidence_kind text not null check (evidence_kind in ('customer_refund','supplier_credit','direct_cost')),
  amount_syp numeric(20,6) not null check (amount_syp > 0),
  source_currency text not null check (source_currency in ('SYP_NEW','USD')),
  source_amount text not null,
  order_fx_snapshot_id text,
  normalization_provenance text not null,
  terminal_status text not null check (terminal_status in ('succeeded','pending','failed')),
  verified boolean not null,
  transaction_id text not null unique,
  evidence_digest text not null,
  recorded_at timestamptz not null default clock_timestamp()
);

create table membership_profit_events (
  event_id bigint generated always as identity primary key,
  idempotency_key text not null unique,
  order_id text not null references order_financials(order_id),
  customer_id text not null,
  policy_version text not null,
  event_kind text not null check (event_kind in ('initial_realization','verified_correction')),
  signed_profit_syp numeric(20,6) not null,
  source_evidence_id text unique references correction_evidence(evidence_id),
  evidence_digest text not null,
  settled_at timestamptz not null,
  activated_at timestamptz not null,
  recorded_at timestamptz not null default clock_timestamp(),
  check (
    (event_kind='initial_realization' and source_evidence_id is null)
    or
    (event_kind='verified_correction' and source_evidence_id is not null)
  )
);
create unique index one_initial_event_per_order_policy
  on membership_profit_events(order_id,policy_version)
  where event_kind='initial_realization';
create index membership_profit_order_history
  on membership_profit_events(order_id,recorded_at);

create function reject_correction_ledger_mutation()
returns trigger language plpgsql
set search_path=baran_club_membership_correction_contract,pg_catalog
as $$ begin raise exception 'accounting evidence and profit events are append-only'; end $$;
create trigger immutable_order_financials before update or delete on order_financials
for each row execute function reject_correction_ledger_mutation();
create trigger immutable_correction_evidence before update or delete on correction_evidence
for each row execute function reject_correction_ledger_mutation();
create trigger immutable_membership_profit_events before update or delete on membership_profit_events
for each row execute function reject_correction_ledger_mutation();

create function inject_atomicity_failure()
returns trigger language plpgsql
set search_path=baran_club_membership_correction_contract,pg_catalog
as $$
begin
  if new.evidence_digest='inject-failure-after-insert' then
    raise exception 'injected post-insert failure';
  end if;
  return new;
end $$;
create trigger test_failure_injection after insert on membership_profit_events
for each row execute function inject_atomicity_failure();

create function apply_verified_membership_correction(
  p_order_id text,
  p_evidence_id text,
  p_idempotency_key text,
  p_evidence_digest text
) returns bigint
language plpgsql
set search_path=baran_club_membership_correction_contract,pg_catalog
as $$
declare
  o order_financials%rowtype;
  e correction_evidence%rowtype;
  existing membership_profit_events%rowtype;
  v_refunds numeric(20,6);
  v_supplier_credits numeric(20,6);
  v_extra_direct_costs numeric(20,6);
  v_previous_profit numeric(20,6);
  v_corrected_profit numeric(20,6);
  v_delta numeric(20,6);
  v_source_amount numeric(20,6);
  v_event_id bigint;
begin
  if coalesce(trim(p_order_id),'')='' or coalesce(trim(p_evidence_id),'')=''
     or coalesce(trim(p_idempotency_key),'')='' or coalesce(trim(p_evidence_digest),'')='' then
    raise exception 'invalid correction input';
  end if;

  -- Stable serialization point: every correction for an order locks this row first.
  select * into o from order_financials where order_id=p_order_id for update;
  if not found then raise exception 'original order financial evidence missing'; end if;

  if not exists(select 1 from membership_profit_events
    where order_id=p_order_id and policy_version=o.policy_version and event_kind='initial_realization') then
    raise exception 'verified initial realization event missing';
  end if;

  select * into e from correction_evidence
    where evidence_id=p_evidence_id and order_id=p_order_id;
  if not found then raise exception 'correction source evidence missing'; end if;

  select * into existing from membership_profit_events where idempotency_key=p_idempotency_key;
  if found then
    if existing.order_id=p_order_id and existing.source_evidence_id=p_evidence_id
       and existing.evidence_digest=p_evidence_digest then
      return existing.event_id;
    end if;
    raise exception 'correction idempotency payload conflict';
  end if;

  if exists(select 1 from membership_profit_events where source_evidence_id=p_evidence_id) then
    raise exception 'correction evidence already applied';
  end if;
  if e.terminal_status <> 'succeeded' or e.verified is not true
     or coalesce(trim(e.transaction_id),'')='' or e.evidence_digest <> p_evidence_digest
     or coalesce(trim(e.normalization_provenance),'')='' then
    raise exception 'correction evidence is not final and verified';
  end if;
  if e.source_amount !~ '^[0-9]+([.][0-9]{1,6})?$' then
    raise exception 'correction source amount precision invalid';
  end if;
  v_source_amount := e.source_amount::numeric(20,6);
  if v_source_amount <= 0 then raise exception 'correction source amount must be positive'; end if;

  if e.source_currency='SYP_NEW' then
    if e.order_fx_snapshot_id is not null or v_source_amount <> e.amount_syp then
      raise exception 'SYP correction normalization mismatch';
    end if;
  elsif e.source_currency='USD' then
    if e.evidence_kind <> 'supplier_credit'
       or o.supplier_source_currency <> 'USD'
       or e.order_fx_snapshot_id is distinct from o.supplier_fx_snapshot_id
       or round(v_source_amount * o.supplier_fx_rate_syp_per_usd,6) <> e.amount_syp then
      raise exception 'USD supplier credit must use immutable order-time FX snapshot';
    end if;
  end if;

  if e.evidence_kind='customer_refund' and e.source_currency <> 'SYP_NEW' then
    raise exception 'customer refund must be normalized in customer SYP';
  end if;
  if e.evidence_kind='direct_cost' and e.source_currency <> 'SYP_NEW' then
    raise exception 'direct order cost must be verified in SYP';
  end if;

  select
    coalesce(sum(amount_syp) filter(where evidence_kind='customer_refund'),0),
    coalesce(sum(amount_syp) filter(where evidence_kind='supplier_credit'),0),
    coalesce(sum(amount_syp) filter(where evidence_kind='direct_cost'),0)
  into v_refunds,v_supplier_credits,v_extra_direct_costs
  from correction_evidence ce
  where ce.order_id=p_order_id
    and (
      ce.evidence_id=p_evidence_id
      or exists(select 1 from membership_profit_events mpe
        where mpe.source_evidence_id=ce.evidence_id)
    );

  if v_refunds > o.sale_syp then
    raise exception 'verified customer refunds exceed original SYP sale';
  end if;
  if v_supplier_credits > o.supplier_cost_syp then
    raise exception 'verified supplier credits exceed original supplier cost';
  end if;

  select coalesce(sum(signed_profit_syp),0) into v_previous_profit
  from membership_profit_events where order_id=p_order_id;
  v_corrected_profit := o.sale_syp - v_refunds - o.supplier_cost_syp
    + v_supplier_credits - o.base_direct_cost_syp - v_extra_direct_costs;
  v_delta := v_corrected_profit - v_previous_profit;

  insert into membership_profit_events(
    idempotency_key,order_id,customer_id,policy_version,event_kind,
    signed_profit_syp,source_evidence_id,evidence_digest,settled_at,activated_at
  ) values (
    p_idempotency_key,p_order_id,o.customer_id,o.policy_version,'verified_correction',
    v_delta,p_evidence_id,p_evidence_digest,o.settled_at,o.activated_at
  ) returning event_id into v_event_id;

  return v_event_id;
end
$$;

revoke all on schema baran_club_membership_correction_contract from public;
revoke all on all tables in schema baran_club_membership_correction_contract from public;
revoke all on all sequences in schema baran_club_membership_correction_contract from public;
revoke all on all functions in schema baran_club_membership_correction_contract from public;

insert into order_financials values(
 'order-correct-1','customer-correct-1','membership-profit-v1',
 12000,2000,0,'USD',0.133333,'fx-order-001',15000,
 '2026-01-01T00:00:00Z','2026-12-20T10:00:00Z','initial-digest-1'
);
insert into membership_profit_events(
 idempotency_key,order_id,customer_id,policy_version,event_kind,
 signed_profit_syp,evidence_digest,settled_at,activated_at
) values(
 'initial:order-correct-1:v1','order-correct-1','customer-correct-1',
 'membership-profit-v1','initial_realization',10000,'initial-digest-1',
 '2026-12-20T10:00:00Z','2026-01-01T00:00:00Z'
);

insert into correction_evidence values
 ('refund-3000','order-correct-1','customer_refund',3000,'SYP_NEW','3000',null,
  'customer refund receipt in SYP','succeeded',true,'refund-tx-3000','refund-digest-3000',now()),
 ('supplier-credit-002','order-correct-1','supplier_credit',300,'USD','0.02','fx-order-001',
  'USD supplier credit normalized using original order FX snapshot fx-order-001','succeeded',true,
  'supplier-credit-tx-002','supplier-credit-digest-002',now()),
 ('direct-fee-1000','order-correct-1','direct_cost',1000,'SYP_NEW','1000',null,
  'verified order-linked direct fee receipt','succeeded',true,'direct-fee-tx-1000','direct-fee-digest-1000',now()),
 ('refund-over-limit','order-correct-1','customer_refund',10000,'SYP_NEW','10000',null,
  'customer refund receipt in SYP','succeeded',true,'refund-tx-over','refund-digest-over',now()),
 ('refund-pending','order-correct-1','customer_refund',500,'SYP_NEW','500',null,
  'pending refund request, not final','pending',true,'refund-tx-pending','refund-digest-pending',now()),
 ('credit-wrong-fx','order-correct-1','supplier_credit',300,'USD','0.02','fx-today',
  'wrong/current FX snapshot','succeeded',true,'supplier-credit-tx-wrong','supplier-credit-digest-wrong',now()),
 ('atomic-failure','order-correct-1','direct_cost',50,'SYP_NEW','50',null,
  'verified fee used only for rollback injection','succeeded',true,'direct-fee-tx-fail','inject-failure-after-insert',now());

do $$
declare id1 bigint; id2 bigint; total numeric(20,6);
begin
  id1 := apply_verified_membership_correction(
    'order-correct-1','refund-3000','correction:refund-3000','refund-digest-3000');
  id2 := apply_verified_membership_correction(
    'order-correct-1','refund-3000','correction:refund-3000','refund-digest-3000');
  if id1<>id2 then raise exception 'FAIL same correction replay changed event'; end if;
  select sum(signed_profit_syp) into total from membership_profit_events where order_id='order-correct-1';
  if total<>7000 then raise exception 'FAIL partial refund correction total'; end if;

  id1 := apply_verified_membership_correction(
    'order-correct-1','supplier-credit-002','correction:supplier-credit-002','supplier-credit-digest-002');
  select sum(signed_profit_syp) into total from membership_profit_events where order_id='order-correct-1';
  if total<>7300 then raise exception 'FAIL supplier credit did not restore verified margin'; end if;

  id1 := apply_verified_membership_correction(
    'order-correct-1','direct-fee-1000','correction:direct-fee-1000','direct-fee-digest-1000');
  select sum(signed_profit_syp) into total from membership_profit_events where order_id='order-correct-1';
  if total<>6300 then raise exception 'FAIL new direct cost did not reduce profit'; end if;

  begin
    perform apply_verified_membership_correction(
      'order-correct-1','refund-over-limit','correction:refund-over-limit','refund-digest-over');
    raise exception 'FAIL over-refund accepted';
  exception when raise_exception then
    if sqlerrm='FAIL over-refund accepted' then raise; end if;
    if sqlerrm not like '%refunds exceed original SYP sale%' then raise; end if;
  end;
  begin
    perform apply_verified_membership_correction(
      'order-correct-1','refund-pending','correction:refund-pending','refund-digest-pending');
    raise exception 'FAIL pending refund accepted';
  exception when raise_exception then
    if sqlerrm='FAIL pending refund accepted' then raise; end if;
    if sqlerrm not like '%not final and verified%' then raise; end if;
  end;
  begin
    perform apply_verified_membership_correction(
      'order-correct-1','credit-wrong-fx','correction:credit-wrong-fx','supplier-credit-digest-wrong');
    raise exception 'FAIL current FX evidence accepted';
  exception when raise_exception then
    if sqlerrm='FAIL current FX evidence accepted' then raise; end if;
    if sqlerrm not like '%immutable order-time FX snapshot%' then raise; end if;
  end;
  begin
    perform apply_verified_membership_correction(
      'order-correct-1','refund-3000','correction:changed-refund','refund-digest-3000');
    raise exception 'FAIL duplicate evidence reused under new key';
  exception when raise_exception then
    if sqlerrm='FAIL duplicate evidence reused under new key' then raise; end if;
    if sqlerrm not like '%already applied%' then raise; end if;
  end;
  begin
    perform apply_verified_membership_correction(
      'order-correct-1','atomic-failure','correction:atomic-failure','inject-failure-after-insert');
    raise exception 'FAIL injected failure did not fire';
  exception when raise_exception then
    if sqlerrm='FAIL injected failure did not fire' then raise; end if;
    if sqlerrm not like '%injected post-insert failure%' then raise; end if;
  end;
  if exists(select 1 from membership_profit_events where source_evidence_id='atomic-failure') then
    raise exception 'FAIL partial event survived transaction rollback';
  end if;
  if (select count(*) from membership_profit_events where order_id='order-correct-1')<>4 then
    raise exception 'FAIL unexpected correction event count';
  end if;
  if exists(select 1 from membership_profit_events where order_id='order-correct-1'
    and settled_at <> '2026-12-20T10:00:00Z'::timestamptz) then
    raise exception 'FAIL correction changed original qualification settlement date';
  end if;
  begin
    update membership_profit_events set signed_profit_syp=0 where source_evidence_id='refund-3000';
    raise exception 'FAIL correction history mutable';
  exception when raise_exception then
    if sqlerrm='FAIL correction history mutable' then raise; end if;
    if sqlerrm not like '%append-only%' then raise; end if;
  end;
end $$;

rollback;
