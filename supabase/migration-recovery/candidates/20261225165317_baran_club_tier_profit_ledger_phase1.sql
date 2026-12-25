-- BARAN CLUB phase 1: tiers-only, verified SYP profit ledger.
-- Candidate migration. Apply only after PR checks and disposable production-schema rehearsal.
-- No points, coupons, discounts, redemption, wallet writes, supplier calls, or order repricing.
-- Historical orders are never backfilled. Only a new order status transition to completed
-- after immutable club activation can create an initial membership-profit event.

alter table public.orders
  add column if not exists completed_at timestamptz;

-- Phase one is strictly tiers-only. Enforce points-off in the database so
-- neither the admin UI nor a direct service-role RPC can enable awards.
alter table public.baran_club_controls
  drop constraint if exists baran_club_points_disabled_phase1;
alter table public.baran_club_controls
  add constraint baran_club_points_disabled_phase1
  check (points_enabled = false) not valid;
alter table public.baran_club_controls
  validate constraint baran_club_points_disabled_phase1;

create table if not exists private.baran_club_tier_policy (
  policy_version text not null,
  tier_code text not null,
  tier_label text not null,
  threshold_profit_syp numeric(20,6) not null check (threshold_profit_syp >= 0),
  sort_order smallint not null,
  primary key (policy_version, tier_code),
  unique (policy_version, threshold_profit_syp),
  unique (policy_version, sort_order)
);

insert into private.baran_club_tier_policy
  (policy_version, tier_code, tier_label, threshold_profit_syp, sort_order)
values
  ('baran-club-tiers-v1-2026-12-25','bronze','BRONZE',0,0),
  ('baran-club-tiers-v1-2026-12-25','silver','SILVER',10000,1),
  ('baran-club-tiers-v1-2026-12-25','gold','GOLD',25000,2),
  ('baran-club-tiers-v1-2026-12-25','platinum','PLATINUM',50000,3),
  ('baran-club-tiers-v1-2026-12-25','diamond_vip','DIAMOND VIP',100000,4)
on conflict (policy_version, tier_code) do nothing;

create table if not exists private.baran_club_profit_events (
  event_id bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id),
  user_id uuid not null references auth.users(id),
  policy_version text not null,
  event_kind text not null default 'initial_realization'
    check (event_kind = 'initial_realization'),
  idempotency_key text not null unique,
  signed_profit_syp numeric(20,6) not null,
  sale_syp numeric(20,6) not null,
  supplier_cost_syp numeric(20,6) not null,
  direct_cost_syp numeric(20,6) not null default 0,
  qualification_at timestamptz not null,
  activated_at timestamptz not null,
  payment_transaction_id uuid not null references public.wallet_transactions(id),
  payment_intent_id uuid not null references private.baran_payment_intents(id),
  finance_syp_entry_id uuid not null references public.admin_finance_entries(id),
  finance_usd_entry_id uuid not null references public.admin_finance_entries(id),
  supplier_id uuid not null,
  supplier_reference text not null,
  supplier_cost_amount numeric(20,8) not null,
  supplier_cost_currency text not null check (supplier_cost_currency in ('USD','SYP')),
  supplier_cost_fx_rate numeric(20,6),
  supplier_fx_source_a_id bigint references public.fx_rate_snapshots(id),
  supplier_fx_source_b_id bigint references public.fx_rate_snapshots(id),
  supplier_fx_captured_at timestamptz,
  product_code text not null,
  product_category text not null,
  catalog_group text not null,
  evidence_snapshot jsonb not null,
  evidence_digest text not null check (evidence_digest ~ '^[0-9a-f]{64}
  recorded_at timestamptz not null default clock_timestamp(),
  unique (order_id, policy_version),
  check (direct_cost_syp = 0),
  check (
    (supplier_cost_currency = 'USD'
      and supplier_cost_fx_rate is not null
      and supplier_fx_source_a_id is not null
      and supplier_fx_source_b_id is not null
      and supplier_fx_source_a_id <> supplier_fx_source_b_id
      and supplier_fx_captured_at is not null)
    or
    (supplier_cost_currency = 'SYP'
      and supplier_cost_fx_rate is null
      and supplier_fx_source_a_id is null
      and supplier_fx_source_b_id is null
      and supplier_fx_captured_at is null)
  )
);

create index if not exists baran_club_profit_events_customer_window_idx
  on private.baran_club_profit_events(user_id, qualification_at desc);

create table if not exists private.baran_club_qualification_quarantine (
  quarantine_id bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id),
  policy_version text not null,
  reason text not null,
  evidence_snapshot jsonb not null default '{}'::jsonb,
  observed_at timestamptz not null default clock_timestamp(),
  unique (order_id, policy_version, reason)
);

create or replace function private.baran_club_reject_ledger_mutation()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog
as $$
begin
  raise exception 'BARAN CLUB accounting evidence is append-only'
    using errcode = '55000';
end;
$$;

drop trigger if exists baran_club_profit_events_immutable
  on private.baran_club_profit_events;
create trigger baran_club_profit_events_immutable
before update or delete on private.baran_club_profit_events
for each row execute function private.baran_club_reject_ledger_mutation();

drop trigger if exists baran_club_tier_policy_immutable
  on private.baran_club_tier_policy;
create trigger baran_club_tier_policy_immutable
before update or delete on private.baran_club_tier_policy
for each row execute function private.baran_club_reject_ledger_mutation();

drop trigger if exists baran_club_quarantine_immutable
  on private.baran_club_qualification_quarantine;
create trigger baran_club_quarantine_immutable
before update or delete on private.baran_club_qualification_quarantine
for each row execute function private.baran_club_reject_ledger_mutation();

alter table private.baran_club_tier_policy enable row level security;
alter table private.baran_club_profit_events enable row level security;
alter table private.baran_club_qualification_quarantine enable row level security;

revoke all on table private.baran_club_tier_policy,
  private.baran_club_profit_events,
  private.baran_club_qualification_quarantine
  from public, anon, authenticated, service_role;
revoke all on sequence private.baran_club_profit_events_event_id_seq,
  private.baran_club_qualification_quarantine_quarantine_id_seq
  from public, anon, authenticated, service_role;
revoke all on function private.baran_club_reject_ledger_mutation()
  from public, anon, authenticated, service_role;

