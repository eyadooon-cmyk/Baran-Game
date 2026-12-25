-- BARAN CLUB purchase-based tiers + future-only Silver gift reservation.
-- Qualification is verified net paid purchase value in the rolling 365-day window.
-- No gift is enabled or issued by this migration.

create table if not exists private.baran_club_purchase_tier_policy (
  policy_version text not null,
  tier_code text not null check (tier_code in ('bronze','silver','gold','platinum','diamond_vip')),
  tier_label text not null,
  threshold_purchase_syp numeric(20,6) not null check (threshold_purchase_syp >= 0),
  sort_order integer not null check (sort_order >= 0),
  primary key (policy_version, tier_code),
  unique (policy_version, sort_order),
  unique (policy_version, threshold_purchase_syp)
);

insert into private.baran_club_purchase_tier_policy
  (policy_version,tier_code,tier_label,threshold_purchase_syp,sort_order)
values
  ('baran-club-purchases-v1-2026-12-25','bronze','BRONZE',0,0),
  ('baran-club-purchases-v1-2026-12-25','silver','SILVER',10000,1),
  ('baran-club-purchases-v1-2026-12-25','gold','GOLD',25000,2),
  ('baran-club-purchases-v1-2026-12-25','platinum','PLATINUM',50000,3),
  ('baran-club-purchases-v1-2026-12-25','diamond_vip','DIAMOND VIP',100000,4)
on conflict (policy_version,tier_code) do update
set tier_label=excluded.tier_label,
    threshold_purchase_syp=excluded.threshold_purchase_syp,
    sort_order=excluded.sort_order;

alter table private.baran_club_purchase_tier_policy enable row level security;
revoke all on table private.baran_club_purchase_tier_policy
  from public, anon, authenticated, service_role;

-- Reserve one optional, one-time gift at first Silver achievement.
-- It remains disabled and unapproved; this table does not issue or fulfill gifts.
create table if not exists private.baran_club_reward_policy (
  reward_key text primary key,
  milestone_tier_code text not null check (milestone_tier_code='silver'),
  reward_type text not null check (reward_type='gift'),
  enabled boolean not null default false,
  reward_description text,
  max_cost_syp numeric(20,6) check (max_cost_syp is null or max_cost_syp > 0),
  requires_manual_approval boolean not null default true check (requires_manual_approval),
  approved_at timestamptz,
  approved_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    enabled is false
    or (
      approved_at is not null
      and approved_by is not null
      and max_cost_syp is not null
      and reward_description is not null
      and length(trim(reward_description)) > 0
    )
  )
);

insert into private.baran_club_reward_policy
  (reward_key,milestone_tier_code,reward_type,enabled,reward_description,max_cost_syp,requires_manual_approval)
values
  ('baran-club-silver-first-reach-gift-v1','silver','gift',false,null,null,true)
on conflict (reward_key) do nothing;

alter table private.baran_club_reward_policy enable row level security;
revoke all on table private.baran_club_reward_policy
  from public, anon, authenticated, service_role;

-- Idempotency reservation for a future, explicitly approved one-time gift.
-- No claim rows are created now; no automatic gift delivery is implemented.
create table if not exists private.baran_club_reward_claims (
  id uuid primary key default gen_random_uuid(),
  reward_key text not null references private.baran_club_reward_policy(reward_key),
  user_id uuid not null references auth.users(id),
  status text not null default 'pending_approval'
    check (status in ('pending_approval','approved','fulfilled','cancelled')),
  reached_tier_at timestamptz not null,
  approved_at timestamptz,
  approved_by uuid references auth.users(id),
  fulfilled_at timestamptz,
  fulfillment_reference text,
  cost_syp numeric(20,6) check (cost_syp is null or cost_syp > 0),
  created_at timestamptz not null default now(),
  unique (user_id,reward_key),
  check (status not in ('approved','fulfilled') or (approved_at is not null and approved_by is not null)),
  check (status <> 'fulfilled' or (fulfilled_at is not null and cost_syp is not null))
);

alter table private.baran_club_reward_claims enable row level security;
revoke all on table private.baran_club_reward_claims
  from public, anon, authenticated, service_role;

-- Purchase value is now the sole tier basis. Preserve any historical profit
-- events for audit, but stop generating new membership-profit events.
drop trigger if exists baran_club_record_profit_after_order_completion
  on public.orders;

