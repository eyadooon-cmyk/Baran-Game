\set ON_ERROR_STOP on
-- Isolated evidence-ledger contract model. NOT production schema/RPC integration.
-- Amounts are already converted by a trusted evidence adapter using immutable FX snapshots.
create schema baran_refund_evidence_contract;

create table baran_refund_evidence_contract.orders (
  order_id uuid primary key,
  user_id uuid not null,
  original_payment_id uuid not null,
  supplier_id text not null,
  supplier_order_reference text not null,
  original_net_sale_usd numeric(20,6) not null check (original_net_sale_usd >= 0),
  original_supplier_cost_usd numeric(20,6) not null check (original_supplier_cost_usd >= 0),
  last_corrected_profit_usd numeric(20,6) not null,
  unique(order_id,user_id,original_payment_id)
);

create table baran_refund_evidence_contract.customer_refunds (
  event_id bigint generated always as identity primary key,
  order_id uuid not null references baran_refund_evidence_contract.orders(order_id),
  user_id uuid not null,
  original_payment_id uuid not null,
  source_event_id text not null unique,
  idempotency_key text not null unique,
  wallet_credit_transaction_id uuid not null unique,
  amount_usd numeric(20,6) not null check(amount_usd > 0),
  source_kind text not null check(source_kind='confirmed_wallet_credit'),
  created_at timestamptz not null default now(),
  foreign key(order_id,user_id,original_payment_id)
    references baran_refund_evidence_contract.orders(order_id,user_id,original_payment_id)
);

create table baran_refund_evidence_contract.supplier_recoveries (
  event_id bigint generated always as identity primary key,
  order_id uuid not null references baran_refund_evidence_contract.orders(order_id),
  supplier_id text not null,
  supplier_order_reference text not null,
  source_event_id text not null unique,
  idempotency_key text not null unique,
  amount_usd numeric(20,6) not null check(amount_usd > 0),
  source_kind text not null check(source_kind='confirmed_supplier_credit'),
  finality text not null check(finality='confirmed_final'),
  created_at timestamptz not null default now()
);

create table baran_refund_evidence_contract.profit_corrections (
  correction_id bigint generated always as identity primary key,
  order_id uuid not null references baran_refund_evidence_contract.orders(order_id),
  customer_refund_total_usd numeric(20,6) not null,
  supplier_recovery_total_usd numeric(20,6) not null,
  corrected_profit_usd numeric(20,6) not null,
  profit_delta_usd numeric(20,6) not null,
  caused_by text not null,
  created_at timestamptz not null default now()
);

create function baran_refund_evidence_contract.reject_history_mutation()
returns trigger language plpgsql as $body$
begin
  raise exception 'refund evidence history is append-only';
end $body$;

create trigger customer_refunds_append_only
before update or delete on baran_refund_evidence_contract.customer_refunds
for each row execute function baran_refund_evidence_contract.reject_history_mutation();
create trigger supplier_recoveries_append_only
before update or delete on baran_refund_evidence_contract.supplier_recoveries
for each row execute function baran_refund_evidence_contract.reject_history_mutation();
create trigger profit_corrections_append_only
before update or delete on baran_refund_evidence_contract.profit_corrections
for each row execute function baran_refund_evidence_contract.reject_history_mutation();

create function baran_refund_evidence_contract.recalculate(p_order_id uuid,p_cause text)
returns numeric language plpgsql as $$
declare v_order baran_refund_evidence_contract.orders%rowtype;
  v_refunds numeric(20,6); v_recoveries numeric(20,6); v_profit numeric(20,6);
