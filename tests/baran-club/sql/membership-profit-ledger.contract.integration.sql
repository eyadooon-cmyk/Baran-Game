-- BARAN CLUB membership-profit ledger persistence contract.
-- TEST ONLY: disposable PostgreSQL CI. Never apply to Supabase or production.
\set ON_ERROR_STOP on
begin;

create schema baran_club_membership_contract;
set local search_path = baran_club_membership_contract, pg_catalog;

create table order_evidence (
  order_id text primary key,
  customer_id text not null,
  automatic_store boolean not null,
  product_id text not null,
  order_status text not null,
  dispatch_state text not null,
  activated_at timestamptz not null,
  completed_at timestamptz not null,
  whole_club_paused boolean not null,
  payment_count integer not null,
  payment_currency text not null,
  payment_amount_syp numeric(20,6) not null,
  refund_status text not null,
  refund_transaction_count integer not null,
  finance_sale_syp numeric(20,6) not null,
  supplier_cost_syp numeric(20,6) not null,
  direct_cost_syp numeric(20,6) not null,
  direct_costs_verified boolean not null,
  supplier_fx_provenance_verified boolean not null,
  evidence_digest text not null,
  check (payment_count >= 0),
  check (refund_transaction_count >= 0),
  check (finance_sale_syp > 0),
  check (supplier_cost_syp >= 0),
  check (direct_cost_syp >= 0)
);

create table membership_profit_events (
  event_id bigint generated always as identity primary key,
  idempotency_key text not null unique,
  order_id text not null references order_evidence(order_id),
  customer_id text not null,
  policy_version text not null,
  event_kind text not null check (event_kind = 'initial_realization'),
  signed_profit_syp numeric(20,6) not null,
  sale_syp numeric(20,6) not null,
  supplier_cost_syp numeric(20,6) not null,
  direct_cost_syp numeric(20,6) not null,
  evidence_digest text not null,
  settled_at timestamptz not null,
  activated_at timestamptz not null,
  recorded_at timestamptz not null default clock_timestamp()
);
create unique index one_initial_membership_profit_per_order_policy
  on membership_profit_events(order_id, policy_version)
  where event_kind = 'initial_realization';
create index membership_profit_customer_window
  on membership_profit_events(customer_id, settled_at desc);

create table tier_policy (
  tier_code text primary key,
  threshold_profit_syp numeric(20,6) not null unique check (threshold_profit_syp >= 0),
  sort_order integer not null unique
);
insert into tier_policy(tier_code,threshold_profit_syp,sort_order) values
 ('bronze',0,0),('silver',10000,1),('gold',25000,2),
 ('platinum',50000,3),('diamond_vip',100000,4);

create function reject_membership_profit_mutation()
returns trigger language plpgsql
set search_path = baran_club_membership_contract, pg_catalog
as $$
begin
  raise exception 'membership profit events are append-only';
end
$$;
create trigger membership_profit_events_immutable
before update or delete on membership_profit_events
for each row execute function reject_membership_profit_mutation();

create function append_initial_membership_profit(
  p_order_id text,
  p_policy_version text,
  p_idempotency_key text,
  p_profit_syp text,
  p_evidence_digest text
) returns bigint
language plpgsql
set search_path = baran_club_membership_contract, pg_catalog
as $$
declare
  o order_evidence%rowtype;
  existing membership_profit_events%rowtype;
  expected_profit numeric(20,6);
  supplied_profit numeric(20,6);
  created_id bigint;
