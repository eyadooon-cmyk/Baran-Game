-- BARAN CLUB v2 isolated test schema — NOT FOR PRODUCTION.
-- Apply only to a disposable, verified test database after reviewing the release gates.
-- This draft includes server-only award and coupon-lifecycle functions; coupon policy is not approved,
-- and no authoritative completed/partial-refund point-correction RPC is implemented. No client mutation access is granted.

begin;

create schema if not exists baran_club_private;

create table if not exists baran_club_private.policy_versions (
  policy_version text primary key,
  is_simulation_only boolean not null default true,
  profit_reward_rate numeric(9,6) not null check (profit_reward_rate >= 0 and profit_reward_rate <= 1),
  tier_reward_rates jsonb not null default '{"bronze":0.020000,"silver":0.021000,"gold":0.022000,"platinum":0.023000,"diamond_vip":0.024000}'::jsonb
    check (
      jsonb_typeof(tier_reward_rates) = 'object'
      and (tier_reward_rates - array['bronze','silver','gold','platinum','diamond_vip']::text[]) = '{}'::jsonb
      and tier_reward_rates ?& array['bronze','silver','gold','platinum','diamond_vip']
      and (tier_reward_rates->>'bronze')::numeric = profit_reward_rate
      and (tier_reward_rates->>'bronze')::numeric between 0 and 1
      and (tier_reward_rates->>'silver')::numeric between 0 and 1
      and (tier_reward_rates->>'gold')::numeric between 0 and 1
      and (tier_reward_rates->>'platinum')::numeric between 0 and 1
      and (tier_reward_rates->>'diamond_vip')::numeric between 0 and 1
      and (tier_reward_rates->>'silver')::numeric >= (tier_reward_rates->>'bronze')::numeric
      and (tier_reward_rates->>'gold')::numeric >= (tier_reward_rates->>'silver')::numeric
      and (tier_reward_rates->>'platinum')::numeric >= (tier_reward_rates->>'gold')::numeric
      and (tier_reward_rates->>'diamond_vip')::numeric >= (tier_reward_rates->>'platinum')::numeric
    ),
  tier_profit_thresholds jsonb not null default '{"bronze":0,"silver":62.60,"gold":187.80,"platinum":469.50,"diamond_vip":939.00}'::jsonb
    check (
      jsonb_typeof(tier_profit_thresholds) = 'object'
      and (tier_profit_thresholds - array['bronze','silver','gold','platinum','diamond_vip']::text[]) = '{}'::jsonb
      and tier_profit_thresholds ?& array['bronze','silver','gold','platinum','diamond_vip']
      and (tier_profit_thresholds->>'bronze')::numeric = 0
      and (tier_profit_thresholds->>'silver')::numeric >= 0
      and (tier_profit_thresholds->>'gold')::numeric >= (tier_profit_thresholds->>'silver')::numeric
      and (tier_profit_thresholds->>'platinum')::numeric >= (tier_profit_thresholds->>'gold')::numeric
      and (tier_profit_thresholds->>'diamond_vip')::numeric >= (tier_profit_thresholds->>'platinum')::numeric
    ),
  tier_display_thresholds_syp jsonb not null default '{"bronze":0,"silver":10000,"gold":30000,"platinum":75000,"diamond_vip":150000}'::jsonb
    check (
      jsonb_typeof(tier_display_thresholds_syp) = 'object'
      and (tier_display_thresholds_syp - array['bronze','silver','gold','platinum','diamond_vip']::text[]) = '{}'::jsonb
      and tier_display_thresholds_syp ?& array['bronze','silver','gold','platinum','diamond_vip']
      and (tier_display_thresholds_syp->>'bronze')::integer = 0
      and (tier_display_thresholds_syp->>'silver')::integer >= 0
      and (tier_display_thresholds_syp->>'gold')::integer >= (tier_display_thresholds_syp->>'silver')::integer
      and (tier_display_thresholds_syp->>'platinum')::integer >= (tier_display_thresholds_syp->>'gold')::integer
      and (tier_display_thresholds_syp->>'diamond_vip')::integer >= (tier_display_thresholds_syp->>'platinum')::integer
    ),
  display_syp_per_usd numeric(12,4) not null default 159.75 check (display_syp_per_usd > 0),
  points_per_usd numeric(12,4) not null check (points_per_usd > 0),
  effective_from timestamptz not null,
  created_at timestamptz not null default now(),
  created_by uuid null references auth.users(id)
);

create table if not exists baran_club_private.accounts (
  user_id uuid primary key references auth.users(id) on delete restrict,
  available_points numeric(20,6) not null default 0 check (available_points >= 0),
  recovery_due_points numeric(20,6) not null default 0 check (recovery_due_points >= 0),
  lifetime_earned_points numeric(20,6) not null default 0 check (lifetime_earned_points >= 0),
  rolling_365d_eligible_profit_usd numeric(20,6) not null default 0,
  tier_code text not null default 'bronze' check (tier_code in ('bronze','silver','gold','platinum','diamond_vip')),
  tier_calculated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists baran_club_private.ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  source_order_id uuid references public.orders(id) on delete restrict,
  event_key text not null unique check (length(btrim(event_key)) > 0),
  event_type text not null check (event_type in ('earn','redeem','reversal','adjustment')),
  points_delta numeric(20,6) not null check (points_delta <> 0),
  sale_usd numeric(20,6),
  supplier_cost_usd numeric(20,6),
  profit_usd numeric(20,6),
  policy_version text references baran_club_private.policy_versions(policy_version),
  reverses_ledger_id uuid references baran_club_private.ledger(id),
  reason_code text not null check (length(btrim(reason_code)) > 0),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  actor_id uuid references auth.users(id),
  created_at timestamptz not null default now(),
  check (
    (event_type = 'earn' and points_delta > 0 and source_order_id is not null
      and policy_version is not null and sale_usd is not null and sale_usd > 0
      and supplier_cost_usd is not null and supplier_cost_usd > 0
      and profit_usd is not null and profit_usd > 0
      and profit_usd = sale_usd - supplier_cost_usd)
    or (event_type = 'redeem' and points_delta < 0)
    or (event_type = 'reversal' and points_delta < 0 and reverses_ledger_id is not null)
    or (event_type = 'adjustment' and actor_id is not null)
  )
);