begin
  select * into v_order from baran_refund_evidence_contract.orders
   where order_id=p_order_id for update;
  if not found then raise exception 'order not found'; end if;
  select coalesce(sum(amount_usd),0) into v_refunds
    from baran_refund_evidence_contract.customer_refunds where order_id=p_order_id;
  select coalesce(sum(amount_usd),0) into v_recoveries
    from baran_refund_evidence_contract.supplier_recoveries where order_id=p_order_id;
  if v_refunds>v_order.original_net_sale_usd then raise exception 'customer refund exceeds original net sale'; end if;
  if v_recoveries>v_order.original_supplier_cost_usd then raise exception 'supplier recovery exceeds original supplier cost'; end if;
  v_profit:=v_order.original_net_sale_usd-v_refunds-(v_order.original_supplier_cost_usd-v_recoveries);
  if v_profit<>v_order.last_corrected_profit_usd then
    insert into baran_refund_evidence_contract.profit_corrections
      (order_id,customer_refund_total_usd,supplier_recovery_total_usd,
       corrected_profit_usd,profit_delta_usd,caused_by)
    values(p_order_id,v_refunds,v_recoveries,v_profit,
           v_profit-v_order.last_corrected_profit_usd,p_cause);
    update baran_refund_evidence_contract.orders
       set last_corrected_profit_usd=v_profit where order_id=p_order_id;
  end if;
  return v_profit;
end $$;

create function baran_refund_evidence_contract.record_customer_refund(
  p_order_id uuid,p_user_id uuid,p_payment_id uuid,p_source_event_id text,
  p_idempotency_key text,p_wallet_credit_id uuid,p_amount_usd numeric,p_source_kind text
) returns numeric language plpgsql as $$
declare v_existing baran_refund_evidence_contract.customer_refunds%rowtype;
begin
  perform 1 from baran_refund_evidence_contract.orders
   where order_id=p_order_id and user_id=p_user_id and original_payment_id=p_payment_id
   for update;
  if not found then raise exception 'order/user/original payment mismatch'; end if;
  select * into v_existing from baran_refund_evidence_contract.customer_refunds
   where idempotency_key=p_idempotency_key or source_event_id=p_source_event_id;
  if found then
    if v_existing.order_id<>p_order_id or v_existing.user_id<>p_user_id
       or v_existing.original_payment_id<>p_payment_id or v_existing.amount_usd<>p_amount_usd
       or v_existing.wallet_credit_transaction_id<>p_wallet_credit_id
       or v_existing.source_event_id<>p_source_event_id
       or v_existing.source_kind<>p_source_kind then
      raise exception 'customer refund idempotency/source payload mismatch';
    end if;
    return (select last_corrected_profit_usd from baran_refund_evidence_contract.orders where order_id=p_order_id);
  end if;
  if p_source_kind<>'confirmed_wallet_credit' then raise exception 'customer refund is not confirmed wallet credit'; end if;
  if p_amount_usd is null or p_amount_usd<=0 then raise exception 'invalid refund amount'; end if;
  insert into baran_refund_evidence_contract.customer_refunds
    (order_id,user_id,original_payment_id,source_event_id,idempotency_key,
     wallet_credit_transaction_id,amount_usd,source_kind)
  values(p_order_id,p_user_id,p_payment_id,p_source_event_id,p_idempotency_key,
         p_wallet_credit_id,p_amount_usd,p_source_kind);
  return baran_refund_evidence_contract.recalculate(p_order_id,p_source_event_id);
end $$;

