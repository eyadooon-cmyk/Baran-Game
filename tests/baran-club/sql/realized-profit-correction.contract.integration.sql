-- BARAN CLUB realized-profit correction contract model.
-- Disposable PostgreSQL only. This is a standalone test model, NOT production schema/RPC.
\set ON_ERROR_STOP on
begin;

create schema baran_club_correction_contract;
set search_path = baran_club_correction_contract, public;

create table members (
  user_id text primary key,
  available_points numeric(20,6) not null default 0 check (available_points >= 0),
  recovery_due_points numeric(20,6) not null default 0 check (recovery_due_points >= 0),
  tier_code text not null default 'bronze' check (tier_code in ('bronze','silver'))
);
create table orders (
  order_id text primary key,
  user_id text not null references members(user_id),
  sale_amount numeric(20,6) not null check (sale_amount > 0),
  supplier_cost numeric(20,6) not null check (supplier_cost >= 0),
  original_profit numeric(20,6) not null,
  original_points numeric(20,6) not null check (original_points >= 0),
  currency text not null default 'USD',
  silver_threshold_syp numeric(20,6) not null default 10000
);
create table evidence_events (
  event_key text primary key,
  order_id text not null references orders(order_id),
  event_type text not null check (event_type in ('customer_refund','supplier_credit')),
  amount numeric(20,6) not null check (amount > 0),
  currency text not null,
  terminal_status text not null check (terminal_status in ('succeeded','pending','failed')),
  created_at timestamptz not null default now()
);
create table correction_events (
  event_key text primary key,
  order_id text not null references orders(order_id),
  source_event_key text not null unique references evidence_events(event_key),
  corrected_profit numeric(20,6) not null,
  points_entitlement numeric(20,6) not null,
  points_reversed numeric(20,6) not null,
  recovery_due_added numeric(20,6) not null,
  created_at timestamptz not null default now()
);
create table profit_history (
  event_key text primary key,
  order_id text not null references orders(order_id),
  user_id text not null references members(user_id),
  profit_delta_syp numeric(20,6) not null,
  created_at timestamptz not null default now()
);

create function apply_verified_correction(p_event_key text, p_source_key text)
returns text language plpgsql as $$
declare
  e evidence_events%rowtype;
  o orders%rowtype;
  m members%rowtype;
  v_refunds numeric(20,6);
  v_credits numeric(20,6);
  v_profit numeric(20,6);
  v_entitlement numeric(20,6);
  v_already_reversed numeric(20,6);
  v_reverse numeric(20,6);
  v_take numeric(20,6);
  v_due numeric(20,6);
  v_previous_profit numeric(20,6);
begin
  select * into e from evidence_events where event_key=p_source_key;
  if not found then raise exception 'evidence missing'; end if;
  if e.terminal_status <> 'succeeded' then return 'ignored_nonterminal'; end if;
  select * into o from orders where order_id=e.order_id for update;
  select * into m from members where user_id=o.user_id for update;
  if exists(select 1 from correction_events where event_key=p_event_key) then
    if not exists(select 1 from correction_events where event_key=p_event_key
      and source_event_key=p_source_key and order_id=e.order_id) then
      raise exception 'idempotency key payload mismatch';
    end if;
    return 'already_processed';
  end if;
  select coalesce(sum(amount),0) into v_refunds from evidence_events
   where order_id=o.order_id and event_type='customer_refund' and terminal_status='succeeded';
  select coalesce(sum(amount),0) into v_credits from evidence_events
   where order_id=o.order_id and event_type='supplier_credit' and terminal_status='succeeded';
  if exists(select 1 from evidence_events where order_id=o.order_id
      and terminal_status='succeeded' and upper(trim(currency)) <> upper(trim(o.currency))) then
    raise exception 'verified evidence currency mismatch';
  end if;
  if v_refunds > o.sale_amount or v_credits > o.supplier_cost then
    raise exception 'verified evidence exceeds order economics';
  end if;
  v_profit := (o.sale_amount-v_refunds)-(o.supplier_cost-v_credits);
  select coalesce(sum(profit_delta_syp),0) / 100 into v_previous_profit
    from profit_history where order_id=o.order_id;
  if not exists(select 1 from profit_history where order_id=o.order_id) then
    v_previous_profit := o.original_profit;
  end if;
  v_entitlement := case when o.original_profit <= 0 then 0
    else least(o.original_points, floor(o.original_points * greatest(v_profit,0) / o.original_profit)) end;
  select coalesce(sum(points_reversed),0) into v_already_reversed
    from correction_events where order_id=o.order_id;
  v_reverse := greatest(0,o.original_points-v_entitlement-v_already_reversed);
  v_take := least(m.available_points,v_reverse);
  v_due := v_reverse-v_take;
  insert into correction_events(event_key,order_id,source_event_key,corrected_profit,
    points_entitlement,points_reversed,recovery_due_added)
  values(p_event_key,o.order_id,p_source_key,v_profit,v_entitlement,v_reverse,v_due);
  update members set available_points=available_points-v_take,
    recovery_due_points=recovery_due_points+v_due where user_id=o.user_id;
  insert into profit_history(event_key,order_id,user_id,profit_delta_syp)
  values('profit:'||p_event_key,o.order_id,o.user_id,
    (v_profit - v_previous_profit) * 100);
  update members set tier_code=case when
    (select coalesce(sum(profit_delta_syp),0) from profit_history
      where user_id=o.user_id and created_at >= now()-interval '365 days')
      >= o.silver_threshold_syp then 'silver' else 'bronze' end
  where user_id=o.user_id;
  return 'corrected';