-- This helper returns only completed, paid, fully fulfilled and non-refunded
-- SYP purchases with matching wallet payment + paid intent evidence.
-- Legacy orders without orders.completed_at use fulfillment.updated_at and
-- expose that provenance to admin; new records use orders.completed_at.
create or replace function private.baran_club_verified_purchases(
  p_user_id uuid,
  p_as_of timestamptz
)
returns table (
  order_id uuid,
  product_code text,
  purchase_at timestamptz,
  purchase_amount_syp numeric(20,6),
  completion_timestamp_source text
)
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select
    o.id,
    o.product_code,
    paid.paid_at,
    o.total_price_syp::numeric(20,6),
    case when o.completed_at is not null
      then 'orders.completed_at'
      else 'order_fulfillment.updated_at_legacy'
    end
  from public.orders o
  join public.order_fulfillment f on f.order_id=o.id
  join lateral (
    select count(*) as intent_count,min(i.paid_at) as paid_at
    from private.baran_payment_intents i
    join public.wallet_transactions w on w.id::text=i.provider_transaction_id
    where i.order_id=o.id
      and i.provider_key='wallet'
      and i.status='paid'
      and i.currency='SYP'
      and i.amount=o.total_price_syp
      and w.order_id=o.id
      and w.user_id=o.user_id
      and w.transaction_type='order_payment'
      and w.currency='SYP'
      and w.amount=o.total_price_syp
      and i.metadata->>'wallet_transaction_id'=w.id::text
      and i.paid_at>=o.created_at
      and i.paid_at<=coalesce(o.completed_at,f.updated_at)
  ) paid on paid.intent_count=1
  where o.user_id=p_user_id
    and o.status='completed'
    and o.total_price_syp > 0
    and paid.paid_at >= p_as_of - interval '365 days'
    and paid.paid_at <= p_as_of
    and f.supplier_status='completed'
    and f.dispatch_state='succeeded'
    and f.refund_status='not_required'
    and f.refund_transaction_id is null
    and not exists (
      select 1 from public.wallet_transactions r
      where r.order_id=o.id and lower(r.transaction_type) like '%refund%'
    )
    and (
      select count(*)
      from public.wallet_transactions w
      where w.order_id=o.id
        and w.user_id=o.user_id
        and w.transaction_type='order_payment'
        and w.currency='SYP'
        and w.amount=o.total_price_syp
    )=1
;
$$;

revoke all on function private.baran_club_verified_purchases(uuid,timestamptz)
  from public, anon, authenticated, service_role;

-- Customer's own membership: safe to show their purchase progress and thresholds.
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
  v_as_of timestamptz := transaction_timestamp();
  v_window_start timestamptz;
  v_total numeric(20,6) := 0;
  v_tier_code text := 'bronze';
  v_tier_label text := 'BRONZE';
  v_current_threshold numeric(20,6) := 0;
  v_next_tier text;
  v_next_threshold numeric(20,6);
  v_policy_version constant text := 'baran-club-purchases-v1-2026-12-25';
begin
  if v_user_id is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select * into v_control from public.baran_club_controls where id=1;
  if not found or v_control.club_enabled is not true or v_control.activated_at is null then
    return jsonb_build_object('active',false);
  end if;

  v_window_start := v_as_of - interval '365 days';

  select coalesce(sum(p.purchase_amount_syp),0)::numeric(20,6)
    into v_total
  from private.baran_club_verified_purchases(v_user_id,v_as_of) p;

  select p.tier_code,p.tier_label,p.threshold_purchase_syp
    into v_tier_code,v_tier_label,v_current_threshold
  from private.baran_club_purchase_tier_policy p
  where p.policy_version=v_policy_version
    and p.threshold_purchase_syp<=v_total
  order by p.sort_order desc
  limit 1;

  select p.tier_code,p.threshold_purchase_syp
    into v_next_tier,v_next_threshold
  from private.baran_club_purchase_tier_policy p
  where p.policy_version=v_policy_version
    and p.threshold_purchase_syp>v_total
  order by p.sort_order
  limit 1;

  return jsonb_build_object(
    'active',true,
    'tier_code',coalesce(v_tier_code,'bronze'),
    'tier_label',coalesce(v_tier_label,'BRONZE'),
    'purchase_total_syp',v_total,
    'window_start',v_window_start,
    'as_of',v_as_of,
    'next_tier_code',v_next_tier,
    'next_threshold_syp',v_next_threshold,
    'remaining_to_next_tier_syp',case when v_next_threshold is null then 0 else greatest(v_next_threshold-v_total,0) end,
    'progress_percent',case
      when v_next_threshold is null then 100
      when v_next_threshold<=v_current_threshold then 0
      else least(100,greatest(0,round(((v_total-v_current_threshold)/(v_next_threshold-v_current_threshold))*100,1)))
    end
  );
end;
$$;

revoke all on function public.baran_club_my_membership()
  from public, anon, service_role;
grant execute on function public.baran_club_my_membership()
  to authenticated;