-- Once a profit event is posted, its source order, fulfillment, payment,
-- finance, and payment-intent evidence cannot be silently rewritten. The
-- completed-order correction workflow is intentionally not part of phase one.
create or replace function private.baran_club_guard_posted_order_evidence()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $baran_club_guard$
begin
  if tg_table_name = 'orders' then
    if exists (select 1 from private.baran_club_profit_events e where e.order_id = old.id)
       and (
         old.user_id is distinct from new.user_id
         or old.product_code is distinct from new.product_code
         or old.quantity is distinct from new.quantity
         or old.status is distinct from new.status
         or old.payment_currency is distinct from new.payment_currency
         or old.total_price_usd is distinct from new.total_price_usd
         or old.total_price_syp is distinct from new.total_price_syp
         or old.completed_at is distinct from new.completed_at
         or old.supplier_cost_exchange_rate_snapshot is distinct from new.supplier_cost_exchange_rate_snapshot
         or old.supplier_cost_fx_source_a_id is distinct from new.supplier_cost_fx_source_a_id
         or old.supplier_cost_fx_source_b_id is distinct from new.supplier_cost_fx_source_b_id
         or old.supplier_cost_fx_captured_at is distinct from new.supplier_cost_fx_captured_at
       ) then
      raise exception 'baran_club_posted_order_requires_verified_correction'
        using errcode = '55000';
    end if;
    return new;
  elsif tg_table_name = 'order_fulfillment' then
    if exists (select 1 from private.baran_club_profit_events e where e.order_id = old.order_id)
       and (
         old.supplier_id is distinct from new.supplier_id
         or old.supplier_reference is distinct from new.supplier_reference
         or old.supplier_status is distinct from new.supplier_status
         or old.supplier_total_cost is distinct from new.supplier_total_cost
         or old.supplier_cost_currency is distinct from new.supplier_cost_currency
         or old.supplier_cost_exchange_rate is distinct from new.supplier_cost_exchange_rate
         or old.dispatch_state is distinct from new.dispatch_state
         or old.refund_status is distinct from new.refund_status
         or old.refund_transaction_id is distinct from new.refund_transaction_id
       ) then
      raise exception 'baran_club_posted_fulfillment_requires_verified_correction'
        using errcode = '55000';
    end if;
    return new;
  elsif tg_table_name = 'wallet_transactions' then
    if tg_op = 'INSERT' then
      if new.order_id is not null
         and new.transaction_type in ('order_payment','order_refund')
         and exists (select 1 from private.baran_club_profit_events e where e.order_id = new.order_id) then
        raise exception 'baran_club_posted_payment_requires_verified_correction'
          using errcode = '55000';
      end if;
    elsif old.order_id is not null
       and exists (select 1 from private.baran_club_profit_events e where e.order_id = old.order_id)
       and (
         old.user_id is distinct from new.user_id
         or old.order_id is distinct from new.order_id
         or old.amount is distinct from new.amount
         or old.currency is distinct from new.currency
         or old.transaction_type is distinct from new.transaction_type
       ) then
      raise exception 'baran_club_posted_payment_requires_verified_correction'
        using errcode = '55000';
    end if;
    return new;
  elsif tg_table_name = 'admin_finance_entries' then
    if new.order_id is not null
       and exists (select 1 from private.baran_club_profit_events e where e.order_id = new.order_id) then
      raise exception 'baran_club_posted_finance_requires_verified_correction'
        using errcode = '55000';
    end if;
    return new;
  elsif tg_table_name = 'baran_payment_intents' then
    if new.order_id is not null
       and exists (select 1 from private.baran_club_profit_events e where e.order_id = new.order_id) then
      if tg_op = 'INSERT' then
        raise exception 'baran_club_posted_payment_intent_requires_verified_correction'
          using errcode = '55000';
      elsif old.order_id is distinct from new.order_id
         or old.provider_key is distinct from new.provider_key
         or old.amount is distinct from new.amount
         or old.currency is distinct from new.currency
         or old.status is distinct from new.status
         or old.provider_transaction_id is distinct from new.provider_transaction_id then
        raise exception 'baran_club_posted_payment_intent_requires_verified_correction'
          using errcode = '55000';
      end if;
    end if;
    return new;
  end if;

  return new;
end;
$baran_club_guard$;

revoke all on function private.baran_club_guard_posted_order_evidence()
  from public, anon, authenticated, service_role;

drop trigger if exists baran_club_guard_orders_posted_evidence on public.orders;
create trigger baran_club_guard_orders_posted_evidence
before update of user_id, product_code, quantity, status, payment_currency,
  total_price_usd, total_price_syp, completed_at,
  supplier_cost_exchange_rate_snapshot, supplier_cost_fx_source_a_id,
  supplier_cost_fx_source_b_id, supplier_cost_fx_captured_at
on public.orders
for each row execute function private.baran_club_guard_posted_order_evidence();

drop trigger if exists baran_club_guard_fulfillment_posted_evidence on public.order_fulfillment;
create trigger baran_club_guard_fulfillment_posted_evidence
before update of supplier_id, supplier_reference, supplier_status,
  supplier_total_cost, supplier_cost_currency, supplier_cost_exchange_rate,
  dispatch_state, refund_status, refund_transaction_id
on public.order_fulfillment
for each row execute function private.baran_club_guard_posted_order_evidence();

drop trigger if exists baran_club_guard_wallet_posted_evidence on public.wallet_transactions;
create trigger baran_club_guard_wallet_posted_evidence
before insert or update of user_id, order_id, amount, currency, transaction_type
on public.wallet_transactions
for each row execute function private.baran_club_guard_posted_order_evidence();

drop trigger if exists baran_club_guard_finance_posted_evidence on public.admin_finance_entries;
create trigger baran_club_guard_finance_posted_evidence
before insert on public.admin_finance_entries
for each row execute function private.baran_club_guard_posted_order_evidence();

drop trigger if exists baran_club_guard_payment_intent_posted_evidence on private.baran_payment_intents;
create trigger baran_club_guard_payment_intent_posted_evidence
before insert or update of order_id, provider_key, amount, currency, status, provider_transaction_id
on private.baran_payment_intents
for each row execute function private.baran_club_guard_posted_order_evidence();

create or replace function private.baran_club_capture_completed_at()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog
as $$
begin
  if tg_op = 'UPDATE' then
    if old.completed_at is not null and new.completed_at is distinct from old.completed_at then
      raise exception 'order_completed_at_is_immutable'
        using errcode = '55000';
    end if;

    if old.completed_at is null and new.completed_at is not null
       and not (old.status is distinct from 'completed' and new.status = 'completed') then
      raise exception 'order_completed_at_cannot_be_backfilled'
        using errcode = '55000';
    end if;

    if old.status is distinct from new.status and new.status = 'completed' then
      new.completed_at := transaction_timestamp();
    end if;
  end if;

  return new;
end;
$$;

revoke all on function private.baran_club_capture_completed_at()
  from public, anon, authenticated, service_role;

drop trigger if exists baran_club_capture_completed_at on public.orders;
create trigger baran_club_capture_completed_at
before update of status, completed_at on public.orders
for each row execute function private.baran_club_capture_completed_at();

