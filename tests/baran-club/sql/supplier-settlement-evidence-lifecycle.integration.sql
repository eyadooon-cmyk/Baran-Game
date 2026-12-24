\set ON_ERROR_STOP on
-- Disposable PostgreSQL contract only. This does not create or alter production objects.
-- Models append-only supplier settlement evidence and batch-to-order allocations.

create schema baran_club_settlement_test;

create table baran_club_settlement_test.events (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null,
  batch_key text not null,
  source_event_key text not null unique,
  status text not null check (status in ('pending','settled','reversed')),
  currency text not null check (currency in ('USD','SYP')),
  total_amount numeric(20,6) not null check (total_amount > 0),
  prior_event_id uuid references baran_club_settlement_test.events(id),
  created_at timestamptz not null default now(),
  check (
    (status='pending' and prior_event_id is null) or
    (status in ('settled','reversed') and prior_event_id is not null)
  )
);

create unique index one_settlement_per_pending_event
  on baran_club_settlement_test.events(prior_event_id)
  where status='settled';

create unique index one_reversal_per_settled_event
  on baran_club_settlement_test.events(prior_event_id)
  where status='reversed';

create table baran_club_settlement_test.allocations (
  event_id uuid not null references baran_club_settlement_test.events(id),
  order_id uuid not null,
  amount numeric(20,6) not null check (amount > 0),
  primary key(event_id,order_id)
);

create function baran_club_settlement_test.reject_mutation()
returns trigger language plpgsql set search_path=''
as $$
begin
  raise exception 'settlement evidence is append-only';
end;
$$;

create trigger settlement_events_no_update_delete
before update or delete on baran_club_settlement_test.events
for each row execute function baran_club_settlement_test.reject_mutation();

create trigger settlement_allocations_no_update_delete
before update or delete on baran_club_settlement_test.allocations
for each row execute function baran_club_settlement_test.reject_mutation();

create function baran_club_settlement_test.append_event(
  p_supplier_id uuid,
  p_batch_key text,
  p_source_event_key text,
  p_status text,
  p_currency text,
  p_total numeric,
  p_prior_event_id uuid,
  p_allocations jsonb
) returns uuid
language plpgsql
set search_path=''
as $$
declare
  v_id uuid;
  v_existing baran_club_settlement_test.events%rowtype;
  v_prior baran_club_settlement_test.events%rowtype;
  v_sum numeric(20,6);
  v_alloc_count integer;
begin
  if p_status not in ('pending','settled','reversed') then
    raise exception 'unknown settlement state is not authoritative';
  end if;
  if nullif(btrim(coalesce(p_batch_key,'')),'') is null
     or nullif(btrim(coalesce(p_source_event_key,'')),'') is null then
    raise exception 'settlement batch and source event keys are required';
  end if;
  if p_total is null or p_total <= 0 or p_currency not in ('USD','SYP') then
    raise exception 'invalid settlement amount or currency';
  end if;
  if jsonb_typeof(p_allocations) <> 'array' or jsonb_array_length(p_allocations)=0 then
    raise exception 'explicit order allocations are required';
  end if;

  -- Serialize identical source-event replays before the lookup/insert boundary.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_source_event_key,0)
  );

  select * into v_existing
    from baran_club_settlement_test.events
   where source_event_key=p_source_event_key;
  if found then
    if v_existing.supplier_id<>p_supplier_id or v_existing.batch_key<>p_batch_key
       or v_existing.status<>p_status or v_existing.currency<>p_currency
       or v_existing.total_amount<>p_total
       or v_existing.prior_event_id is distinct from p_prior_event_id then
      raise exception 'idempotency key reused with conflicting settlement evidence';
    end if;
    if exists (
      select 1 from baran_club_settlement_test.allocations a
      where a.event_id=v_existing.id
        and not exists (
          select 1 from jsonb_to_recordset(p_allocations) x(order_id uuid, amount numeric)
          where x.order_id=a.order_id and x.amount=a.amount
        )
    ) or exists (
      select 1 from jsonb_to_recordset(p_allocations) x(order_id uuid, amount numeric)
      where not exists (
        select 1 from baran_club_settlement_test.allocations a
        where a.event_id=v_existing.id and a.order_id=x.order_id and a.amount=x.amount
      )
    ) then
      raise exception 'idempotency key reused with conflicting order allocations';
    end if;
    return v_existing.id;
  end if;

  if p_status='pending' then
    if p_prior_event_id is not null then raise exception 'pending event cannot reference a prior event'; end if;
  else
    select * into v_prior from baran_club_settlement_test.events
     where id=p_prior_event_id for update;
    if not found or v_prior.supplier_id<>p_supplier_id or v_prior.batch_key<>p_batch_key
       or v_prior.currency<>p_currency or v_prior.total_amount<>p_total then
      raise exception 'prior settlement event does not match supplier batch and amount';
    end if;
    if p_status='settled' and v_prior.status<>'pending' then
      raise exception 'settled event must follow pending evidence';
    end if;
    if p_status='reversed' and v_prior.status<>'settled' then
      raise exception 'reversal must reference settled evidence';
    end if;
    if exists (
      select 1 from baran_club_settlement_test.allocations a
      where a.event_id=v_prior.id
        and not exists (
          select 1 from jsonb_to_recordset(p_allocations) x(order_id uuid, amount numeric)
          where x.order_id=a.order_id and x.amount=a.amount
        )
    ) or exists (
      select 1 from jsonb_to_recordset(p_allocations) x(order_id uuid, amount numeric)
      where not exists (
        select 1 from baran_club_settlement_test.allocations a
        where a.event_id=v_prior.id and a.order_id=x.order_id and a.amount=x.amount
      )
    ) then
      raise exception 'settlement correction must preserve the exact order allocation';
    end if;
  end if;

  select coalesce(sum(x.amount),0),count(*)
    into v_sum,v_alloc_count
    from jsonb_to_recordset(p_allocations) x(order_id uuid, amount numeric);
  if v_sum<>p_total or v_alloc_count<>(select count(distinct x.order_id)
      from jsonb_to_recordset(p_allocations) x(order_id uuid, amount numeric)) then
    raise exception 'allocation rows must be unique and sum exactly to the batch amount';
  end if;

  insert into baran_club_settlement_test.events(
    supplier_id,batch_key,source_event_key,status,currency,total_amount,prior_event_id
  ) values (
    p_supplier_id,p_batch_key,p_source_event_key,p_status,p_currency,p_total,p_prior_event_id
  ) returning id into v_id;

  insert into baran_club_settlement_test.allocations(event_id,order_id,amount)
  select v_id,x.order_id,x.amount
    from jsonb_to_recordset(p_allocations) x(order_id uuid, amount numeric);

  return v_id;