begin
  if coalesce(trim(p_policy_version),'') = '' or
     coalesce(trim(p_idempotency_key),'') = '' or
     coalesce(trim(p_evidence_digest),'') = '' or
     p_profit_syp is null or
     p_profit_syp !~ '^-?[0-9]+([.][0-9]{1,6})?$' then
    raise exception 'invalid event input';
  end if;
  supplied_profit := p_profit_syp::numeric(20,6);

  select * into o from order_evidence where order_id=p_order_id for update;
  if not found then raise exception 'order evidence missing'; end if;

  select * into existing from membership_profit_events
    where idempotency_key=p_idempotency_key;
  if found then
    if existing.order_id=p_order_id
       and existing.policy_version=p_policy_version
       and existing.signed_profit_syp=supplied_profit
       and existing.evidence_digest=p_evidence_digest then
      return existing.event_id;
    end if;
    raise exception 'idempotency payload conflict';
  end if;

  if exists(select 1 from membership_profit_events
    where order_id=p_order_id and policy_version=p_policy_version) then
    raise exception 'duplicate initial event for order and policy';
  end if;

  if o.automatic_store is not true or coalesce(trim(o.product_id),'')=''
     or o.order_status <> 'completed' or o.dispatch_state <> 'succeeded' then
    raise exception 'order is not eligible automatic completed fulfillment';
  end if;
  if o.completed_at < o.activated_at then
    raise exception 'order completed before club activation';
  end if;
  if o.whole_club_paused is distinct from false then
    raise exception 'whole club pause excludes event';
  end if;
  if o.payment_count <> 1 or o.payment_currency <> 'SYP_NEW'
     or o.payment_amount_syp <> o.finance_sale_syp then
    raise exception 'customer payment evidence mismatch';
  end if;
  if o.refund_status <> 'not_required' or o.refund_transaction_count <> 0 then
    raise exception 'refund evidence is ambiguous';
  end if;
  if o.supplier_fx_provenance_verified is not true then
    raise exception 'supplier cost FX provenance is not verified';
  end if;
  if o.direct_costs_verified is not true then
    raise exception 'direct cost evidence is not verified';
  end if;
  if o.evidence_digest <> p_evidence_digest then
    raise exception 'evidence digest mismatch';
  end if;

  expected_profit := o.finance_sale_syp - o.supplier_cost_syp - o.direct_cost_syp;
  if supplied_profit <> expected_profit then
    raise exception 'profit does not reconcile to verified SYP snapshots';
  end if;

  insert into membership_profit_events(
    idempotency_key,order_id,customer_id,policy_version,event_kind,
    signed_profit_syp,sale_syp,supplier_cost_syp,direct_cost_syp,
    evidence_digest,settled_at,activated_at
  ) values (
    p_idempotency_key,o.order_id,o.customer_id,p_policy_version,'initial_realization',
    supplied_profit,o.finance_sale_syp,o.supplier_cost_syp,o.direct_cost_syp,
    o.evidence_digest,o.completed_at,o.activated_at
  ) returning event_id into created_id;
  return created_id;
end
$$;

create function project_membership_tier(
  p_customer_id text,
  p_as_of timestamptz,
  p_activated_at timestamptz
) returns table(net_profit_syp numeric(20,6), tier_code text)
language sql stable
set search_path = baran_club_membership_contract, pg_catalog
as $$
  with total as (
    select coalesce(sum(e.signed_profit_syp),0)::numeric(20,6) as amount
    from membership_profit_events e
    where e.customer_id=p_customer_id
      and e.activated_at=p_activated_at
      and e.settled_at >= greatest(p_as_of - interval '365 days',p_activated_at)
      and e.settled_at <= p_as_of
  )
  select total.amount, coalesce(policy.tier_code,'bronze')
  from total
  left join lateral (
    select t.tier_code from tier_policy t
    where t.threshold_profit_syp <= total.amount
    order by t.sort_order desc limit 1
  ) policy on true
$$;

-- No client-facing role receives access to this internal test schema.
revoke all on schema baran_club_membership_contract from public;
revoke all on all tables in schema baran_club_membership_contract from public;
revoke all on all sequences in schema baran_club_membership_contract from public;
revoke all on all functions in schema baran_club_membership_contract from public;