create or replace function private.baran_club_try_record_profit(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_policy_version constant text := 'baran-club-tiers-v1-2026-12-25';
  v_order public.orders%rowtype;
  v_f public.order_fulfillment%rowtype;
  v_product public.products%rowtype;
  v_control public.baran_club_controls%rowtype;
  v_syp_finance public.admin_finance_entries%rowtype;
  v_usd_finance public.admin_finance_entries%rowtype;
  v_fx_a public.fx_rate_snapshots%rowtype;
  v_fx_b public.fx_rate_snapshots%rowtype;
  v_payment_count integer := 0;
  v_payment_id uuid;
  v_payment_user_id uuid;
  v_payment_amount numeric;
  v_payment_currency text;
  v_intent_count integer := 0;
  v_intent_id uuid;
  v_finance_total_count integer := 0;
  v_sale_count integer := 0;
  v_syp_sale_count integer := 0;
  v_usd_sale_count integer := 0;
  v_direct_expense_count integer := 0;
  v_usd_scale integer := 2;
  v_expected_usd_cost numeric;
  v_profit_syp numeric(20,6);
  v_enabled_at_completion boolean;
  v_reason text;
  v_evidence jsonb;
begin
  select * into v_order
  from public.orders
  where id = p_order_id;

  if not found or v_order.status <> 'completed' or v_order.completed_at is null then
    return;
  end if;

  -- Serialize the qualification decision with whole-club pause/resume updates.
  select * into v_control
  from public.baran_club_controls
  where id = 1
  for share;

  if not found or v_control.club_enabled is not true
     or v_control.activated_at is null
     or v_order.completed_at < v_control.activated_at then
    return;
  end if;

  -- Audit history makes pause intervals permanent exclusions, even if a later
  -- fulfillment update or retry happens after the club has resumed.
  select case
    when a.details #>> '{after,club_enabled}' = 'true' then true
    when a.details #>> '{after,club_enabled}' = 'false' then false
    else null
  end
  into v_enabled_at_completion
  from public.admin_audit_log a
  where a.action = 'baran_club_controls_updated'
    and a.entity_type = 'baran_club_controls'
    and a.entity_id = '1'
    and a.created_at <= v_order.completed_at
  order by a.created_at desc, a.id desc
  limit 1;

  if v_enabled_at_completion is distinct from true then
    return;
  end if;

  if exists (
    select 1 from private.baran_club_profit_events e
    where e.order_id = p_order_id and e.policy_version = v_policy_version
  ) then
    return;
  end if;

  select * into v_product
  from public.products p
  where p.product_code = v_order.product_code;

  if not found or v_product.catalog_group is null
     or v_product.catalog_group ilike 'manual%'
     or v_product.catalog_group ilike 'baro%' then
    v_reason := 'product_identity_or_automatic_catalog_group_missing';
  end if;

  if v_reason is null then
    select * into v_f
    from public.order_fulfillment f
    where f.order_id = p_order_id
    for share;

    if not found then
      v_reason := 'fulfillment_missing';
    elsif v_f.supplier_status is distinct from 'completed'
       or v_f.dispatch_state is distinct from 'succeeded' then
      v_reason := 'fulfillment_not_terminal_success';
    elsif v_f.supplier_id is null
       or nullif(trim(v_f.supplier_reference), '') is null
       or not exists (
         select 1 from public.supplier_products sp
         where sp.product_id = v_product.id
           and sp.supplier_id = v_f.supplier_id
       ) then
      v_reason := 'automatic_supplier_product_link_missing';
    elsif v_f.refund_status is distinct from 'not_required'
       or v_f.refund_transaction_id is not null
       or exists (
         select 1 from public.wallet_transactions wt
         where wt.order_id = p_order_id
           and wt.transaction_type = 'order_refund'
       ) then
      v_reason := 'refund_or_reversal_evidence_requires_review';
    elsif v_f.supplier_total_cost is null or v_f.supplier_total_cost <= 0
       or upper(coalesce(v_f.supplier_cost_currency,'')) not in ('USD','SYP')
       or coalesce(v_f.supplier_cost_exchange_rate,0) <= 0 then
      v_reason := 'supplier_cost_snapshot_missing_or_invalid';
    end if;
  end if;

  if v_reason is null then
    select count(*),
           (array_agg(wt.id))[1],
           (array_agg(wt.user_id))[1],
           (array_agg(wt.amount))[1],
           (array_agg(wt.currency))[1]
    into v_payment_count, v_payment_id, v_payment_user_id,
         v_payment_amount, v_payment_currency
    from public.wallet_transactions wt
    where wt.order_id = p_order_id
      and wt.transaction_type = 'order_payment';

    if v_payment_count <> 1
       or v_payment_user_id is distinct from v_order.user_id
       or v_payment_currency is distinct from 'SYP'
       or v_order.payment_currency is distinct from 'SYP'
       or v_payment_amount is distinct from v_order.total_price_syp then
      v_reason := 'original_customer_payment_missing_duplicated_or_mismatched';
    end if;
  end if;

  if v_reason is null then
    select count(*), (array_agg(pi.id))[1]
    into v_intent_count, v_intent_id
    from private.baran_payment_intents pi
    where pi.order_id = p_order_id
      and pi.provider_key = 'wallet'
      and pi.status = 'paid'
      and pi.currency = 'SYP'
      and pi.amount = v_payment_amount
      and pi.provider_transaction_id = v_payment_id::text
      and pi.metadata ->> 'wallet_transaction_id' = v_payment_id::text;

    if v_intent_count <> 1 then
      v_reason := 'original_paid_wallet_intent_missing_duplicated_or_mismatched';
    end if;
  end if;

  if v_reason is null then
    select count(*),
           count(*) filter (where afe.entry_type = 'sale'),
           count(*) filter (where afe.entry_type = 'sale' and afe.currency = 'SYP'),
           count(*) filter (where afe.entry_type = 'sale' and afe.currency = 'USD'),
           count(*) filter (where afe.entry_type = 'expense')
    into v_finance_total_count, v_sale_count, v_syp_sale_count, v_usd_sale_count, v_direct_expense_count
    from public.admin_finance_entries afe
    where afe.order_id = p_order_id;

    if v_finance_total_count <> 2 or v_sale_count <> 2 or v_syp_sale_count <> 1 or v_usd_sale_count <> 1 then
      v_reason := 'finance_sale_snapshots_missing_duplicated_or_unsupported';
    elsif v_direct_expense_count <> 0 then
      v_reason := 'new_order_linked_direct_cost_requires_policy_review';
    else
      select * into v_syp_finance
      from public.admin_finance_entries afe
      where afe.order_id = p_order_id
        and afe.entry_type = 'sale'
        and afe.currency = 'SYP';

      select * into v_usd_finance
      from public.admin_finance_entries afe
      where afe.order_id = p_order_id
        and afe.entry_type = 'sale'
        and afe.currency = 'USD';

      v_usd_scale := case when v_product.category = 'telecom' then 8 else 2 end;

      if v_order.total_price_syp is null or v_order.total_price_syp <= 0
         or v_syp_finance.amount is distinct from round(v_order.total_price_syp, 2)
         or v_payment_amount is distinct from v_syp_finance.amount then
        v_reason := 'syp_sale_or_payment_snapshot_mismatch';
      elsif v_order.total_price_usd is null or v_order.total_price_usd <= 0
         or v_usd_finance.amount is distinct from round(v_order.total_price_usd, v_usd_scale) then
        v_reason := 'usd_sale_snapshot_mismatch';
      end if;
    end if;
  end if;

  if v_reason is null then
    if upper(v_f.supplier_cost_currency) = 'USD' then
      if v_order.supplier_cost_exchange_rate_snapshot is null
         or v_order.supplier_cost_exchange_rate_snapshot <= 0
         or v_order.supplier_cost_fx_source_a_id is null
         or v_order.supplier_cost_fx_source_b_id is null
         or v_order.supplier_cost_fx_source_a_id = v_order.supplier_cost_fx_source_b_id
         or v_order.supplier_cost_fx_captured_at is null
         or v_order.created_at is null then
        v_reason := 'legacy_unverified_supplier_fx_provenance';
      else
        select * into v_fx_a
        from public.fx_rate_snapshots s
        where s.id = v_order.supplier_cost_fx_source_a_id;

        select * into v_fx_b
        from public.fx_rate_snapshots s
        where s.id = v_order.supplier_cost_fx_source_b_id;

        if not found
           or v_fx_a.id is null or v_fx_b.id is null
           or v_fx_a.provider is distinct from 'Liraty'
           or v_fx_b.provider is distinct from 'LiraScope'
           or v_fx_a.city is distinct from 'damascus'
           or v_fx_b.city is distinct from 'damascus'
           or v_fx_a.currency is distinct from 'USD'
           or v_fx_b.currency is distinct from 'USD'
           or v_fx_a.fetched_at is distinct from v_order.supplier_cost_fx_captured_at
           or v_fx_b.fetched_at is distinct from v_order.supplier_cost_fx_captured_at
           or v_order.supplier_cost_fx_captured_at < v_order.created_at - interval '8 hours'
           or v_order.supplier_cost_fx_captured_at > v_order.created_at + interval '5 minutes'
           or v_fx_a.source_updated_at is null or v_fx_b.source_updated_at is null
           or v_fx_a.source_updated_at < v_order.supplier_cost_fx_captured_at - interval '24 hours'
           or v_fx_b.source_updated_at < v_order.supplier_cost_fx_captured_at - interval '24 hours'
           or v_fx_a.source_updated_at > v_order.supplier_cost_fx_captured_at + interval '5 minutes'
           or v_fx_b.source_updated_at > v_order.supplier_cost_fx_captured_at + interval '5 minutes'
           or v_fx_a.sell_new is null or v_fx_b.sell_new is null
           or v_fx_a.sell_new <= 0 or v_fx_b.sell_new <= 0
           or abs(v_fx_a.sell_new - v_fx_b.sell_new)
                / nullif((v_fx_a.sell_new + v_fx_b.sell_new) / 2, 0) > 0.02
           or round((v_fx_a.sell_new + v_fx_b.sell_new) / 2, 6)
                is distinct from v_order.supplier_cost_exchange_rate_snapshot
           or v_f.supplier_cost_exchange_rate is distinct from v_order.supplier_cost_exchange_rate_snapshot then
          v_reason := 'supplier_fx_source_snapshot_mismatch';
        elsif v_syp_finance.cost_amount is distinct from
              round(v_f.supplier_total_cost * v_order.supplier_cost_exchange_rate_snapshot, 2)
           or v_usd_finance.cost_amount is distinct from
              round(v_f.supplier_total_cost, v_usd_scale) then
          v_reason := 'supplier_cost_finance_snapshot_mismatch';
        end if;
      end if;
    else
      if v_syp_finance.cost_amount is distinct from round(v_f.supplier_total_cost, 2)
         or v_usd_finance.cost_amount is distinct from
              round(v_f.supplier_total_cost / nullif(v_f.supplier_cost_exchange_rate,0), v_usd_scale) then
        v_reason := 'supplier_cost_finance_snapshot_mismatch';
      end if;
    end if;
  end if;

  if v_reason is not null then
    insert into private.baran_club_qualification_quarantine
      (order_id, policy_version, reason, evidence_snapshot)
    values (
      p_order_id,
      v_policy_version,
      v_reason,
      jsonb_build_object(
        'order_id', p_order_id,
        'user_id', v_order.user_id,
        'completed_at', v_order.completed_at,
        'activated_at', v_control.activated_at,
        'product_code', v_order.product_code,
        'reason', v_reason
      )
    )
    on conflict (order_id, policy_version, reason) do nothing;
    return;
  end if;

  v_profit_syp := (v_syp_finance.amount - v_syp_finance.cost_amount)::numeric(20,6);

  v_evidence := jsonb_build_object(
    'order_id', v_order.id,
    'user_id', v_order.user_id,
    'product_code', v_order.product_code,
    'product_id', v_product.id,
    'product_category', v_product.category,
    'catalog_group', v_product.catalog_group,
    'completed_at', v_order.completed_at,
    'activated_at', v_control.activated_at,
    'payment_transaction_id', v_payment_id,
    'payment_intent_id', v_intent_id,
    'payment_amount_syp', v_payment_amount,
    'finance_syp_entry_id', v_syp_finance.id,
    'finance_usd_entry_id', v_usd_finance.id,
    'sale_syp', v_syp_finance.amount,
    'supplier_cost_syp', v_syp_finance.cost_amount,
    'direct_cost_syp', 0,
    'supplier_id', v_f.supplier_id,
    'supplier_reference', v_f.supplier_reference,
    'supplier_cost_amount', v_f.supplier_total_cost,
    'supplier_cost_currency', upper(v_f.supplier_cost_currency),
    'supplier_cost_fx_rate', case when upper(v_f.supplier_cost_currency)='USD'
      then v_order.supplier_cost_exchange_rate_snapshot else null end,
    'supplier_fx_source_a_id', v_order.supplier_cost_fx_source_a_id,
    'supplier_fx_source_b_id', v_order.supplier_cost_fx_source_b_id,
    'supplier_cost_fx_captured_at', v_order.supplier_cost_fx_captured_at
  );

  insert into private.baran_club_profit_events (
    order_id, user_id, policy_version, event_kind, idempotency_key,
    signed_profit_syp, sale_syp, supplier_cost_syp, direct_cost_syp,
    qualification_at, activated_at,
    payment_transaction_id, payment_intent_id,
    finance_syp_entry_id, finance_usd_entry_id,
    supplier_id, supplier_reference, supplier_cost_amount, supplier_cost_currency,
    supplier_cost_fx_rate, supplier_fx_source_a_id, supplier_fx_source_b_id,
    supplier_fx_captured_at, product_code, product_category, catalog_group,
    evidence_snapshot, evidence_digest
  ) values (
    v_order.id, v_order.user_id, v_policy_version, 'initial_realization',
    'initial:' || v_order.id::text || ':' || v_policy_version,
    v_profit_syp, v_syp_finance.amount, v_syp_finance.cost_amount, 0,
    v_order.completed_at, v_control.activated_at,
    v_payment_id, v_intent_id,
    v_syp_finance.id, v_usd_finance.id,
    v_f.supplier_id, v_f.supplier_reference, v_f.supplier_total_cost,
    upper(v_f.supplier_cost_currency),
    case when upper(v_f.supplier_cost_currency)='USD'
      then v_order.supplier_cost_exchange_rate_snapshot else null end,
    case when upper(v_f.supplier_cost_currency)='USD'
      then v_order.supplier_cost_fx_source_a_id else null end,
    case when upper(v_f.supplier_cost_currency)='USD'
      then v_order.supplier_cost_fx_source_b_id else null end,
    case when upper(v_f.supplier_cost_currency)='USD'
      then v_order.supplier_cost_fx_captured_at else null end,
    v_order.product_code, v_product.category, v_product.catalog_group,
    v_evidence, encode(extensions.digest(v_evidence::text, 'sha256'), 'hex')
  )
  on conflict (order_id, policy_version) do nothing;

exception
  when others then
    -- Never fail a paid store order because of a loyalty subsystem problem.
    -- The exception is recorded only as a quarantine marker; order/fulfillment
    -- and finance transactions continue under their existing contracts.
    begin
      insert into private.baran_club_qualification_quarantine
        (order_id, policy_version, reason, evidence_snapshot)
      values (
        p_order_id,
        v_policy_version,
        'qualification_engine_error',
        jsonb_build_object('order_id', p_order_id, 'sqlstate', sqlstate)
      )
      on conflict (order_id, policy_version, reason) do nothing;
    exception when others then
      -- Quarantine logging is best-effort; it must not block a customer order.
      null;
    end;
    return;
end;
$$;

create or replace function private.baran_club_after_order_completion()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $baran_club_trigger$
begin
  perform private.baran_club_try_record_profit(new.id);
  return new;
end;
$baran_club_trigger$;

revoke all on function private.baran_club_try_record_profit(uuid)
  from public, anon, authenticated, service_role;
revoke all on function private.baran_club_after_order_completion()
  from public, anon, authenticated, service_role;

drop trigger if exists baran_club_record_profit_after_order_completion
  on public.orders;
create trigger baran_club_record_profit_after_order_completion
after update of status on public.orders
for each row
when (new.status = 'completed' and old.status is distinct from new.status)
execute function private.baran_club_after_order_completion();

create or replace function public.baran_club_my_membership()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog
as $$
declare
  v_user_id uuid := auth.uid();
  v_control public.baran_club_controls%rowtype;
  v_profit numeric(20,6);
  v_tier_code text;
  v_tier_label text;
  v_as_of timestamptz := transaction_timestamp();
  v_policy_version constant text := 'baran-club-tiers-v1-2026-12-25';
begin
  if v_user_id is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select * into v_control
  from public.baran_club_controls
  where id = 1;

  if not found or v_control.club_enabled is not true or v_control.activated_at is null then
    return jsonb_build_object('active', false);
  end if;

  select coalesce(sum(e.signed_profit_syp), 0)::numeric(20,6)
  into v_profit
  from private.baran_club_profit_events e
  where e.user_id = v_user_id
    and e.policy_version = v_policy_version
    and e.qualification_at >= greatest(v_as_of - interval '365 days', v_control.activated_at)
    and e.qualification_at <= v_as_of;

  select p.tier_code, p.tier_label
  into v_tier_code, v_tier_label
  from private.baran_club_tier_policy p
  where p.policy_version = v_policy_version
    and p.threshold_profit_syp <= v_profit
  order by p.sort_order desc
  limit 1;

  return jsonb_build_object(
    'active', true,
    'tier_code', coalesce(v_tier_code, 'bronze'),
    'tier_label', coalesce(v_tier_label, 'BRONZE'),
    'as_of', v_as_of
  );
end;
$$;

revoke all on function public.baran_club_my_membership()
  from public, anon, service_role;
grant execute on function public.baran_club_my_membership()
  to authenticated;
),
  recorded_at timestamptz not null default clock_timestamp(),
  unique (order_id, policy_version),
  check (direct_cost_syp = 0),
  check (
    (supplier_cost_currency = 'USD'
      and supplier_cost_fx_rate is not null
      and supplier_fx_source_a_id is not null
      and supplier_fx_source_b_id is not null
      and supplier_fx_source_a_id <> supplier_fx_source_b_id
      and supplier_fx_captured_at is not null)
    or
    (supplier_cost_currency = 'SYP'
      and supplier_cost_fx_rate is null
      and supplier_fx_source_a_id is null
      and supplier_fx_source_b_id is null
      and supplier_fx_captured_at is null)
  )
);