create unique index if not exists baran_club_one_earning_per_order
  on baran_club_private.ledger(source_order_id)
  where event_type = 'earn';

create index if not exists baran_club_ledger_user_created
  on baran_club_private.ledger(user_id, created_at desc);

-- Append-only recovery-due history; only confirmed reversal workflows may create due.
create table if not exists baran_club_private.recovery_due_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  event_key text not null unique check (length(btrim(event_key)) > 0),
  event_type text not null check (event_type in ('created','settled')),
  points_delta numeric(20,6) not null check (
    (event_type='created' and points_delta>0) or (event_type='settled' and points_delta<0)
  ),
  source_event_key text not null check (length(btrim(source_event_key)) > 0),
  created_at timestamptz not null default now()
);
create index if not exists baran_club_recovery_due_user_created
  on baran_club_private.recovery_due_events(user_id,created_at desc);

-- Signed verified profit history is separate from the spendable points ledger.
-- One realized-profit event per completed order, including zero/negative-profit orders.
create table if not exists baran_club_private.realized_profit_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  source_order_id uuid not null references public.orders(id) on delete restrict,
  event_key text not null unique check (length(btrim(event_key)) > 0),
  event_type text not null check (event_type in ('realized','reversal','adjustment')),
  profit_usd numeric(20,6) not null,
  sale_usd numeric(20,6),
  supplier_cost_usd numeric(20,6),
  policy_version text references baran_club_private.policy_versions(policy_version),
  reason_code text not null check (length(btrim(reason_code)) > 0),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata)='object'),
  created_at timestamptz not null default now(),
  check (
    (event_type='realized' and sale_usd is not null and sale_usd>0
      and supplier_cost_usd is not null and supplier_cost_usd>0
      and profit_usd=sale_usd-supplier_cost_usd and policy_version is not null)
    or event_type in ('reversal','adjustment')
  )
);
create unique index if not exists baran_club_one_realized_profit_event_per_order
  on baran_club_private.realized_profit_events(source_order_id)
  where event_type='realized';
create index if not exists baran_club_profit_events_user_created
  on baran_club_private.realized_profit_events(user_id,created_at desc);

create table if not exists baran_club_private.coupons (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  code_hash bytea not null unique check (octet_length(code_hash) > 0),
  points_spent integer not null check (points_spent >= 0),
  discount_amount_usd numeric(12,2) not null check (discount_amount_usd > 0),
  status text not null check (status in ('active','reserved','redeemed','cancelled','expired')),
  reserved_order_id uuid references public.orders(id) on delete restrict,
  reservation_token uuid,
  reserved_until timestamptz,
  redeemed_order_id uuid unique references public.orders(id) on delete restrict,
  redeemed_at timestamptz,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  check (
    (status <> 'reserved') or
    (reserved_order_id is not null and reservation_token is not null and reserved_until is not null)
  ),
  check (
    (status <> 'redeemed') or
    (redeemed_order_id is not null and redeemed_at is not null
      and reserved_order_id = redeemed_order_id and reservation_token is not null)
  )
);

create unique index if not exists baran_club_one_active_reservation_per_order
  on baran_club_private.coupons(reserved_order_id)
  where status = 'reserved';

create table if not exists baran_club_private.coupon_events (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references baran_club_private.coupons(id) on delete restrict,
  event_key text not null unique check (length(btrim(event_key)) > 0),
  event_type text not null check (event_type in ('issued','reserved','released','redeemed','cancelled','expired')),
  actor_id uuid references auth.users(id),
  reason_code text not null check (length(btrim(reason_code)) > 0),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now()
);


-- Coupon lifecycle RPCs below are disposable-test design code only.
-- Reservation timeout never releases a coupon while supplier settlement is unresolved.