end $$;

insert into members(user_id,available_points) values ('member-1',5);
insert into orders(order_id,user_id,sale_amount,supplier_cost,original_profit,original_points)
values ('order-1','member-1',20,10,10,20),
       ('order-2','member-1',10,5,5,10),
       ('order-tier','member-1',150,40,110,20);
insert into profit_history(event_key,order_id,user_id,profit_delta_syp)
values ('profit:realized:order-1','order-1','member-1',1000),
       ('profit:realized:order-tier','order-tier','member-1',11000);

-- First verified partial refund halves profit and entitlement; spent points become recovery due.
insert into evidence_events(event_key,order_id,event_type,amount,currency,terminal_status)
values ('refund-1','order-1','customer_refund',5,'USD','succeeded'),
       ('refund-other','order-2','customer_refund',1,'USD','succeeded');
select apply_verified_correction('correction-1','refund-1');
do $$ begin
  if (select available_points from members where user_id='member-1') <> 0
    or (select recovery_due_points from members where user_id='member-1') <> 5
    or (select corrected_profit from correction_events where event_key='correction-1') <> 5
    or (select points_entitlement from correction_events where event_key='correction-1') <> 10
  then raise exception 'FAIL partial refund / recovery due'; end if;
end $$;

-- Replaying the same event has no second effect; changing payload under same key is rejected.
select apply_verified_correction('correction-1','refund-1');
do $$ begin
  begin
    perform apply_verified_correction('correction-1','refund-other');
    raise exception 'FAIL changed payload accepted';
  exception when raise_exception then
    if sqlerrm='FAIL changed payload accepted' then raise; end if;
    if sqlerrm not like '%idempotency key payload mismatch%' then raise; end if;
  end;
end $$;

-- Second partial refund reduces entitlement to zero; total reversal remains capped at original 20.
insert into evidence_events(event_key,order_id,event_type,amount,currency,terminal_status)
values ('refund-2','order-1','customer_refund',5,'USD','succeeded');
select apply_verified_correction('correction-2','refund-2');
do $$ begin
  if (select sum(points_reversed) from correction_events where order_id='order-1') <> 20
    or (select recovery_due_points from members where user_id='member-1') <> 15
    or (select available_points from members where user_id='member-1') < 0
    or (select corrected_profit from correction_events where event_key='correction-2') <> 0
  then raise exception 'FAIL cumulative partial refunds / reversal cap'; end if;
end $$;

-- Supplier credit is separately evidenced, changes profit/tier history, and mints no extra points.
insert into evidence_events(event_key,order_id,event_type,amount,currency,terminal_status)
values ('supplier-credit-1','order-1','supplier_credit',2,'USD','succeeded');
select apply_verified_correction('correction-3','supplier-credit-1');
do $$ begin
  if (select corrected_profit from correction_events where event_key='correction-3') <> 2
    or (select points_reversed from correction_events where event_key='correction-3') <> 0
    or (select sum(points_reversed) from correction_events where order_id='order-1') <> 20
  then raise exception 'FAIL supplier credit must not mint points or over-reverse'; end if;
