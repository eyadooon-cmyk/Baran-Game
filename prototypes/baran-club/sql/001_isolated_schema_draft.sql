-- BARAN CLUB v2 isolated test schema — NOT FOR PRODUCTION.
-- Apply only to a disposable, verified test database after reviewing the release gates.
-- This file intentionally creates no award/redemption functions and grants no client access.

begin;

create schema if not exists baran_club_private;

create table if not exists baran_club_private.policy_versions (
  policy_version text primary key,
  is_simulation_only boolean not null default true,
  eligible_categories text[] not null,
  profit_reward_rate numeric(9,6) not null check (profit_reward_rate >= 0 and profit_reward_rate <= 1),
  points_per_usd numeric(12,4) not null check (points_per_usd > 0),
  effective_from timestamptz not null,
  created_at timestamptz not null default now(),
  created_by uuid null references auth.users(id),
  check (cardinality(eligible_categories) > 0)
);

create table if not exists baran_club_private.accounts (
  user_id uuid primary key references auth.users(id) on delete restrict,
  available_points numeric(20,6) not null default 0 check (available_points >= 0),
  lifetime_earned_points numeric(20,6) not null default 0 check (lifetime_earned_points >= 0),
  rolling_365d_eligible_spend_usd numeric(20,6) not null default 0 check (rolling_365d_eligible_spend_usd >= 0),
  tier_code text not null default 'bronze' check (tier_code in ('bronze','silver','gold','platinum')),
  tier_calculated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists baran_club_private.ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  source_order_id uuid references public.orders(id) on delete restrict,
  event_key text not null unique,
  event_type text not null check (event_type in ('earn','redeem','reversal','adjustment')),
  points_delta numeric(20,6) not null check (points_delta <> 0),
  sale_usd numeric(20,6),
  supplier_cost_usd numeric(20,6),
  profit_usd numeric(20,6),
  policy_version text references baran_club_private.policy_versions(policy_version),
  reverses_ledger_id uuid references baran_club_private.ledger(id),
  reason_code text not null check (length(btrim(reason_code)) > 0),
  metadata jsonb not null default '{}'::jsonb,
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
    or (event_type = 'adjustment')
  )
);

create unique index if not exists baran_club_one_earning_per_order
  on baran_club_private.ledger(source_order_id)
  where event_type = 'earn';

create index if not exists baran_club_ledger_user_created
  on baran_club_private.ledger(user_id, created_at desc);

create table if not exists baran_club_private.coupons (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  code_hash bytea not null unique check (octet_length(code_hash) > 0),
  points_spent integer not null check (points_spent > 0),
  discount_amount_usd numeric(12,2) not null check (discount_amount_usd > 0),
  status text not null check (status in ('active','reserved','redeemed','cancelled')),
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
  event_key text not null unique,
  event_type text not null check (event_type in ('issued','reserved','released','redeemed','cancelled')),
  actor_id uuid references auth.users(id),
  reason_code text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create or replace function baran_club_private.reject_ledger_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, baran_club_private
as $$
begin
  raise exception 'BARAN CLUB immutable history or policy cannot be changed';
end;
$$;

create trigger baran_club_policy_immutable
  before update or delete on baran_club_private.policy_versions
  for each row execute function baran_club_private.reject_ledger_mutation();

create trigger baran_club_ledger_append_only
  before update or delete on baran_club_private.ledger
  for each row execute function baran_club_private.reject_ledger_mutation();

create trigger baran_club_coupon_events_append_only
  before update or delete on baran_club_private.coupon_events
  for each row execute function baran_club_private.reject_ledger_mutation();

alter table baran_club_private.policy_versions enable row level security;
alter table baran_club_private.accounts enable row level security;
alter table baran_club_private.ledger enable row level security;
alter table baran_club_private.coupons enable row level security;
alter table baran_club_private.coupon_events enable row level security;

revoke all on schema baran_club_private from public, anon, authenticated;
revoke all on all tables in schema baran_club_private from public, anon, authenticated;
revoke all on all sequences in schema baran_club_private from public, anon, authenticated;
revoke all on function baran_club_private.reject_ledger_mutation() from public, anon, authenticated;

commit;