insert into order_evidence values
 ('silver-order','customer-silver',true,'game-a','completed','succeeded',
  '2026-01-01T00:00:00Z','2026-12-20T10:00:00Z',false,1,'SYP_NEW',12000,
  'not_required',0,12000,2000,0,true,true,'digest-silver'),
 ('gold-order','customer-gold',true,'game-b','completed','succeeded',
  '2026-01-01T00:00:00Z','2026-12-20T10:00:00Z',false,1,'SYP_NEW',30000,
  'not_required',0,30000,5000,0,true,true,'digest-gold'),
 ('platinum-order','customer-platinum',true,'game-c','completed','succeeded',
  '2026-01-01T00:00:00Z','2026-12-20T10:00:00Z',false,1,'SYP_NEW',55000,
  'not_required',0,55000,5000,0,true,true,'digest-platinum'),
 ('diamond-order','customer-diamond',true,'game-d','completed','succeeded',
  '2026-01-01T00:00:00Z','2026-12-20T10:00:00Z',false,1,'SYP_NEW',105000,
  'not_required',0,105000,5000,0,true,true,'digest-diamond'),
 ('loss-order','customer-silver',true,'game-e','completed','succeeded',
  '2026-01-01T00:00:00Z','2026-12-21T10:00:00Z',false,1,'SYP_NEW',1000,
  'not_required',0,1000,2000,0,true,true,'digest-loss'),
 ('direct-cost-order','customer-direct',true,'game-f','completed','succeeded',
  '2026-01-01T00:00:00Z','2026-12-22T10:00:00Z',false,1,'SYP_NEW',12000,
  'not_required',0,12000,2000,500,true,true,'digest-direct'),
 ('paused-order','customer-paused',true,'game-g','completed','succeeded',
  '2026-01-01T00:00:00Z','2026-12-22T10:00:00Z',true,1,'SYP_NEW',12000,
  'not_required',0,12000,2000,0,true,true,'digest-paused'),
 ('legacy-order','customer-legacy',true,'game-h','completed','succeeded',
  '2026-01-01T00:00:00Z','2026-12-22T10:00:00Z',false,1,'SYP_NEW',12000,
  'not_required',0,12000,2000,0,true,false,'digest-legacy'),
 ('negative-order','customer-negative',true,'game-i','completed','succeeded',
  '2026-01-01T00:00:00Z','2026-12-23T10:00:00Z',false,1,'SYP_NEW',1000,
  'not_required',0,1000,2000,0,true,true,'digest-negative'),
 ('old-order','customer-window',true,'game-j','completed','succeeded',
  '2024-01-01T00:00:00Z','2025-01-01T10:00:00Z',false,1,'SYP_NEW',12000,
  'not_required',0,12000,2000,0,true,true,'digest-old');

select append_initial_membership_profit('silver-order','policy-v1','initial:silver-order:v1','10000','digest-silver');
select append_initial_membership_profit('gold-order','policy-v1','initial:gold-order:v1','25000','digest-gold');
select append_initial_membership_profit('platinum-order','policy-v1','initial:platinum-order:v1','50000','digest-platinum');
select append_initial_membership_profit('diamond-order','policy-v1','initial:diamond-order:v1','100000','digest-diamond');
select append_initial_membership_profit('loss-order','policy-v1','initial:loss-order:v1','-1000','digest-loss');
select append_initial_membership_profit('direct-cost-order','policy-v1','initial:direct-cost-order:v1','9500','digest-direct');
select append_initial_membership_profit('negative-order','policy-v1','initial:negative-order:v1','-1000','digest-negative');
select append_initial_membership_profit('old-order','policy-v1','initial:old-order:v1','10000','digest-old');