end;
$$;

do $$
declare
  v_supplier uuid := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  v_order_a uuid := '11111111-1111-1111-1111-111111111111';
  v_order_b uuid := '22222222-2222-2222-2222-222222222222';
  v_alloc jsonb := '[{"order_id":"11111111-1111-1111-1111-111111111111","amount":60},{"order_id":"22222222-2222-2222-2222-222222222222","amount":40}]'::jsonb;
  v_pending uuid;
  v_settled uuid;
  v_duplicate uuid;
  v_reversed uuid;
  v_count integer;
begin
  v_pending:=baran_club_settlement_test.append_event(
    v_supplier,'batch-2026-001','source-pending-001','pending','USD',100,null,v_alloc
  );
  v_settled:=baran_club_settlement_test.append_event(
    v_supplier,'batch-2026-001','source-settled-001','settled','USD',100,v_pending,v_alloc
  );
  v_duplicate:=baran_club_settlement_test.append_event(
    v_supplier,'batch-2026-001','source-settled-001','settled','USD',100,v_pending,v_alloc
  );
  if v_duplicate<>v_settled then raise exception 'FAIL: replay created a second settlement event'; end if;

  begin
    perform baran_club_settlement_test.append_event(
      v_supplier,'batch-2026-001','source-settled-001','settled','USD',100,v_pending,
      '[{"order_id":"11111111-1111-1111-1111-111111111111","amount":50},{"order_id":"22222222-2222-2222-2222-222222222222","amount":50}]'::jsonb
    );
    raise exception 'FAIL: idempotency replay accepted conflicting order allocations';
  exception when raise_exception then
    if sqlerrm='FAIL: idempotency replay accepted conflicting order allocations' then raise; end if;
    if sqlerrm<>'idempotency key reused with conflicting order allocations' then raise; end if;
  end;

  select count(*) into v_count from baran_club_settlement_test.events;
  if v_count<>2 then raise exception 'FAIL: idempotent replay duplicated evidence'; end if;

  v_reversed:=baran_club_settlement_test.append_event(
    v_supplier,'batch-2026-001','source-reversal-001','reversed','USD',100,v_settled,v_alloc
  );

  begin
    perform baran_club_settlement_test.append_event(
      v_supplier,'batch-2026-001','source-reversal-002','reversed','USD',100,v_settled,v_alloc
    );
    raise exception 'FAIL: second reversal was accepted';
  exception when unique_violation then null;
  end;

  begin
    perform baran_club_settlement_test.append_event(
      v_supplier,'batch-2026-002','   ','pending','USD',10,null,
      '[{"order_id":"11111111-1111-1111-1111-111111111111","amount":10}]'::jsonb
    );
    raise exception 'FAIL: blank source event key was accepted';
  exception when raise_exception then
    if sqlerrm='FAIL: blank source event key was accepted' then raise; end if;
    if sqlerrm<>'settlement batch and source event keys are required' then raise; end if;
  end;

  begin
    perform baran_club_settlement_test.append_event(
      v_supplier,'batch-2026-002','source-unknown-001','unknown','USD',10,null,
      '[{"order_id":"11111111-1111-1111-1111-111111111111","amount":10}]'::jsonb
    );
    raise exception 'FAIL: unknown state was accepted as evidence';
  exception when raise_exception then
    if sqlerrm='FAIL: unknown state was accepted as evidence' then raise; end if;
    if sqlerrm<>'unknown settlement state is not authoritative' then raise; end if;
  end;

  begin
    update baran_club_settlement_test.events set status='settled' where id=v_pending;
    raise exception 'FAIL: evidence update was accepted';
  exception when raise_exception then
    if sqlerrm='FAIL: evidence update was accepted' then raise; end if;
    if sqlerrm<>'settlement evidence is append-only' then raise; end if;
  end;

  begin
    delete from baran_club_settlement_test.allocations where event_id=v_settled;
    raise exception 'FAIL: allocation deletion was accepted';
  exception when raise_exception then
    if sqlerrm='FAIL: allocation deletion was accepted' then raise; end if;
    if sqlerrm<>'settlement evidence is append-only' then raise; end if;
  end;

  if (select count(*) from baran_club_settlement_test.allocations where event_id=v_reversed)<>2 then
    raise exception 'FAIL: reversal lost order-level allocations';
  end if;
end;
$$;

drop schema baran_club_settlement_test cascade;
select 'BARAN CLUB supplier settlement evidence lifecycle contract: PASS' as result;