-- Reservation is allowed only while the order is pending or awaiting supplier.
create or replace function baran_club_private.reserve_coupon(
  p_coupon_id uuid,p_user_id uuid,p_order_id uuid,p_reservation_token uuid,
  p_reserved_until timestamptz,p_event_key text
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare v_coupon baran_club_private.coupons%rowtype;
begin
  if p_coupon_id is null or p_user_id is null or p_order_id is null
     or p_reservation_token is null or p_reserved_until is null
     or p_reserved_until <= now() or coalesce(length(btrim(p_event_key)),0)<3 then
    raise exception 'BARAN CLUB: invalid coupon reservation input';
  end if;
  perform 1 from public.orders o
   where o.id=p_order_id and o.user_id=p_user_id and o.status in ('pending','awaiting_supplier')
   for update;
  if not found then raise exception 'BARAN CLUB: order owner or checkout state mismatch'; end if;
  select * into v_coupon from baran_club_private.coupons
   where id=p_coupon_id for update;
  if not found or v_coupon.user_id<>p_user_id then
    raise exception 'BARAN CLUB: coupon not found for owner';
  end if;
  if v_coupon.status='reserved' and v_coupon.reserved_order_id=p_order_id
     and v_coupon.reservation_token=p_reservation_token then
    return jsonb_build_object('status','already_reserved','coupon_id',p_coupon_id);
  end if;
  if v_coupon.status<>'active' or (v_coupon.expires_at is not null and v_coupon.expires_at<=now()) then
    raise exception 'BARAN CLUB: coupon is not available';
  end if;
  update baran_club_private.coupons set status='reserved',
    reserved_order_id=p_order_id,reservation_token=p_reservation_token,
    reserved_until=p_reserved_until where id=p_coupon_id;
  insert into baran_club_private.coupon_events(coupon_id,event_key,event_type,reason_code,metadata)
  values(p_coupon_id,p_event_key,'reserved','checkout_coupon_reserved',
    jsonb_build_object('order_id',p_order_id,'reserved_until',p_reserved_until));
  return jsonb_build_object('status','reserved','coupon_id',p_coupon_id,'order_id',p_order_id);
end;
$function$;

create or replace function baran_club_private.redeem_coupon(
  p_coupon_id uuid,p_user_id uuid,p_order_id uuid,p_reservation_token uuid,
  p_actual_discount_usd numeric,p_sale_before_discount_usd numeric,
  p_settlement_proof_id text,p_event_key text
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare v_coupon baran_club_private.coupons%rowtype; v_order_user uuid;
  v_f public.order_fulfillment%rowtype; v_cost_usd numeric(20,6);
  v_recovery_due numeric(20,6);
begin
  if coalesce(length(btrim(p_settlement_proof_id)),0)<3
     or coalesce(length(btrim(p_event_key)),0)<3
     or p_actual_discount_usd is null or p_sale_before_discount_usd is null
     then
    raise exception 'BARAN CLUB: verified settlement and monetary snapshot are required';
  end if;
  select o.user_id into v_order_user from public.orders o
   where o.id=p_order_id and o.status='completed'
     and round(o.total_price_usd,6)=round(p_sale_before_discount_usd-p_actual_discount_usd,6)
   for update;
  if v_order_user is distinct from p_user_id then
    raise exception 'BARAN CLUB: completed order or discounted sale snapshot is not verified';
  end if;
  select * into v_f from public.order_fulfillment f
   where f.order_id=p_order_id for update;
  if not found or v_f.supplier_status<>'completed' or v_f.dispatch_state<>'succeeded'
     or v_f.refund_status<>'not_required' or v_f.supplier_total_cost is null
     or v_f.supplier_total_cost<=0 then
    raise exception 'BARAN CLUB: verified successful fulfillment is required';
  end if;
  if v_f.supplier_cost_currency='USD' then
    v_cost_usd:=v_f.supplier_total_cost;
  elsif v_f.supplier_cost_currency='SYP' and coalesce(v_f.supplier_cost_exchange_rate,0)>0 then
    v_cost_usd:=round(v_f.supplier_total_cost/v_f.supplier_cost_exchange_rate,6);
  else
    raise exception 'BARAN CLUB: verified supplier cost currency or FX is invalid';
  end if;
  select recovery_due_points into v_recovery_due
    from baran_club_private.accounts where user_id=p_user_id for update;
  if coalesce(v_recovery_due,0)>0 then
    raise exception 'BARAN CLUB: coupon redemption is blocked while points recovery due remains';
  end if;
  select * into v_coupon from baran_club_private.coupons
   where id=p_coupon_id for update;
  if not found or v_coupon.user_id<>p_user_id then
    raise exception 'BARAN CLUB: coupon not found for owner';
  end if;
  if v_coupon.status='redeemed' and v_coupon.redeemed_order_id=p_order_id then
    if exists (
      select 1 from baran_club_private.coupon_events e
       where e.coupon_id=p_coupon_id and e.event_type='redeemed'
         and e.metadata->>'order_id'=p_order_id::text
         and e.metadata->>'settlement_proof_id'=p_settlement_proof_id
         and (e.metadata->>'discount_usd')::numeric=p_actual_discount_usd
    ) then
      return jsonb_build_object('status','already_redeemed','coupon_id',p_coupon_id);
    end if;
    raise exception 'BARAN CLUB: conflicting redemption replay';
  end if;
  if v_coupon.status<>'reserved' or v_coupon.reserved_order_id<>p_order_id
     or v_coupon.reservation_token<>p_reservation_token then
    raise exception 'BARAN CLUB: reservation does not match settlement';
  end if;
  if p_actual_discount_usd<=0
     or round(p_actual_discount_usd,2)>v_coupon.discount_amount_usd
     or p_sale_before_discount_usd<=0
     or p_sale_before_discount_usd-p_actual_discount_usd<=v_cost_usd
     or p_actual_discount_usd>least(
       v_coupon.discount_amount_usd,
       round((p_sale_before_discount_usd-v_cost_usd)*0.25,6)
     ) then
    raise exception 'BARAN CLUB: coupon discount exceeds the approved face-value or 25-percent verified gross-profit cap';
  end if;
  update baran_club_private.coupons set status='redeemed',
    redeemed_order_id=p_order_id,redeemed_at=now() where id=p_coupon_id;
  insert into baran_club_private.coupon_events(coupon_id,event_key,event_type,reason_code,metadata)
  values(p_coupon_id,p_event_key,'redeemed','verified_completed_order',
    jsonb_build_object('order_id',p_order_id,'discount_usd',p_actual_discount_usd,
      'sale_before_discount_usd',p_sale_before_discount_usd,'supplier_cost_usd',v_cost_usd,
      'settlement_proof_id',p_settlement_proof_id));
  return jsonb_build_object('status','redeemed','coupon_id',p_coupon_id,'order_id',p_order_id);
end;
$function$;

create or replace function baran_club_private.release_coupon(
  p_coupon_id uuid,p_user_id uuid,p_order_id uuid,p_reservation_token uuid,
  p_verified_outcome text,p_settlement_proof_id text,p_event_key text
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare v_coupon baran_club_private.coupons%rowtype; v_next_status text;
  v_order_status text; v_f public.order_fulfillment%rowtype;
  v_unmatched_payment_count integer;
begin
  if p_verified_outcome is distinct from 'failed'
     or coalesce(length(btrim(p_settlement_proof_id)),0)<3
     or coalesce(length(btrim(p_event_key)),0)<3 then
    raise exception 'BARAN CLUB: release requires verified cancellation or failure proof';
  end if;
  select o.status into v_order_status from public.orders o
   where o.id=p_order_id and o.user_id=p_user_id for update;
  if v_order_status is distinct from 'rejected' then
    raise exception 'BARAN CLUB: order is not in the production failed-refund state';
  end if;
  select * into v_f from public.order_fulfillment f where f.order_id=p_order_id for update;
  if not found or v_f.supplier_status<>'failed' or v_f.dispatch_state<>'refunded'
     or v_f.refund_status<>'completed' or v_f.refund_transaction_id is null
     or v_f.refund_transaction_id::text<>p_settlement_proof_id then
    raise exception 'BARAN CLUB: matching supplier refund transaction is not verified';
  end if;
  if not exists (
    select 1 from public.wallet_transactions r
     where r.id=v_f.refund_transaction_id and r.order_id=p_order_id
       and r.user_id=p_user_id and r.transaction_type='order_refund'
  ) then
    raise exception 'BARAN CLUB: refund transaction row is missing or does not match order';
  end if;
  select count(*) into v_unmatched_payment_count
    from (
      select p.currency,sum(p.amount) as paid_amount
        from public.wallet_transactions p
       where p.order_id=p_order_id and p.user_id=p_user_id
         and p.transaction_type='order_payment'
       group by p.currency
    ) paid
   where paid.paid_amount<>coalesce((
     select sum(r.amount) from public.wallet_transactions r
      where r.order_id=p_order_id and r.user_id=p_user_id
        and r.transaction_type='order_refund' and r.currency=paid.currency
   ),0);
  if v_unmatched_payment_count<>0 then
    raise exception 'BARAN CLUB: full wallet refund amount is not verified';
  end if;
  select * into v_coupon from baran_club_private.coupons
   where id=p_coupon_id for update;
  if not found or v_coupon.user_id<>p_user_id then
    raise exception 'BARAN CLUB: coupon not found for owner';
  end if;
  if v_coupon.status='active' and v_coupon.reserved_order_id is null then
    if exists (
      select 1 from baran_club_private.coupon_events e
       where e.coupon_id=p_coupon_id and e.event_type='released'
         and e.metadata->>'order_id'=p_order_id::text
         and e.metadata->>'settlement_proof_id'=p_settlement_proof_id
         and e.reason_code='verified_'||p_verified_outcome
    ) then
      return jsonb_build_object('status','already_released','coupon_id',p_coupon_id);
    end if;
    raise exception 'BARAN CLUB: no matching verified release exists';
  end if;
  if v_coupon.status<>'reserved' or v_coupon.reserved_order_id<>p_order_id
     or v_coupon.reservation_token<>p_reservation_token then
    raise exception 'BARAN CLUB: reservation does not match verified release';
  end if;
  v_next_status:=case when v_coupon.expires_at is not null and v_coupon.expires_at<=now()
    then 'expired' else 'active' end;
  update baran_club_private.coupons set status=v_next_status,
    reserved_order_id=null,reservation_token=null,reserved_until=null where id=p_coupon_id;
  insert into baran_club_private.coupon_events(coupon_id,event_key,event_type,reason_code,metadata)
  values(p_coupon_id,p_event_key,'released','verified_'||p_verified_outcome,
    jsonb_build_object('order_id',p_order_id,'status_after_release',v_next_status,
      'settlement_proof_id',p_settlement_proof_id));
  return jsonb_build_object('status',v_next_status,'coupon_id',p_coupon_id);
end;
$function$;

create or replace function baran_club_private.expire_coupon(p_coupon_id uuid,p_event_key text)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare v_coupon baran_club_private.coupons%rowtype;
begin
  select * into v_coupon from baran_club_private.coupons where id=p_coupon_id for update;
  if not found then raise exception 'BARAN CLUB: coupon not found'; end if;
  if v_coupon.status='reserved' then
    return jsonb_build_object('status','reservation_pending_settlement','coupon_id',p_coupon_id);
  end if;
  if v_coupon.status in ('redeemed','cancelled','expired') then
    return jsonb_build_object('status',v_coupon.status,'coupon_id',p_coupon_id);
  end if;
  if v_coupon.expires_at is null or v_coupon.expires_at>now() then
    raise exception 'BARAN CLUB: coupon has not expired';
  end if;
  if coalesce(length(btrim(p_event_key)),0)<3 then
    raise exception 'BARAN CLUB: expiry event key is required';
  end if;
  update baran_club_private.coupons set status='expired' where id=p_coupon_id;
  insert into baran_club_private.coupon_events(coupon_id,event_key,event_type,reason_code)
  values(p_coupon_id,p_event_key,'expired','coupon_expiry_reached');
  return jsonb_build_object('status','expired','coupon_id',p_coupon_id);
end;
$function$;

create or replace function baran_club_private.tier_snapshot(
  p_user_id uuid,
  p_policy_version text,
  p_as_of timestamptz default now()
) returns table (
  rolling_profit_usd numeric(20,6),
  tier_code text,
  reward_rate numeric(9,6)
)
language sql
stable
security definer
set search_path = pg_catalog, baran_club_private
as $$
  with totals as (
    select round(coalesce(sum(e.profit_usd), 0), 6) as profit
      from baran_club_private.realized_profit_events e
     where e.user_id = p_user_id
       and e.event_type in ('realized','reversal','adjustment')
       and e.created_at >= p_as_of - interval '365 days'
       and e.created_at <= p_as_of
  ),
  active_policy as (
    select p.tier_reward_rates, p.tier_profit_thresholds
      from baran_club_private.policy_versions p
     where p.policy_version = p_policy_version
       and not p.is_simulation_only
       and p.effective_from <= p_as_of
  ),
  tier_choice as (
    select t.profit, p.tier_reward_rates,
      case
        when t.profit >= (p.tier_profit_thresholds->>'diamond_vip')::numeric then 'diamond_vip'
        when t.profit >= (p.tier_profit_thresholds->>'platinum')::numeric then 'platinum'
        when t.profit >= (p.tier_profit_thresholds->>'gold')::numeric then 'gold'
        when t.profit >= (p.tier_profit_thresholds->>'silver')::numeric then 'silver'
        else 'bronze'
      end as selected_tier
    from totals t
    cross join active_policy p
  )
  select c.profit, c.selected_tier,
    (c.tier_reward_rates->>c.selected_tier)::numeric
  from tier_choice c;
$$;

create or replace function baran_club_private.validate_realized_profit_event()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, baran_club_private
as $baran_profit_event$
declare
  v_order public.orders%rowtype;
  v_f public.order_fulfillment%rowtype;
  v_cost_usd numeric(20,6);
  v_policy baran_club_private.policy_versions%rowtype;
begin
  if new.event_type <> 'realized' then
    raise exception 'BARAN CLUB: reversal/adjustment profit events require a separately approved authoritative evidence workflow';
  end if;
  select * into v_order from public.orders where id=new.source_order_id;
  if not found or v_order.user_id<>new.user_id or v_order.status<>'completed'
     or v_order.total_price_usd is null or v_order.total_price_usd<=0 then
    raise exception 'BARAN CLUB: realized-profit source order is not verified completed order';
  end if;
  select * into v_f from public.order_fulfillment where order_id=new.source_order_id;
  if not found or v_f.supplier_status<>'completed' or v_f.dispatch_state<>'succeeded'
     or v_f.refund_status<>'not_required' or v_f.supplier_total_cost is null
     or v_f.supplier_total_cost<=0 then
    raise exception 'BARAN CLUB: realized-profit fulfillment is not verified';
  end if;
  if v_f.supplier_cost_currency='USD' then
    v_cost_usd:=v_f.supplier_total_cost;
  elsif v_f.supplier_cost_currency='SYP' and coalesce(v_f.supplier_cost_exchange_rate,0)>0 then
    v_cost_usd:=round(v_f.supplier_total_cost/v_f.supplier_cost_exchange_rate,6);
  else
    raise exception 'BARAN CLUB: realized-profit supplier currency or FX is invalid';
  end if;
  select * into v_policy from baran_club_private.policy_versions
   where policy_version=new.policy_version;
  if not found or v_policy.is_simulation_only or v_policy.effective_from>now() then
    raise exception 'BARAN CLUB: realized-profit policy is not effective';
  end if;
  if round(new.sale_usd,6)<>round(v_order.total_price_usd,6)
     or round(new.supplier_cost_usd,6)<>round(v_cost_usd,6)
     or round(new.profit_usd,6)<>round(new.sale_usd-new.supplier_cost_usd,6) then
    raise exception 'BARAN CLUB: signed realized-profit snapshot does not match verified order economics';
  end if;
  return new;
end;
$baran_profit_event$;

create or replace function baran_club_private.validate_ledger_insert()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, baran_club_private
as $$
declare
  v_order public.orders%rowtype;
  v_f public.order_fulfillment%rowtype;
  v_policy baran_club_private.policy_versions%rowtype;
  v_category text;
  v_cost_usd numeric(20,6);
  v_already_reversed numeric(20,6);
  v_tier record;
begin
  if new.event_type = 'earn' then
    select * into v_order
      from public.orders
     where id = new.source_order_id;
    if not found then
      raise exception 'BARAN CLUB: source order not found';
    end if;
    if v_order.user_id <> new.user_id or v_order.status <> 'completed'
       or v_order.total_price_usd is null or v_order.total_price_usd <= 0 then
      raise exception 'BARAN CLUB: order owner, status, or sale amount is not eligible';
    end if;

    select * into v_f
      from public.order_fulfillment
     where order_id = new.source_order_id;
    if not found or v_f.supplier_status <> 'completed'
       or v_f.dispatch_state <> 'succeeded'
       or v_f.refund_status <> 'not_required'
       or v_f.supplier_total_cost is null or v_f.supplier_total_cost <= 0 then
      raise exception 'BARAN CLUB: verified completed fulfillment is required';
    end if;

    select p.category into v_category
      from public.products p
     where p.product_code = v_order.product_code;
    -- Category is optional analytics metadata only. Unknown/new categories are not excluded.

    if v_f.supplier_cost_currency = 'USD' then
      v_cost_usd := v_f.supplier_total_cost;
    elsif v_f.supplier_cost_currency = 'SYP'
       and coalesce(v_f.supplier_cost_exchange_rate, 0) > 0 then
      v_cost_usd := round(v_f.supplier_total_cost / v_f.supplier_cost_exchange_rate, 6);
    else
      raise exception 'BARAN CLUB: supplier cost currency or exchange rate is invalid';
    end if;

    select * into v_policy
      from baran_club_private.policy_versions
     where policy_version = new.policy_version;
    if not found or v_policy.is_simulation_only or v_policy.effective_from > now() then
      raise exception 'BARAN CLUB: policy is not effective';
    end if;

    if round(new.sale_usd, 6) <> round(v_order.total_price_usd, 6)
       or round(new.supplier_cost_usd, 6) <> v_cost_usd
       or round(new.profit_usd, 6) <> round(new.sale_usd - new.supplier_cost_usd, 6)
       or new.profit_usd <= 0 then
      raise exception 'BARAN CLUB: reward snapshot does not match verified order economics';
    end if;

    insert into baran_club_private.accounts(user_id)
    values (new.user_id)
    on conflict (user_id) do nothing;
    perform 1 from baran_club_private.accounts a
     where a.user_id = new.user_id for update;
    select * into v_tier
      from baran_club_private.tier_snapshot(new.user_id, v_policy.policy_version, now());

    if new.metadata->>'tier_code' is distinct from v_tier.tier_code
       or coalesce((new.metadata->>'reward_rate')::numeric, -1) <> v_tier.reward_rate
       or round(new.points_delta, 6) <>
          round(new.profit_usd * v_tier.reward_rate * v_policy.points_per_usd, 6) then
      raise exception 'BARAN CLUB: reward tier snapshot does not match rolling 365-day profit and policy';
    end if;
  elsif new.event_type = 'reversal' then
    -- Lock the original earning row so concurrent partial reversals cannot exceed it.
    perform 1
      from baran_club_private.ledger l
     where l.id = new.reverses_ledger_id
       and l.event_type = 'earn'
       and l.user_id = new.user_id
     for update;
    if not found then
      raise exception 'BARAN CLUB: reversal must reference the same user''s earning event';
    end if;

    select coalesce(sum(-l.points_delta), 0)
      into v_already_reversed
      from baran_club_private.ledger l
     where l.event_type = 'reversal'
       and l.reverses_ledger_id = new.reverses_ledger_id;

    if v_already_reversed + abs(new.points_delta) >
       (select l.points_delta from baran_club_private.ledger l where l.id = new.reverses_ledger_id) then
      raise exception 'BARAN CLUB: reversal exceeds the unreversed earning balance';
    end if;
  end if;

  return new;
end;
$$;

create or replace function baran_club_private.award_completed_order(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, baran_club_private
as $$
declare
  v_order public.orders%rowtype;
  v_f public.order_fulfillment%rowtype;
  v_policy baran_club_private.policy_versions%rowtype;
  v_category text;
  v_cost_usd numeric(20,6);
  v_profit_usd numeric(20,6);
  v_points numeric(20,6) := 0;
  v_recovery_due numeric(20,6) := 0;
  v_recovery_settled numeric(20,6) := 0;
  v_points_available numeric(20,6) := 0;
  v_ledger_id uuid;
  v_existing_points numeric(20,6);
  v_profit_event_id uuid;
  v_tier record;
  v_tier_after record;
begin
  select * into v_order from public.orders where id=p_order_id for update;
  if not found then raise exception 'BARAN CLUB: order not found'; end if;

  -- Enforce trusted order-time catalog provenance inside the award engine itself.
  -- to_jsonb keeps this isolated draft parseable against older fixtures; missing/null/unknown fails closed.
  if (to_jsonb(v_order)->>'catalog_fulfillment_class') is distinct from 'automatic_supplier' then
    raise exception 'BARAN CLUB: order catalog fulfillment classification is not eligible';
  end if;

  select e.id into v_profit_event_id
    from baran_club_private.realized_profit_events e
   where e.source_order_id=p_order_id and e.event_type='realized';
  if found then
    select l.id,l.points_delta into v_ledger_id,v_existing_points
      from baran_club_private.ledger l
     where l.source_order_id=p_order_id and l.event_type='earn';
    return jsonb_build_object('status','already_processed','profit_event_id',v_profit_event_id,
      'ledger_id',v_ledger_id,'points',coalesce(v_existing_points,0));
  end if;

  if v_order.status<>'completed' or v_order.total_price_usd is null or v_order.total_price_usd<=0 then
    raise exception 'BARAN CLUB: order is not completed with a valid sale amount';
  end if;

  select * into v_f from public.order_fulfillment where order_id=p_order_id;
  if not found or v_f.supplier_status<>'completed' or v_f.dispatch_state<>'succeeded'
     or v_f.refund_status<>'not_required' or v_f.supplier_total_cost is null
     or v_f.supplier_total_cost<=0 then
    raise exception 'BARAN CLUB: verified completed fulfillment is required';
  end if;

  select p.category into v_category from public.products p where p.product_code=v_order.product_code;
  -- Category is analytics only; all automatic-store categories remain covered.

  if v_f.supplier_cost_currency='USD' then
    v_cost_usd:=v_f.supplier_total_cost;
  elsif v_f.supplier_cost_currency='SYP' and coalesce(v_f.supplier_cost_exchange_rate,0)>0 then
    v_cost_usd:=round(v_f.supplier_total_cost/v_f.supplier_cost_exchange_rate,6);
  else
    raise exception 'BARAN CLUB: supplier cost currency or exchange rate is invalid';
  end if;

  select * into v_policy from baran_club_private.policy_versions
   where not is_simulation_only and effective_from<=now()
   order by effective_from desc,created_at desc limit 1;
  if not found then raise exception 'BARAN CLUB: no active production policy is effective'; end if;

  v_profit_usd:=round(v_order.total_price_usd-v_cost_usd,6);

  insert into baran_club_private.accounts(user_id) values(v_order.user_id)
  on conflict(user_id) do nothing;
  -- Serialize all earning and loss events for this member before reading their pre-order tier.
  perform 1 from baran_club_private.accounts a where a.user_id=v_order.user_id for update;

  select * into v_tier from baran_club_private.tier_snapshot(v_order.user_id,v_policy.policy_version,now());

  -- Only positive realized profit earns points. The tier rate is snapshotted before this order.
  if v_profit_usd>0 then
    v_points:=round(v_profit_usd*v_tier.reward_rate*v_policy.points_per_usd,6);
    if v_points>0 then
      insert into baran_club_private.ledger
        (user_id,source_order_id,event_key,event_type,points_delta,sale_usd,supplier_cost_usd,
         profit_usd,policy_version,reason_code,metadata)
      values
        (v_order.user_id,p_order_id,'earn:'||p_order_id::text,'earn',v_points,
         v_order.total_price_usd,v_cost_usd,v_profit_usd,v_policy.policy_version,
         'completed_verified_order',jsonb_build_object('category',v_category,
           'tier_code',v_tier.tier_code,'reward_rate',v_tier.reward_rate,
           'rolling_365d_profit_before_usd',v_tier.rolling_profit_usd))
      on conflict(source_order_id) where event_type='earn' do nothing
      returning id,points_delta into v_ledger_id,v_existing_points;
      if v_ledger_id is null then
        select l.id,l.points_delta into v_ledger_id,v_existing_points
          from baran_club_private.ledger l where l.source_order_id=p_order_id and l.event_type='earn';
        if v_ledger_id is null then raise exception 'BARAN CLUB: earning event conflict without matching ledger row'; end if;
      end if;
    end if;
  end if;

  -- Record every verified signed profit, including zero and losses, separately from points.
  insert into baran_club_private.realized_profit_events
    (user_id,source_order_id,event_key,event_type,profit_usd,sale_usd,supplier_cost_usd,
     policy_version,reason_code,metadata)
  values
    (v_order.user_id,p_order_id,'profit:'||p_order_id::text,'realized',v_profit_usd,
     v_order.total_price_usd,v_cost_usd,v_policy.policy_version,
     case when v_profit_usd>0 then 'verified_realized_profit'
          when v_profit_usd<0 then 'verified_realized_loss'
          else 'verified_zero_profit' end,
     jsonb_build_object('category',v_category,'points_awarded',coalesce(v_points,0),
       'tier_before_order',v_tier.tier_code))
  on conflict(source_order_id) where event_type='realized' do nothing
  returning id into v_profit_event_id;

  if v_profit_event_id is null then
    raise exception 'BARAN CLUB: realized-profit event conflict; transaction rolled back';
  end if;

  select * into v_tier_after from baran_club_private.tier_snapshot(v_order.user_id,v_policy.policy_version,now());

  select recovery_due_points into v_recovery_due
    from baran_club_private.accounts where user_id=v_order.user_id;
  v_recovery_settled:=least(coalesce(v_recovery_due,0),coalesce(v_points,0));
  v_points_available:=coalesce(v_points,0)-v_recovery_settled;

  update baran_club_private.accounts
     set recovery_due_points=recovery_due_points-v_recovery_settled,
         available_points=available_points+v_points_available,
         lifetime_earned_points=lifetime_earned_points+coalesce(v_points,0),
         rolling_365d_eligible_profit_usd=v_tier_after.rolling_profit_usd,
         tier_code=v_tier_after.tier_code,tier_calculated_at=now(),updated_at=now()
   where user_id=v_order.user_id;

  if v_recovery_settled>0 then
    insert into baran_club_private.recovery_due_events
      (user_id,event_key,event_type,points_delta,source_event_key)
    values(v_order.user_id,'settle:earn:'||p_order_id::text,'settled',-v_recovery_settled,
      'earn:'||p_order_id::text);
  end if;

  return jsonb_build_object(
    'status',case when v_profit_usd>0 and coalesce(v_points,0)>0 then 'awarded' else 'not_rewardable' end,
    'reason',case when v_profit_usd<0 then 'verified_realized_loss'
                  when v_profit_usd=0 then 'zero_realized_profit'
                  when coalesce(v_points,0)=0 then 'calculated_points_zero'
                  else null end,
    'profit_event_id',v_profit_event_id,'ledger_id',v_ledger_id,'points',coalesce(v_points,0),
    'points_to_recovery_due',v_recovery_settled,'points_available',v_points_available,
    'recovery_due_remaining',coalesce(v_recovery_due,0)-v_recovery_settled,
    'realized_profit_usd',v_profit_usd,'tier_applied',v_tier.tier_code,
    'reward_rate',v_tier.reward_rate,'tier_after_award',v_tier_after.tier_code,
    'rolling_365d_profit_before_usd',v_tier.rolling_profit_usd,
    'rolling_365d_profit_after_usd',v_tier_after.rolling_profit_usd);
end;
$$;

create or replace function public.baran_club_get_my_membership()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth, baran_club_private
as $baran_club_membership$
declare
  v_user_id uuid := auth.uid();
  v_policy baran_club_private.policy_versions%rowtype;
  v_tier record;
  v_balance numeric(20,6) := 0;
  v_recovery_due numeric(20,6) := 0;
  v_lifetime numeric(20,6) := 0;
  v_threshold numeric(20,6);
  v_next_tier_code text;
  v_next_threshold numeric(20,6);
  v_remaining numeric(20,6);
  v_progress numeric(9,4);
  v_display_threshold integer;
  v_next_display_threshold integer;
  v_display_remaining integer;
begin
  if v_user_id is null then
    raise exception 'BARAN CLUB: authenticated customer session is required';
  end if;

  select * into v_policy
    from baran_club_private.policy_versions
   where not is_simulation_only
     and effective_from <= now()
   order by effective_from desc, created_at desc
   limit 1;

  if not found then
    return jsonb_build_object('status','not_configured');
  end if;

  select * into v_tier
    from baran_club_private.tier_snapshot(v_user_id, v_policy.policy_version, now());

  select coalesce(a.available_points,0), coalesce(a.recovery_due_points,0),
         coalesce(a.lifetime_earned_points,0)
    into v_balance, v_recovery_due, v_lifetime
    from baran_club_private.accounts a
   where a.user_id = v_user_id;

  v_balance := coalesce(v_balance,0);
  v_recovery_due := coalesce(v_recovery_due,0);
  v_lifetime := coalesce(v_lifetime,0);
  v_threshold := (v_policy.tier_profit_thresholds->>v_tier.tier_code)::numeric;
  v_display_threshold := (v_policy.tier_display_thresholds_syp->>v_tier.tier_code)::integer;
  v_next_tier_code := case v_tier.tier_code
    when 'bronze' then 'silver'
    when 'silver' then 'gold'
    when 'gold' then 'platinum'
    when 'platinum' then 'diamond_vip'
    else null
  end;
  if v_next_tier_code is not null then
    v_next_threshold := (v_policy.tier_profit_thresholds->>v_next_tier_code)::numeric;
    v_next_display_threshold := (v_policy.tier_display_thresholds_syp->>v_next_tier_code)::integer;
    v_display_remaining := greatest(v_next_display_threshold - round(v_tier.rolling_profit_usd * v_policy.display_syp_per_usd)::integer,0);
    v_remaining := greatest(v_next_threshold-v_tier.rolling_profit_usd,0);
    v_progress := greatest(0,least(100,
      round(((v_tier.rolling_profit_usd-v_threshold)
        / nullif(v_next_threshold-v_threshold,0))*100,4)));
  else
    v_remaining := 0;
    v_progress := 100;
  end if;

  return jsonb_build_object(
    'status','ok',
    'points_balance',v_balance,
    'points_recovery_due',v_recovery_due,
    'redemption_allowed',v_recovery_due=0,
    'lifetime_earned_points',v_lifetime,
    'rolling_365d_profit_usd',v_tier.rolling_profit_usd,
    'tier_code',v_tier.tier_code,
    'tier_threshold_usd',v_threshold,
    'tier_threshold_syp',v_display_threshold,
    'display_syp_per_usd',v_policy.display_syp_per_usd,
    'next_tier_code',v_next_tier_code,
    'next_tier_threshold_usd',v_next_threshold,
    'next_tier_threshold_syp',v_next_display_threshold,
    'profit_to_next_tier_syp',v_display_remaining,
    'profit_to_next_tier_usd',v_remaining,
    'tier_progress_percent',v_progress,
    'reward_rate',v_tier.reward_rate,
    'policy_version',v_policy.policy_version,
    'calculated_at',now()
  );
end;
$baran_club_membership$;


-- Customer-safe, paginated activity read. Identity is always taken from auth.uid();
-- no customer identifier, supplier data, order UUID, or internal metadata is accepted/exposed.
create or replace function public.baran_club_get_my_activity(
  p_limit integer default 20,
  p_before_at timestamptz default null,
  p_before_event_id uuid default null
) returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, auth, baran_club_private
as $baran_club_activity$
declare
  v_user_id uuid := auth.uid();
  v_limit integer := least(greatest(coalesce(p_limit,20),1),50);
  v_items jsonb;
  v_has_more boolean := false;
  v_next_at timestamptz;
  v_next_id uuid;
begin
  if v_user_id is null then
    raise exception 'BARAN CLUB: authenticated customer session is required';
  end if;
  if (p_before_at is null) <> (p_before_event_id is null) then
    raise exception 'BARAN CLUB: both activity cursor fields must be supplied together';
  end if;

  with activity as (
    select l.id as event_id,l.created_at as occurred_at,
      case l.event_type
        when 'earn' then 'earned'
        when 'redeem' then 'spent'
        when 'reversal' then 'reversal'
        else 'adjustment'
      end as event_type,
      l.points_delta,
      case l.reason_code
        when 'completed_verified_order' then 'نقاط من طلب مكتمل ومتحقق'
        when 'verified_realized_profit' then 'نقاط من ربح محقق وموثق'
        when 'verified_realized_loss' then 'تصحيح ربح موثق'
        when 'verified_zero_profit' then 'طلب دون ربح محقق'
        else 'حركة نقاط موثقة'
      end as display_reason
    from baran_club_private.ledger l
    where l.user_id=v_user_id

    union all

    select r.id,r.created_at,
      case r.event_type
        when 'created' then 'recovery_due'
        else 'recovery_offset'
      end,
      r.points_delta,
      case r.event_type
        when 'created' then 'رصيد نقاط قيد التسوية بعد تصحيح موثق'
        else 'تسوية من نقاط مكتسبة لاحقاً'
      end
    from baran_club_private.recovery_due_events r
    where r.user_id=v_user_id
  ),
  page as (
    select * from activity
    where p_before_at is null
       or (occurred_at,event_id)<(p_before_at,p_before_event_id)
    order by occurred_at desc,event_id desc
    limit v_limit+1
  ),
  visible as (
    select * from page
    order by occurred_at desc,event_id desc
    limit v_limit
  ),
  last_visible as (
    select occurred_at,event_id from visible
    order by occurred_at asc,event_id asc
    limit 1
  )
  select
    (select coalesce(jsonb_agg(jsonb_build_object(
      'event_id',v.event_id,
      'occurred_at',v.occurred_at,
      'event_type',v.event_type,
      'points_delta',v.points_delta,
      'display_reason',v.display_reason
    ) order by v.occurred_at desc,v.event_id desc),'[]'::jsonb) from visible v),
    (select count(*)>v_limit from page),
    (select occurred_at from last_visible),
    (select event_id from last_visible)
  into v_items,v_has_more,v_next_at,v_next_id;

  return jsonb_build_object(
    'status','ok',
    'items',coalesce(v_items,'[]'::jsonb),
    'has_more',v_has_more,
    'next_cursor',case when v_has_more then
      jsonb_build_object('occurred_at',v_next_at,'event_id',v_next_id)
      else null end
  );
end;
$baran_club_activity$;

create or replace function baran_club_private.reject_ledger_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, baran_club_private
as $$
begin
  raise exception 'BARAN CLUB immutable history or policy cannot be changed';
end;
$$;

create trigger baran_club_profit_event_validate_insert
  before insert on baran_club_private.realized_profit_events
  for each row execute function baran_club_private.validate_realized_profit_event();

create trigger baran_club_profit_events_append_only
  before update or delete on baran_club_private.realized_profit_events
  for each row execute function baran_club_private.reject_ledger_mutation();

create trigger baran_club_ledger_validate_insert
  before insert on baran_club_private.ledger
  for each row execute function baran_club_private.validate_ledger_insert();

create trigger baran_club_policy_immutable
  before update or delete on baran_club_private.policy_versions
  for each row execute function baran_club_private.reject_ledger_mutation();

create trigger baran_club_ledger_append_only
  before update or delete on baran_club_private.ledger
  for each row execute function baran_club_private.reject_ledger_mutation();

create trigger baran_club_recovery_due_events_append_only
  before update or delete on baran_club_private.recovery_due_events
  for each row execute function baran_club_private.reject_ledger_mutation();

create trigger baran_club_coupon_events_append_only
  before update or delete on baran_club_private.coupon_events
  for each row execute function baran_club_private.reject_ledger_mutation();

alter table baran_club_private.policy_versions enable row level security;
alter table baran_club_private.accounts enable row level security;
alter table baran_club_private.ledger enable row level security;
alter table baran_club_private.recovery_due_events enable row level security;
alter table baran_club_private.realized_profit_events enable row level security;
alter table baran_club_private.coupons enable row level security;
alter table baran_club_private.coupon_events enable row level security;

revoke all on schema baran_club_private from public, anon, authenticated;
revoke all on all tables in schema baran_club_private from public, anon, authenticated;
revoke all on all sequences in schema baran_club_private from public, anon, authenticated;
revoke all on function baran_club_private.reject_ledger_mutation() from public, anon, authenticated;
revoke all on function baran_club_private.validate_ledger_insert() from public, anon, authenticated;
revoke all on function baran_club_private.validate_realized_profit_event() from public, anon, authenticated;
revoke all on function baran_club_private.tier_snapshot(uuid,text,timestamptz) from public, anon, authenticated;
revoke all on function baran_club_private.award_completed_order(uuid) from public, anon, authenticated;
revoke all on function public.baran_club_get_my_membership() from public, anon;
grant execute on function public.baran_club_get_my_membership() to authenticated;
revoke all on function public.baran_club_get_my_activity(integer,timestamptz,uuid) from public, anon;
grant execute on function public.baran_club_get_my_activity(integer,timestamptz,uuid) to authenticated;

revoke all on function baran_club_private.reserve_coupon(uuid,uuid,uuid,uuid,timestamptz,text) from public, anon, authenticated;
revoke all on function baran_club_private.redeem_coupon(uuid,uuid,uuid,uuid,numeric,numeric,text,text) from public, anon, authenticated;
revoke all on function baran_club_private.release_coupon(uuid,uuid,uuid,uuid,text,text,text) from public, anon, authenticated;
revoke all on function baran_club_private.expire_coupon(uuid,text) from public, anon, authenticated;

grant usage on schema baran_club_private to service_role;
grant select,insert on baran_club_private.realized_profit_events to service_role;
grant select,insert on baran_club_private.recovery_due_events to service_role;
grant execute on function baran_club_private.award_completed_order(uuid) to service_role;

grant execute on function baran_club_private.reserve_coupon(uuid,uuid,uuid,uuid,timestamptz,text) to service_role;
grant execute on function baran_club_private.redeem_coupon(uuid,uuid,uuid,uuid,numeric,numeric,text,text) to service_role;
grant execute on function baran_club_private.release_coupon(uuid,uuid,uuid,uuid,text,text,text) to service_role;
grant execute on function baran_club_private.expire_coupon(uuid,text) to service_role;


commit;