do $$
declare first_id bigint; replay_id bigint; result record;
begin
  first_id := append_initial_membership_profit('silver-order','policy-v1','initial:silver-order:v1','10000','digest-silver');
  replay_id := append_initial_membership_profit('silver-order','policy-v1','initial:silver-order:v1','10000','digest-silver');
  if first_id <> replay_id or (select count(*) from membership_profit_events where order_id='silver-order') <> 1 then
    raise exception 'FAIL idempotent replay';
  end if;
  begin
    perform append_initial_membership_profit('silver-order','policy-v1','initial:silver-order:v1','9999','digest-silver');
    raise exception 'FAIL changed idempotency payload accepted';
  exception when raise_exception then
    if sqlerrm='FAIL changed idempotency payload accepted' then raise; end if;
    if sqlerrm not like '%idempotency payload conflict%' then raise; end if;
  end;
  begin
    perform append_initial_membership_profit('paused-order','policy-v1','paused','10000','digest-paused');
    raise exception 'FAIL paused event accepted';
  exception when raise_exception then
    if sqlerrm='FAIL paused event accepted' then raise; end if;
    if sqlerrm not like '%whole club pause%' then raise; end if;
  end;
  begin
    perform append_initial_membership_profit('legacy-order','policy-v1','legacy','10000','digest-legacy');
    raise exception 'FAIL unverified FX accepted';
  exception when raise_exception then
    if sqlerrm='FAIL unverified FX accepted' then raise; end if;
    if sqlerrm not like '%FX provenance%' then raise; end if;
  end;
  begin
    perform append_initial_membership_profit('silver-order','policy-v2','duplicate-order','10000','digest-silver');
    raise exception 'FAIL second initial event accepted';
  exception when unique_violation or raise_exception then
    if sqlerrm='FAIL second initial event accepted' then raise; end if;
  end;
  begin
    update membership_profit_events set signed_profit_syp=1 where order_id='silver-order';
    raise exception 'FAIL ledger mutation accepted';
  exception when raise_exception then
    if sqlerrm='FAIL ledger mutation accepted' then raise; end if;
    if sqlerrm not like '%append-only%' then raise; end if;
  end;
  begin
    delete from membership_profit_events where order_id='silver-order';
    raise exception 'FAIL ledger deletion accepted';
  exception when raise_exception then
    if sqlerrm='FAIL ledger deletion accepted' then raise; end if;
    if sqlerrm not like '%append-only%' then raise; end if;
  end;
  select * into result from project_membership_tier('customer-silver','2026-12-25T00:00:00Z','2026-01-01T00:00:00Z');
  if result.net_profit_syp <> 9000 or result.tier_code <> 'bronze' then
    raise exception 'FAIL signed loss did not reduce tier';
  end if;
  select * into result from project_membership_tier('customer-negative','2026-12-25T00:00:00Z','2026-01-01T00:00:00Z');
  if result.net_profit_syp <> -1000 or result.tier_code <> 'bronze' then raise exception 'FAIL negative profit floor'; end if;
  select * into result from project_membership_tier('customer-gold','2026-12-25T00:00:00Z','2026-01-01T00:00:00Z');
  if result.net_profit_syp <> 25000 or result.tier_code <> 'gold' then raise exception 'FAIL gold threshold'; end if;
  select * into result from project_membership_tier('customer-platinum','2026-12-25T00:00:00Z','2026-01-01T00:00:00Z');
  if result.tier_code <> 'platinum' then raise exception 'FAIL platinum threshold'; end if;
  select * into result from project_membership_tier('customer-diamond','2026-12-25T00:00:00Z','2026-01-01T00:00:00Z');
  if result.tier_code <> 'diamond_vip' then raise exception 'FAIL diamond threshold'; end if;
  select * into result from project_membership_tier('customer-direct','2026-12-25T00:00:00Z','2026-01-01T00:00:00Z');
  if result.net_profit_syp <> 9500 then raise exception 'FAIL linked direct cost deduction'; end if;
  select * into result from project_membership_tier('customer-window','2026-12-25T00:00:00Z','2024-01-01T00:00:00Z');
  if result.net_profit_syp <> 0 or result.tier_code <> 'bronze' then raise exception 'FAIL rolling 365-day cutoff'; end if;
  if exists (
    select 1 from pg_namespace n,
      lateral aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) acl
    where n.nspname='baran_club_membership_contract'
      and acl.grantee=0 and acl.privilege_type in ('USAGE','CREATE')
  ) then raise exception 'FAIL PUBLIC has schema privileges'; end if;
end $$;

rollback;