create index if not exists baran_club_profit_events_customer_window_idx
  on private.baran_club_profit_events(user_id, qualification_at desc);

create table if not exists private.baran_club_qualification_quarantine (
  quarantine_id bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id),
  policy_version text not null,
  reason text not null,
  evidence_snapshot jsonb not null default '{}'::jsonb,
  observed_at timestamptz not null default clock_timestamp(),
  unique (order_id, policy_version, reason)
);

create or replace function private.baran_club_reject_ledger_mutation()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog
as $$
begin
  raise exception 'BARAN CLUB accounting evidence is append-only'
    using errcode = '55000';
end;
$$;

drop trigger if exists baran_club_profit_events_immutable
  on private.baran_club_profit_events;
create trigger baran_club_profit_events_immutable
before update or delete on private.baran_club_profit_events
for each row execute function private.baran_club_reject_ledger_mutation();

drop trigger if exists baran_club_tier_policy_immutable
  on private.baran_club_tier_policy;
create trigger baran_club_tier_policy_immutable
before update or delete on private.baran_club_tier_policy
for each row execute function private.baran_club_reject_ledger_mutation();

drop trigger if exists baran_club_quarantine_immutable
  on private.baran_club_qualification_quarantine;
create trigger baran_club_quarantine_immutable
before update or delete on private.baran_club_qualification_quarantine
for each row execute function private.baran_club_reject_ledger_mutation();