create function baran_refund_evidence_contract.record_supplier_recovery(
  p_order_id uuid,p_supplier_id text,p_supplier_order_reference text,
  p_source_event_id text,p_idempotency_key text,p_amount_usd numeric,
  p_source_kind text,p_finality text
) returns numeric language plpgsql as $$
declare v_existing baran_refund_evidence_contract.supplier_recoveries%rowtype;
begin
  perform 1 from baran_refund_evidence_contract.orders
   where order_id=p_order_id and supplier_id=p_supplier_id
     and supplier_order_reference=p_supplier_order_reference for update;
  if not found then raise exception 'supplier/order reference mismatch'; end if;
  select * into v_existing from baran_refund_evidence_contract.supplier_recoveries
   where idempotency_key=p_idempotency_key or source_event_id=p_source_event_id;
  if found then
    if v_existing.order_id<>p_order_id or v_existing.supplier_id<>p_supplier_id
       or v_existing.supplier_order_reference<>p_supplier_order_reference
       or v_existing.amount_usd<>p_amount_usd or v_existing.source_kind<>p_source_kind
       or v_existing.finality<>p_finality or v_existing.source_event_id<>p_source_event_id then
      raise exception 'supplier recovery idempotency/source payload mismatch';
    end if;
    return (select last_corrected_profit_usd from baran_refund_evidence_contract.orders where order_id=p_order_id);
  end if;
  if p_source_kind<>'confirmed_supplier_credit' or p_finality<>'confirmed_final'
     then raise exception 'supplier recovery evidence is not final confirmed supplier credit'; end if;
  if coalesce(length(btrim(p_supplier_id)),0)=0
     or coalesce(length(btrim(p_supplier_order_reference)),0)=0 then
    raise exception 'supplier/order reference required';
  end if;
  if p_amount_usd is null or p_amount_usd<=0 then raise exception 'invalid recovery amount'; end if;
  insert into baran_refund_evidence_contract.supplier_recoveries
    (order_id,supplier_id,supplier_order_reference,source_event_id,idempotency_key,
     amount_usd,source_kind,finality)
  values(p_order_id,p_supplier_id,p_supplier_order_reference,p_source_event_id,
         p_idempotency_key,p_amount_usd,p_source_kind,p_finality);
  return baran_refund_evidence_contract.recalculate(p_order_id,p_source_event_id);
end $$;

-- Synthetic fixtures only.
insert into baran_refund_evidence_contract.orders
(order_id,user_id,original_payment_id,supplier_id,supplier_order_reference,original_net_sale_usd,original_supplier_cost_usd,last_corrected_profit_usd)
values
('a2900000-0000-4000-8000-000000000101','a1900000-0000-4000-8000-000000000101','a3900000-0000-4000-8000-000000000101','HOMSCARD','HC-ORDER-101',100,70,30),
('a2900000-0000-4000-8000-000000000102','a1900000-0000-4000-8000-000000000102','a3900000-0000-4000-8000-000000000102','HOMSCARD','HC-ORDER-102',10,6,4);