end $$;

-- Rolling 365-day tier recalculates downward and upward from signed corrected profit.
insert into evidence_events(event_key,order_id,event_type,amount,currency,terminal_status)
values ('tier-refund','order-tier','customer_refund',30,'USD','succeeded');
select apply_verified_correction('tier-correction-down','tier-refund');
do $$ begin
  if (select tier_code from members where user_id='member-1') <> 'bronze' then
    raise exception 'FAIL tier did not fall below the 10,000 SYP Silver threshold'; end if;
end $$;
insert into evidence_events(event_key,order_id,event_type,amount,currency,terminal_status)
values ('tier-supplier-credit','order-tier','supplier_credit',30,'USD','succeeded');
select apply_verified_correction('tier-correction-up','tier-supplier-credit');
do $$ begin
  if (select tier_code from members where user_id='member-1') <> 'silver' then
    raise exception 'FAIL tier did not recover after verified profit credit'; end if;
end $$;

-- An over-limit verified refund must fail atomically without ledger/projection writes.
insert into evidence_events(event_key,order_id,event_type,amount,currency,terminal_status)
values ('refund-over-limit','order-1','customer_refund',100,'USD','succeeded');
do $$ declare v_before_due numeric; v_before_available numeric; v_before_events integer;
begin
  select recovery_due_points,available_points into v_before_due,v_before_available
    from members where user_id='member-1';
  select count(*) into v_before_events from correction_events;
  begin
    perform apply_verified_correction('correction-over-limit','refund-over-limit');
    raise exception 'FAIL over-limit correction accepted';
  exception when raise_exception then
    if sqlerrm='FAIL over-limit correction accepted' then raise; end if;
    if sqlerrm not like '%verified evidence exceeds order economics%' then raise; end if;
  end;
  if (select recovery_due_points from members where user_id='member-1') <> v_before_due
    or (select available_points from members where user_id='member-1') <> v_before_available
    or (select count(*) from correction_events) <> v_before_events
    or exists(select 1 from profit_history where event_key='profit:correction-over-limit') then
    raise exception 'FAIL failed correction leaked partial writes';
  end if;
end $$;

-- Successful evidence in a different currency is rejected before any correction write.
insert into evidence_events(event_key,order_id,event_type,amount,currency,terminal_status)
values ('refund-wrong-currency','order-2','customer_refund',1,'EUR','succeeded');
do $$ declare v_before_events integer;
begin
  select count(*) into v_before_events from correction_events;
  begin
    perform apply_verified_correction('correction-wrong-currency','refund-wrong-currency');
    raise exception 'FAIL mismatched currency accepted';
  exception when raise_exception then
    if sqlerrm='FAIL mismatched currency accepted' then raise; end if;
    if sqlerrm not like '%verified evidence currency mismatch%' then raise; end if;
  end;
  if (select count(*) from correction_events) <> v_before_events
    or exists(select 1 from profit_history where event_key='profit:correction-wrong-currency') then
    raise exception 'FAIL currency mismatch leaked correction writes';
  end if;
end $$;

-- Pending/failed refund evidence cannot alter profit or points.
insert into evidence_events(event_key,order_id,event_type,amount,currency,terminal_status)
values ('refund-pending','order-1','customer_refund',1,'USD','pending'),
       ('refund-failed','order-1','customer_refund',1,'USD','failed');
select apply_verified_correction('correction-pending','refund-pending');
select apply_verified_correction('correction-failed','refund-failed');
do $$ begin
  if exists(select 1 from correction_events where event_key in ('correction-pending','correction-failed')) then
    raise exception 'FAIL nonterminal refund created correction'; end if;
end $$;

-- Unallocated supplier credit / wrong order evidence is naturally scoped by order_id.
-- No supplier cash-settlement state exists in this model or participates in correction logic.

rollback;
select 'BARAN CLUB realized-profit correction contract model: PASS' as result;