-- Read-only admin detail for one member; no writes to orders, payments,
-- wallets, finance entries, or any membership/reward ledger.
create or replace function public.admin_baran_club_member_progress(
  p_admin_id uuid,
  p_target_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_control public.baran_club_controls%rowtype;
  v_policy_version constant text := 'baran-club-purchases-v1-2026-12-25';
  v_as_of timestamptz := transaction_timestamp();
  v_window_start timestamptz;
  v_total numeric(20,6) := 0;
  v_count integer := 0;
  v_tier_code text := 'bronze';
  v_tier_label text := 'BRONZE';
  v_current_threshold numeric(20,6) := 0;
  v_next_tier text;
  v_next_threshold numeric(20,6);
  v_orders jsonb := '[]'::jsonb;
  v_excluded jsonb := '[]'::jsonb;
begin
  if p_admin_id is null or p_target_user_id is null
     or not exists(select 1 from public.admin_users a where a.user_id=p_admin_id) then
    raise exception 'administrator_required' using errcode='42501';
  end if;

  select * into v_control from public.baran_club_controls where id=1;
  if not found then
    raise exception 'club_controls_not_initialized' using errcode='55000';
  end if;

  v_window_start := v_as_of - interval '365 days';

  select coalesce(sum(p.purchase_amount_syp),0)::numeric(20,6),count(*)::integer
    into v_total,v_count
  from private.baran_club_verified_purchases(p_target_user_id,v_as_of) p;

  select p.tier_code,p.tier_label,p.threshold_purchase_syp
    into v_tier_code,v_tier_label,v_current_threshold
  from private.baran_club_purchase_tier_policy p
  where p.policy_version=v_policy_version
    and p.threshold_purchase_syp<=v_total
  order by p.sort_order desc
  limit 1;

  select p.tier_code,p.threshold_purchase_syp
    into v_next_tier,v_next_threshold
  from private.baran_club_purchase_tier_policy p
  where p.policy_version=v_policy_version
    and p.threshold_purchase_syp>v_total
  order by p.sort_order
  limit 1;

  select coalesce(jsonb_agg(jsonb_build_object(
    'order_id',p.order_id,
    'product_code',p.product_code,
    'purchase_at',p.purchase_at,
    'completion_timestamp_source',p.completion_timestamp_source,
    'purchase_amount_syp',p.purchase_amount_syp,
    'status','verified_paid_completed'
  ) order by p.purchase_at desc),'[]'::jsonb)
  into v_orders
  from private.baran_club_verified_purchases(p_target_user_id,v_as_of) p;

  select coalesce(jsonb_agg(jsonb_build_object(
    'order_id',o.id,
    'product_code',o.product_code,
    'purchase_at',coalesce(o.completed_at,f.updated_at),
    'reason',case
      when f.order_id is null then 'missing_fulfillment_record'
      when f.supplier_status is distinct from 'completed' then 'supplier_not_completed'
      when f.dispatch_state is distinct from 'succeeded' then 'dispatch_not_succeeded'
      when f.refund_status is distinct from 'not_required' or f.refund_transaction_id is not null then 'refund_or_refund_review'
      when not exists(select 1 from public.wallet_transactions w where w.order_id=o.id
        and w.user_id=o.user_id and w.transaction_type='order_payment'
        and w.currency='SYP' and w.amount=o.total_price_syp) then 'paid_wallet_transaction_missing_or_mismatch'
      else 'payment_or_completion_evidence_mismatch'
    end
  ) order by coalesce(o.completed_at,f.updated_at) desc),'[]'::jsonb)
  into v_excluded
  from public.orders o
  left join public.order_fulfillment f on f.order_id=o.id
  where o.user_id=p_target_user_id
    and o.status='completed'
    and o.created_at>=v_window_start
    and o.created_at<=v_as_of
    and not exists(
      select 1 from private.baran_club_verified_purchases(p_target_user_id,v_as_of) p
      where p.order_id=o.id
    );

  return jsonb_build_object(
    'active',v_control.club_enabled and v_control.activated_at is not null,
    'as_of',v_as_of,
    'window_start',v_window_start,
    'tier_code',coalesce(v_tier_code,'bronze'),
    'tier_label',coalesce(v_tier_label,'BRONZE'),
    'purchase_total_syp',v_total,
    'qualified_order_count',v_count,
    'next_tier_code',v_next_tier,
    'next_threshold_syp',v_next_threshold,
    'remaining_to_next_tier_syp',case when v_next_threshold is null then 0 else greatest(v_next_threshold-v_total,0) end,
    'progress_percent',case
      when v_next_threshold is null then 100
      when v_next_threshold<=v_current_threshold then 0
      else least(100,greatest(0,round(((v_total-v_current_threshold)/(v_next_threshold-v_current_threshold))*100,1)))
    end,
    'qualified_orders',v_orders,
    'excluded_completed_orders',v_excluded,
    'points_enabled',v_control.points_enabled,
    'silver_gift_enabled',false,
    'silver_gift_status','reserved_for_future_manual_approval'
  );
end;
$$;

revoke all on function public.admin_baran_club_member_progress(uuid,uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_baran_club_member_progress(uuid,uuid)
  to service_role;