alter table private.baran_club_tier_policy enable row level security;
alter table private.baran_club_profit_events enable row level security;
alter table private.baran_club_qualification_quarantine enable row level security;

revoke all on table private.baran_club_tier_policy,
  private.baran_club_profit_events,
  private.baran_club_qualification_quarantine
  from public, anon, authenticated, service_role;
revoke all on sequence private.baran_club_profit_events_event_id_seq,
  private.baran_club_qualification_quarantine_quarantine_id_seq
  from public, anon, authenticated, service_role;
revoke all on function private.baran_club_reject_ledger_mutation()
  from public, anon, authenticated, service_role;

-- Once a profit event is posted, its source order, fulfillment, payment,
-- finance, and payment-intent evidence cannot be silently rewritten. The
-- completed-order correction workflow is intentionally not part of phase one.
create or replace function private.baran_club_guard_posted_order_evidence()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $baran_club_guard$
begin
  if tg_table_name = 'orders' then
    if exists (select 1 from private.baran_club_profit_events e where e.order_id = old.id)
       and (
         old.user_id is distinct from new.user_id
         or old.product_code is distinct from new.product_code
         or old.quantity is distinct from new.quantity
         or old.status is distinct from new.status
         or old.payment_currency is distinct from new.payment_currency
         or old.total_price_usd is distinct from new.total_price_usd
         or old.total_price_syp is distinct from new.total_price_syp
         or old.completed_at is distinct from new.completed_at
         or old.supplier_cost_exchange_rate_snapshot is distinct from new.supplier_cost_exchange_rate_snapshot
         or old.supplier_cost_fx_source_a_id is distinct from new.supplier_cost_fx_source_a_id
         or old.supplier_cost_fx_source_b_id is distinct from new.supplier_cost_fx_source_b_id
         or old.supplier_cost_fx_captured_at is distinct from new.supplier_cost_fx_captured_at
       ) then
      raise exception 'baran_club_posted_order_requires_verified_correction'
        using errcode = '55000';
    end if;
    return new;
  elsif tg_table_name = 'order_fulfillment' then
    if exists (select 1 from private.baran_club_profit_events e where e.order_id = old.order_id)
       and (
         old.supplier_id is distinct from new.supplier_id
         or old.supplier_reference is distinct from new.supplier_reference
         or old.supplier_status is distinct from new.supplier_status
         or old.supplier_total_cost is distinct from new.supplier_total_cost
         or old.supplier_cost_currency is distinct from new.supplier_cost_currency
         or old.supplier_cost_exchange_rate is distinct from new.supplier_cost_exchange_rate
         or old.dispatch_state is distinct from new.dispatch_state
         or old.refund_status is distinct from new.refund_status
         or old.refund_transaction_id is distinct from new.refund_transaction_id
       ) then
      raise exception 'baran_club_posted_fulfillment_requires_verified_correction'
        using errcode = '55000';
    end if;
    return new;
  elsif tg_table_name = 'wallet_transactions' then
    if tg_op = 'INSERT' then
      if new.order_id is not null
         and new.transaction_type in ('order_payment','order_refund')
         and exists (select 1 from private.baran_club_profit_events e where e.order_id = new.order_id) then
        raise exception 'baran_club_posted_payment_requires_verified_correction'
          using errcode = '55000';
      end if;
    elsif old.order_id is not null
       and exists (select 1 from private.baran_club_profit_events e where e.order_id = old.order_id)
       and (
         old.user_id is distinct from new.user_id
         or old.order_id is distinct from new.order_id
         or old.amount is distinct from new.amount
         or old.currency is distinct from new.currency
         or old.transaction_type is distinct from new.transaction_type
       ) then
      raise exception 'baran_club_posted_payment_requires_verified_correction'
        using errcode = '55000';
    end if;
    return new;
  elsif tg_table_name = 'admin_finance_entries' then
    if new.order_id is not null
       and exists (select 1 from private.baran_club_profit_events e where e.order_id = new.order_id) then
      raise exception 'baran_club_posted_finance_requires_verified_correction'
        using errcode = '55000';
    end if;
    return new;
  elsif tg_table_name = 'baran_payment_intents' then
    if new.order_id is not null
       and exists (select 1 from private.baran_club_profit_events e where e.order_id = new.order_id) then
      if tg_op = 'INSERT' then
        raise exception 'baran_club_posted_payment_intent_requires_verified_correction'
          using errcode = '55000';
      elsif old.order_id is distinct from new.order_id
         or old.provider_key is distinct from new.provider_key
         or old.amount is distinct from new.amount
         or old.currency is distinct from new.currency
         or old.status is distinct from new.status
         or old.provider_transaction_id is distinct from new.provider_transaction_id then
        raise exception 'baran_club_posted_payment_intent_requires_verified_correction'
          using errcode = '55000';
      end if;
    end if;
    return new;
  end if;

  return new;