do $$
declare v numeric; n integer;
begin
  -- Partial refunds: R=20 then R=15; profit falls 30 -> 10 -> -5.
  v:=baran_refund_evidence_contract.record_customer_refund(
   'a2900000-0000-4000-8000-000000000101','a1900000-0000-4000-8000-000000000101',
   'a3900000-0000-4000-8000-000000000101','wallet-event-101','idem-refund-101',
   'a4900000-0000-4000-8000-000000000101',20,'confirmed_wallet_credit');
  if v<>10 then raise exception 'FAIL first partial refund profit %',v; end if;
  v:=baran_refund_evidence_contract.record_customer_refund(
   'a2900000-0000-4000-8000-000000000101','a1900000-0000-4000-8000-000000000101',
   'a3900000-0000-4000-8000-000000000101','wallet-event-102','idem-refund-102',
   'a4900000-0000-4000-8000-000000000102',15,'confirmed_wallet_credit');
  if v<>-5 then raise exception 'FAIL second partial refund profit %',v; end if;

  -- Exact full refund cap accepted; one cent over rejected atomically.
  v:=baran_refund_evidence_contract.record_customer_refund(
   'a2900000-0000-4000-8000-000000000102','a1900000-0000-4000-8000-000000000102',
   'a3900000-0000-4000-8000-000000000102','wallet-event-103','idem-refund-103',
   'a4900000-0000-4000-8000-000000000103',10,'confirmed_wallet_credit');
  if v<>-6 then raise exception 'FAIL exact full refund profit %',v; end if;
  begin
    perform baran_refund_evidence_contract.record_customer_refund(
     'a2900000-0000-4000-8000-000000000102','a1900000-0000-4000-8000-000000000102',
     'a3900000-0000-4000-8000-000000000102','wallet-event-104','idem-refund-104',
     'a4900000-0000-4000-8000-000000000104',0.01,'confirmed_wallet_credit');
    raise exception 'FAIL over-refund accepted';
  exception when raise_exception then
    if sqlerrm='FAIL over-refund accepted' then raise; end if;
    if sqlerrm<>'customer refund exceeds original net sale' then raise; end if;
  end;
  select count(*) into n from baran_refund_evidence_contract.customer_refunds where order_id='a2900000-0000-4000-8000-000000000102';
  if n<>1 then raise exception 'FAIL over-refund inserted partial row'; end if;

  -- Exact replay does not add a row or change profit; changed payload fails.
  v:=baran_refund_evidence_contract.record_customer_refund(
   'a2900000-0000-4000-8000-000000000101','a1900000-0000-4000-8000-000000000101',
   'a3900000-0000-4000-8000-000000000101','wallet-event-102','idem-refund-102',
   'a4900000-0000-4000-8000-000000000102',15,'confirmed_wallet_credit');
  if v<>-5 then raise exception 'FAIL replay changed profit'; end if;
  begin
    perform baran_refund_evidence_contract.record_customer_refund(
     'a2900000-0000-4000-8000-000000000101','a1900000-0000-4000-8000-000000000101',
     'a3900000-0000-4000-8000-000000000101','wallet-event-102','idem-refund-102',
     'a4900000-0000-4000-8000-000000000102',16,'confirmed_wallet_credit');
    raise exception 'FAIL altered idempotency payload accepted';
  exception when raise_exception then
    if sqlerrm='FAIL altered idempotency payload accepted' then raise; end if;
    if sqlerrm<>'customer refund idempotency/source payload mismatch' then raise; end if;
  end;

  -- Customer refund source cannot be reused as supplier recovery evidence.
  begin
    perform baran_refund_evidence_contract.record_supplier_recovery(
     'a2900000-0000-4000-8000-000000000101','HOMSCARD','HC-ORDER-101',
     'wallet-event-101','idem-supplier-101',20,'confirmed_wallet_credit','confirmed_final');
    raise exception 'FAIL customer refund was accepted as supplier recovery';
  exception when raise_exception then
    if sqlerrm='FAIL customer refund was accepted as supplier recovery' then raise; end if;
    if sqlerrm<>'supplier recovery evidence is not final confirmed supplier credit' then raise; end if;
  end;

  -- Pending supplier credit is ignored/rejected; only final supplier evidence is accepted.
  begin
    perform baran_refund_evidence_contract.record_supplier_recovery(
     'a2900000-0000-4000-8000-000000000101','HOMSCARD','HC-ORDER-101',
     'supplier-pending-101','idem-supplier-pending-101',10,'confirmed_supplier_credit','pending');
    raise exception 'FAIL pending supplier credit accepted';
  exception when raise_exception then
    if sqlerrm='FAIL pending supplier credit accepted' then raise; end if;
    if sqlerrm<>'supplier recovery evidence is not final confirmed supplier credit' then raise; end if;
  end;

  -- Confirmed supplier credit is independent: K=25 increases corrected profit -5 -> 20.
  v:=baran_refund_evidence_contract.record_supplier_recovery(
   'a2900000-0000-4000-8000-000000000101','HOMSCARD','HC-ORDER-101',
   'supplier-credit-101','idem-supplier-credit-101',25,'confirmed_supplier_credit','confirmed_final');
  if v<>20 then raise exception 'FAIL supplier recovery correction %',v; end if;

  -- Cross-supplier or wrong supplier-order reference evidence is rejected.
  begin
    perform baran_refund_evidence_contract.record_supplier_recovery(
     'a2900000-0000-4000-8000-000000000101','OTHER-SUPPLIER','HC-ORDER-101',
     'supplier-wrong-owner-101','idem-supplier-wrong-owner-101',5,'confirmed_supplier_credit','confirmed_final');
    raise exception 'FAIL cross-supplier evidence accepted';
  exception when raise_exception then
    if sqlerrm='FAIL cross-supplier evidence accepted' then raise; end if;
    if sqlerrm<>'supplier/order reference mismatch' then raise; end if;
  end;

  -- Supplier recovery cannot exceed the immutable original cost.
  begin
    perform baran_refund_evidence_contract.record_supplier_recovery(
     'a2900000-0000-4000-8000-000000000101','HOMSCARD','HC-ORDER-101',
     'supplier-credit-over-101','idem-supplier-over-101',46,'confirmed_supplier_credit','confirmed_final');
    raise exception 'FAIL over-recovery accepted';
  exception when raise_exception then
    if sqlerrm='FAIL over-recovery accepted' then raise; end if;
    if sqlerrm<>'supplier recovery exceeds original supplier cost' then raise; end if;
  end;
  select count(*) into n from baran_refund_evidence_contract.supplier_recoveries where order_id='a2900000-0000-4000-8000-000000000101';
  if n<>1 then raise exception 'FAIL over-recovery inserted row'; end if;

  -- Order independence: same R=20 and K=25, but K arrives first on a second fixture.
  insert into baran_refund_evidence_contract.orders
   (order_id,user_id,original_payment_id,supplier_id,supplier_order_reference,original_net_sale_usd,original_supplier_cost_usd,last_corrected_profit_usd)
  values('a2900000-0000-4000-8000-000000000103','a1900000-0000-4000-8000-000000000103',
   'a3900000-0000-4000-8000-000000000103','HOMSCARD','HC-ORDER-103',100,70,30);
  v:=baran_refund_evidence_contract.record_supplier_recovery(
   'a2900000-0000-4000-8000-000000000103','HOMSCARD','HC-ORDER-103',
   'supplier-credit-103','idem-supplier-credit-103',25,'confirmed_supplier_credit','confirmed_final');
  v:=baran_refund_evidence_contract.record_customer_refund(
   'a2900000-0000-4000-8000-000000000103','a1900000-0000-4000-8000-000000000103',
   'a3900000-0000-4000-8000-000000000103','wallet-event-103b','idem-refund-103b',
   'a4900000-0000-4000-8000-000000000103b',20,'confirmed_wallet_credit');
  if v<>35 then raise exception 'FAIL recovery-first order independence %',v; end if;

  -- Evidence and correction history cannot be edited or deleted.
  begin
    update baran_refund_evidence_contract.customer_refunds set amount_usd=1
     where source_event_id='wallet-event-101';
    raise exception 'FAIL customer refund event was mutable';
  exception when raise_exception then
    if sqlerrm='FAIL customer refund event was mutable' then raise; end if;
    if sqlerrm<>'refund evidence history is append-only' then raise; end if;
  end;
  begin
    delete from baran_refund_evidence_contract.supplier_recoveries
     where source_event_id='supplier-credit-101';
    raise exception 'FAIL supplier recovery event was deletable';
  exception when raise_exception then
    if sqlerrm='FAIL supplier recovery event was deletable' then raise; end if;
    if sqlerrm<>'refund evidence history is append-only' then raise; end if;
  end;
  begin
    update baran_refund_evidence_contract.profit_corrections set profit_delta_usd=0
     where order_id='a2900000-0000-4000-8000-000000000101';
    raise exception 'FAIL profit correction event was mutable';
  exception when raise_exception then
    if sqlerrm='FAIL profit correction event was mutable' then raise; end if;
    if sqlerrm<>'refund evidence history is append-only' then raise; end if;
  end;

  -- The existing one-order-refund uniqueness constraint is not touched by this event model.
  if to_regclass('public.wallet_transactions_one_order_refund') is null then
    raise exception 'FAIL existing one-refund-per-order protection is missing';
  end if;
end $$;

select 'BARAN partial refund + supplier recovery evidence contract: PASS (isolated model only)' as result;