end;
$baran_club_guard$;

revoke all on function private.baran_club_guard_posted_order_evidence()
  from public, anon, authenticated, service_role;

drop trigger if exists baran_club_guard_orders_posted_evidence on public.orders;
create trigger baran_club_guard_orders_posted_evidence
before update of user_id, product_code, quantity, status, payment_currency,
  total_price_usd, total_price_syp, completed_at,
  supplier_cost_exchange_rate_snapshot, supplier_cost_fx_source_a_id,
  supplier_cost_fx_source_b_id, supplier_cost_fx_captured_at
on public.orders
for each row execute function private.baran_club_guard_posted_order_evidence();

drop trigger if exists baran_club_guard_fulfillment_posted_evidence on public.order_fulfillment;
create trigger baran_club_guard_fulfillment_posted_evidence
before update of supplier_id, supplier_reference, supplier_status,
  supplier_total_cost, supplier_cost_currency, supplier_cost_exchange_rate,
  dispatch_state, refund_status, refund_transaction_id
on public.order_fulfillment
for each row execute function private.baran_club_guard_posted_order_evidence();

drop trigger if exists baran_club_guard_wallet_posted_evidence on public.wallet_transactions;
create trigger baran_club_guard_wallet_posted_evidence
before insert or update of user_id, order_id, amount, currency, transaction_type
on public.wallet_transactions
for each row execute function private.baran_club_guard_posted_order_evidence();

drop trigger if exists baran_club_guard_finance_posted_evidence on public.admin_finance_entries;
create trigger baran_club_guard_finance_posted_evidence
before insert on public.admin_finance_entries
for each row execute function private.baran_club_guard_posted_order_evidence();

drop trigger if exists baran_club_guard_payment_intent_posted_evidence on private.baran_payment_intents;
create trigger baran_club_guard_payment_intent_posted_evidence
before insert or update of order_id, provider_key, amount, currency, status, provider_transaction_id
on private.baran_payment_intents
for each row execute function private.baran_club_guard_posted_order_evidence();

create or replace function private.baran_club_capture_completed_at()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog
as $$
begin
  if tg_op = 'UPDATE' then
    if old.completed_at is not null and new.completed_at is distinct from old.completed_at then
      raise exception 'order_completed_at_is_immutable'
        using errcode = '55000';
    end if;

    if old.completed_at is null and new.completed_at is not null
       and not (old.status is distinct from 'completed' and new.status = 'completed') then
      raise exception 'order_completed_at_cannot_be_backfilled'
        using errcode = '55000';
    end if;

    if old.status is distinct from new.status and new.status = 'completed' then
      new.completed_at := transaction_timestamp();
    end if;
  end if;

  return new;
end;
$$;

revoke all on function private.baran_club_capture_completed_at()
  from public, anon, authenticated, service_role;

drop trigger if exists baran_club_capture_completed_at on public.orders;
create trigger baran_club_capture_completed_at
before update of status, completed_at on public.orders
for each row execute function private.baran_club_capture_completed_at();

create or replace function private.baran_club_try_record_profit(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_policy_version constant text := 'baran-club-tiers-v1-2026-12-25';
  v_order public.orders%rowtype;
  v_f public.order_fulfillment%rowtype;
  v_product public.products%rowtype;
  v_control public.baran_club_controls%rowtype;
  v_syp_finance public.admin_finance_entries%rowtype;
  v_usd_finance public.admin_finance_entries%rowtype;
  v_fx_a public.fx_rate_snapshots%rowtype;
  v_fx_b public.fx_rate_snapshots%rowtype;
  v_payment_count integer := 0;
  v_payment_id uuid;
  v_payment_user_id uuid;
  v_payment_amount numeric;
  v_payment_currency text;
  v_intent_count integer := 0;
  v_intent_id uuid;
  v_finance_total_count integer := 0;
  v_sale_count integer := 0;
  v_syp_sale_count integer := 0;
  v_usd_sale_count integer := 0;
  v_direct_expense_count integer := 0;
  v_usd_scale integer := 2;
  v_expected_usd_cost numeric;
  v_profit_syp numeric(20,6);
  v_enabled_at_completion boolean;
  v_reason text;
  v_evidence jsonb;
begin
  select * into v_order
  from public.orders
  where id = p_order_id;

  if not found or v_order.status <> 'completed' or v_order.completed_at is null then
    return;
  end if;

  -- Serialize the qualification decision with whole-club pause/resume updates.
  select * into v_control
  from public.baran_club_controls
  where id = 1
  for share;

  if not found or v_control.club_enabled is not true
     or v_control.activated_at is null
     or v_order.completed_at < v_control.activated_at then
    return;
  end if;

  -- Audit history makes pause intervals permanent exclusions, even if a later
  -- fulfillment update or retry happens after the club has resumed.
  select case
    when a.details #>> '{after,club_enabled}' = 'true' then true
    when a.details #>> '{after,club_enabled}' = 'false' then false
    else null
  end
  into v_enabled_at_completion
  from public.admin_audit_log a
  where a.action = 'baran_club_controls_updated'
    and a.entity_type = 'baran_club_controls'
    and a.entity_id = '1'
    and a.created_at <= v_order.completed_at
  order by a.created_at desc, a.id desc
  limit 1;

  if v_enabled_at_completion is distinct from true then
    return;
  end if;

  if exists (
    select 1 from private.baran_club_profit_events e
    where e.order_id = p_order_id and e.policy_version = v_policy_version
  ) then
    return;
  end if;

  select * into v_product
  from public.products p
  where p.product_code = v_order.product_code;

  if not found or v_product.catalog_group is null
     or v_product.catalog_group ilike 'manual%'
     or v_product.catalog_group ilike 'baro%' then
    v_reason := 'product_identity_or_automatic_catalog_group_missing';
  end if;

  if v_reason is null then
    select * into v_f
    from public.order_fulfillment f
    where f.order_id = p_order_id
    for share;

    if not found then
      v_reason := 'fulfillment_missing';
    elsif v_f.supplier_status is distinct from 'completed'
       or v_f.dispatch_state is distinct from 'succeeded' then
      v_reason := 'fulfillment_not_terminal_success';
    elsif v_f.supplier_id is null
       or nullif(trim(v_f.supplier_reference), '') is null
       or not exists (
         select 1 from public.supplier_products sp
         where sp.product_id = v_product.id
           and sp.supplier_id = v_f.supplier_id
       ) then
      v_reason := 'automatic_supplier_product_link_missing';
    elsif v_f.refund_status is distinct from 'not_required'
       or v_f.refund_transaction_id is not null
       or exists (
         select 1 from public.wallet_transactions wt
         where wt.order_id = p_order_id
           and wt.transaction_type = 'order_refund'
       ) then
      v_reason := 'refund_or_reversal_evidence_requires_review';
    elsif v_f.supplier_total_cost is null or v_f.supplier_total_cost <= 0
       or upper(coalesce(v_f.supplier_cost_currency,'')) not in ('USD','SYP')
       or coalesce(v_f.supplier_cost_exchange_rate,0) <= 0 then
      v_reason := 'supplier_cost_snapshot_missing_or_invalid';
    end if;
  end if;

  if v_reason is null then
    select count(*),
           (array_agg(wt.id))[1],
           (array_agg(wt.user_id))[1],
           (array_agg(wt.amount))[1],
           (array_agg(wt.currency))[1]
    into v_payment_count, v_payment_id, v_payment_user_id,
         v_payment_amount, v_payment_currency
    from public.wallet_transactions wt
    where wt.order_id = p_order_id
      and wt.transaction_type = 'order_payment';

    if v_payment_count <> 1
       or v_payment_user_id is distinct from v_order.user_id
       or v_payment_currency is distinct from 'SYP'
       or v_order.payment_currency is distinct from 'SYP'
       or v_payment_amount is distinct from v_order.total_price_syp then
      v_reason := 'original_customer_payment_missing_duplicated_or_mismatched';
    end if;
  end if;

  if v_reason is null then
    select count(*), (array_agg(pi.id))[1]
    into v_intent_count, v_intent_id
    from private.baran_payment_intents pi
    where pi.order_id = p_order_id
      and pi.provider_key = 'wallet'
      and pi.status = 'paid'
      and pi.currency = 'SYP'
      and pi.amount = v_payment_amount
      and pi.provider_transaction_id = v_payment_id::text
      and pi.metadata ->> 'wallet_transaction_id' = v_payment_id::text;

    if v_intent_count <> 1 then
      v_reason := 'original_paid_wallet_intent_missing_duplicated_or_mismatched';
    end if;
  end if;

  if v_reason is null then
    select count(*),
           count(*) filter (where afe.entry_type = 'sale'),
           count(*) filter (where afe.entry_type = 'sale' and afe.currency = 'SYP'),
           count(*) filter (where afe.entry_type = 'sale' and afe.currency = 'USD'),
           count(*) filter (where afe.entry_type = 'expense')
    into v_finance_total_count, v_sale_count, v_syp_sale_count, v_usd_sale_count, v_direct_expense_count
    from public.admin_finance_entries afe
    where afe.order_id = p_order_id;

    if v_finance_total_count <> 2 or v_sale_count <> 2 or v_syp_sale_count <> 1 or v_usd_sale_count <> 1 then
      v_reason := 'finance_sale_snapshots_missing_duplicated_or_unsupported';
    elsif v_direct_expense_count <> 0 then
      v_reason := 'new_order_linked_direct_cost_requires_policy_review';
    else
      select * into v_syp_finance
      from public.admin_finance_entries afe
      where afe.order_id = p_order_id
        and afe.entry_type = 'sale'
        and afe.currency = 'SYP';

      select * into v_usd_finance
      from public.admin_finance_entries afe
      where afe.order_id = p_order_id
        and afe.entry_type = 'sale'
        and afe.currency = 'USD';

      v_usd_scale := case when v_product.category = 'telecom' then 8 else 2 end;

      if v_order.total_price_syp is null or v_order.total_price_syp <= 0
         or v_syp_finance.amount is distinct from round(v_order.total_price_syp, 2)
         or v_payment_amount is distinct from v_syp_finance.amount then
        v_reason := 'syp_sale_or_payment_snapshot_mismatch';
      elsif v_order.total_price_usd is null or v_order.total_price_usd <= 0
         or v_usd_finance.amount is distinct from round(v_order.total_price_usd, v_usd_scale) then
        v_reason := 'usd_sale_snapshot_mismatch';
      end if;
    end if;
  end if;

  if v_reason is null then
    if upper(v_f.supplier_cost_currency) = 'USD' then
      if v_order.supplier_cost_exchange_rate_snapshot is null
         or v_order.supplier_cost_exchange_rate_snapshot <= 0
         or v_order.supplier_cost_fx_source_a_id is null
         or v_order.supplier_cost_fx_source_b_id is null
         or v_order.supplier_cost_fx_source_a_id = v_order.supplier_cost_fx_source_b_id
         or v_order.supplier_cost_fx_captured_at is null
         or v_order.created_at is null then
        v_reason := 'legacy_unverified_supplier_fx_provenance';
      else
        select * into v_fx_a
        from public.fx_rate_snapshots s
        where s.id = v_order.supplier_cost_fx_source_a_id;

        select * into v_fx_b
        from public.fx_rate_snapshots s
        where s.id = v_order.supplier_cost_fx_source_b_id;

        if not found
           or v_fx_a.id is null or v_fx_b.id is null
           or v_fx_a.provider is distinct from 'Liraty'
           or v_fx_b.provider is distinct from 'LiraScope'
           or v_fx_a.city is distinct from 'damascus'
           or v_fx_b.city is distinct from 'damascus'
           or v_fx_a.currency is distinct from 'USD'
           or v_fx_b.currency is distinct from 'USD'
           or v_fx_a.fetched_at is distinct from v_order.supplier_cost_fx_captured_at
           or v_fx_b.fetched_at is distinct from v_order.supplier_cost_fx_captured_at
           or v_order.supplier_cost_fx_captured_at < v_order.created_at - interval '8 hours'
           or v_order.supplier_cost_fx_captured_at > v_order.created_at + interval '5 minutes'
           or v_fx_a.source_updated_at is null or v_fx_b.source_updated_at is null
           or v_fx_a.source_updated_at < v_order.supplier_cost_fx_captured_at - interval '24 hours'
           or v_fx_b.source_updated_at < v_order.supplier_cost_fx_captured_at - interval '24 hours'
           or v_fx_a.source_updated_at > v_order.supplier_cost_fx_captured_at + interval '5 minutes'
           or v_fx_b.source_updated_at > v_order.supplier_cost_fx_captured_at + interval '5 minutes'
           or v_fx_a.sell_new is null or v_fx_b.sell_new is null
           or v_fx_a.sell_new <= 0 or v_fx_b.sell_new <= 0
           or abs(v_fx_a.sell_new - v_fx_b.sell_new)
                / nullif((v_fx_a.sell_new + v_fx_b.sell_new) / 2, 0) > 0.02
           or round((v_fx_a.sell_new + v_fx_b.sell_new) / 2, 6)
                is distinct from v_order.supplier_cost_exchange_rate_snapshot
           or v_f.supplier_cost_exchange_rate is distinct from v_order.supplier_cost_exchange_rate_snapshot then
          v_reason := 'supplier_fx_source_snapshot_mismatch';
        elsif v_syp_finance.cost_amount is distinct from
              round(v_f.supplier_total_cost * v_order.supplier_cost_exchange_rate_snapshot, 2)
           or v_usd_finance.cost_amount is distinct from
              round(v_f.supplier_total_cost, v_usd_scale) then
          v_reason := 'supplier_cost_finance_snapshot_mismatch';
        end if;
      end if;
    else
      if v_syp_finance.cost_amount is distinct from round(v_f.supplier_total_cost, 2)
         or v_usd_finance.cost_amount is distinct from
              round(v_f.supplier_total_cost / nullif(v_f.supplier_cost_exchange_rate,0), v_usd_scale) then
        v_reason := 'supplier_cost_finance_snapshot_mismatch';
      end if;
    end if;
  end if;

  if v_reason is not null then
    insert into private.baran_club_qualification_quarantine
      (order_id, policy_version, reason, evidence_snapshot)
    values (
      p_order_id,
      v_policy_version,
      v_reason,
      jsonb_build_object(
        'order_id', p_order_id,
        'user_id', v_order.user_id,
        'completed_at', v_order.completed_at,
        'activated_at', v_control.activated_at,
        'product_code', v_order.product_code,
        'reason', v_reason
      )
    )
    on conflict (order_id, policy_version, reason) do nothing;
    return;
  end if;

  v_profit_syp := (v_syp_finance.amount - v_syp_finance.cost_amount)::numeric(20,6);

  v_evidence := jsonb_build_object(
    'order_id', v_order.id,
    'user_id', v_order.user_id,
    'product_code', v_order.product_code,
    'product_id', v_product.id,
    'product_category', v_product.category,
    'catalog_group', v_product.catalog_group,
    'completed_at', v_order.completed_at,
    'activated_at', v_control.activated_at,
    'payment_transaction_id', v_payment_id,
    'payment_intent_id', v_intent_id,
    'payment_amount_syp', v_payment_amount,
    'finance_syp_entry_id', v_syp_finance.id,
    'finance_usd_entry_id', v_usd_finance.id,
    'sale_syp', v_syp_finance.amount,
    'supplier_cost_syp', v_syp_finance.cost_amount,
    'direct_cost_syp', 0,
    'supplier_id', v_f.supplier_id,
    'supplier_reference', v_f.supplier_reference,
    'supplier_cost_amount', v_f.supplier_total_cost,
    'supplier_cost_currency', upper(v_f.supplier_cost_currency),
    'supplier_cost_fx_rate', case when upper(v_f.supplier_cost_currency)='USD'
      then v_order.supplier_cost_exchange_rate_snapshot else null end,
    'supplier_fx_source_a_id', v_order.supplier_cost_fx_source_a_id,
    'supplier_fx_source_b_id', v_order.supplier_cost_fx_source_b_id,
    'supplier_cost_fx_captured_at', v_order.supplier_cost_fx_captured_at
  );

  insert into private.baran_club_profit_events (
    order_id, user_id, policy_version, event_kind, idempotency_key,
    signed_profit_syp, sale_syp, supplier_cost_syp, direct_cost_syp,
    qualification_at, activated_at,
    payment_transaction_id, payment_intent_id,
    finance_syp_entry_id, finance_usd_entry_id,
    supplier_id, supplier_reference, supplier_cost_amount, supplier_cost_currency,
    supplier_cost_fx_rate, supplier_fx_source_a_id, supplier_fx_source_b_id,
    supplier_fx_captured_at, product_code, product_category, catalog_group,
    evidence_snapshot, evidence_digest
  ) values (
    v_order.id, v_order.user_id, v_policy_version, 'initial_realization',
    'initial:' || v_order.id::text || ':' || v_policy_version,
    v_profit_syp, v_syp_finance.amount, v_syp_finance.cost_amount, 0,
    v_order.completed_at, v_control.activated_at,
    v_payment_id, v_intent_id,
    v_syp_finance.id, v_usd_finance.id,
    v_f.supplier_id, v_f.supplier_reference, v_f.supplier_total_cost,
    upper(v_f.supplier_cost_currency),
    case when upper(v_f.supplier_cost_currency)='USD'
      then v_order.supplier_cost_exchange_rate_snapshot else null end,
    case when upper(v_f.supplier_cost_currency)='USD'
      then v_order.supplier_cost_fx_source_a_id else null end,
    case when upper(v_f.supplier_cost_currency)='USD'
      then v_order.supplier_cost_fx_source_b_id else null end,
    case when upper(v_f.supplier_cost_currency)='USD'
      then v_order.supplier_cost_fx_captured_at else null end,
    v_order.product_code, v_product.category, v_product.catalog_group,
    v_evidence, md5(v_evidence::text)
  )
  on conflict (order_id, policy_version) do nothing;

exception
  when others then
    -- Never fail a paid store order because of a loyalty subsystem problem.
    -- The exception is recorded only as a quarantine marker; order/fulfillment
    -- and finance transactions continue under their existing contracts.
    begin
      insert into private.baran_club_qualification_quarantine
        (order_id, policy_version, reason, evidence_snapshot)
      values (
        p_order_id,
        v_policy_version,
        'qualification_engine_error',
        jsonb_build_object('order_id', p_order_id, 'sqlstate', sqlstate)
      )
      on conflict (order_id, policy_version, reason) do nothing;
    exception when others then
      -- Quarantine logging is best-effort; it must not block a customer order.
      null;
    end;
    return;
end;
$$;

create or replace function private.baran_club_after_order_completion()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $baran_club_trigger$
begin
  perform private.baran_club_try_record_profit(new.id);
  return new;
end;
$baran_club_trigger$;

revoke all on function private.baran_club_try_record_profit(uuid)
  from public, anon, authenticated, service_role;
revoke all on function private.baran_club_after_order_completion()
  from public, anon, authenticated, service_role;

drop trigger if exists baran_club_record_profit_after_order_completion
  on public.orders;
create trigger baran_club_record_profit_after_order_completion
after update of status on public.orders
for each row
when (new.status = 'completed' and old.status is distinct from new.status)
execute function private.baran_club_after_order_completion();

create or replace function public.baran_club_my_membership()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog
as $$
declare
  v_user_id uuid := auth.uid();
  v_control public.baran_club_controls%rowtype;
  v_profit numeric(20,6);
  v_tier_code text;
  v_tier_label text;
  v_as_of timestamptz := transaction_timestamp();
  v_policy_version constant text := 'baran-club-tiers-v1-2026-12-25';
begin
  if v_user_id is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select * into v_control
  from public.baran_club_controls
  where id = 1;

  if not found or v_control.club_enabled is not true or v_control.activated_at is null then
    return jsonb_build_object('active', false);
  end if;

  select coalesce(sum(e.signed_profit_syp), 0)::numeric(20,6)
  into v_profit
  from private.baran_club_profit_events e
  where e.user_id = v_user_id
    and e.policy_version = v_policy_version
    and e.qualification_at >= greatest(v_as_of - interval '365 days', v_control.activated_at)
    and e.qualification_at <= v_as_of;

  select p.tier_code, p.tier_label
  into v_tier_code, v_tier_label
  from private.baran_club_tier_policy p
  where p.policy_version = v_policy_version
    and p.threshold_profit_syp <= v_profit
  order by p.sort_order desc
  limit 1;

  return jsonb_build_object(
    'active', true,
    'tier_code', coalesce(v_tier_code, 'bronze'),
    'tier_label', coalesce(v_tier_label, 'BRONZE'),
    'as_of', v_as_of
  );
end;
$$;

revoke all on function public.baran_club_my_membership()
  from public, anon, service_role;
grant execute on function public.baran_club_my_membership()
  to authenticated;
