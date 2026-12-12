
create table public.store_coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  title text not null check (char_length(btrim(title)) between 2 and 120),
  description text not null default '' check (char_length(description) <= 500),
  discount_type text not null check (discount_type in ('percent','fixed')),
  discount_value numeric(12,2) not null check (discount_value > 0),
  currency text check (currency is null or currency in ('USD','SYP')),
  product_codes text[] not null default '{}',
  min_order_amount numeric(12,2) not null default 0 check (min_order_amount >= 0),
  starts_at timestamptz,
  ends_at timestamptz,
  max_redemptions integer check (max_redemptions is null or max_redemptions > 0),
  per_user_limit integer not null default 1 check (per_user_limit > 0),
  redeemed_count integer not null default 0 check (redeemed_count >= 0),
  is_active boolean not null default false,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint store_coupons_code_format check (code = upper(btrim(code)) and code ~ '^[A-Z0-9_-]{3,40}$'),
  constraint store_coupons_discount_valid check (
    (discount_type = 'percent' and discount_value <= 100 and currency is null)
    or (discount_type = 'fixed' and currency in ('USD','SYP'))
  ),
  constraint store_coupons_dates_valid check (ends_at is null or starts_at is null or ends_at > starts_at)
);
create unique index store_coupons_code_unique on public.store_coupons (upper(code));
create index store_coupons_active_dates_idx on public.store_coupons (is_active, starts_at, ends_at);

create table public.coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references public.store_coupons(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  order_id uuid not null references public.orders(id) on delete restrict,
  discount_amount numeric(12,2) not null check (discount_amount > 0),
  currency text not null check (currency in ('USD','SYP')),
  created_at timestamptz not null default now(),
  constraint coupon_redemptions_one_coupon_per_order unique (order_id),
  constraint coupon_redemptions_coupon_order_unique unique (coupon_id, order_id)
);
create index coupon_redemptions_user_coupon_idx on public.coupon_redemptions(user_id,coupon_id);

create table public.store_campaigns (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 2 and 120),
  description text not null default '' check (char_length(description) <= 500),
  badge_text text not null default 'عرض' check (char_length(badge_text) <= 40),
  product_codes text[] not null default '{}',
  starts_at timestamptz,
  ends_at timestamptz,
  status text not null default 'draft' check (status in ('draft','published','paused','ended')),
  coupon_id uuid references public.store_coupons(id) on delete set null,
  priority integer not null default 100,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint store_campaigns_dates_valid check (ends_at is null or starts_at is null or ends_at > starts_at)
);
create index store_campaigns_public_idx on public.store_campaigns(status,starts_at,ends_at,priority);

alter table public.store_coupons enable row level security;
alter table public.coupon_redemptions enable row level security;
alter table public.store_campaigns enable row level security;

create policy store_coupons_admin_all on public.store_coupons
  for all to authenticated
  using (exists (select 1 from public.admin_users a where a.user_id = auth.uid()))
  with check (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));

create policy coupon_redemptions_select_own on public.coupon_redemptions
  for select to authenticated using (user_id = auth.uid());
create policy coupon_redemptions_admin_select on public.coupon_redemptions
  for select to authenticated using (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
create policy coupon_redemptions_deny_insert on public.coupon_redemptions
  for insert to anon, authenticated with check (false);
create policy coupon_redemptions_deny_update on public.coupon_redemptions
  for update to anon, authenticated using (false) with check (false);
create policy coupon_redemptions_deny_delete on public.coupon_redemptions
  for delete to anon, authenticated using (false);

create policy store_campaigns_public_read on public.store_campaigns
  for select to anon, authenticated
  using (
    status = 'published'
    and (starts_at is null or starts_at <= now())
    and (ends_at is null or ends_at > now())
  );
create policy store_campaigns_admin_all on public.store_campaigns
  for all to authenticated
  using (exists (select 1 from public.admin_users a where a.user_id = auth.uid()))
  with check (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));

comment on table public.store_coupons is 'Baran Game coupons. Redemption must be validated and recorded server-side only.';
comment on table public.coupon_redemptions is 'Server-created coupon redemption ledger linked to a single order.';
comment on table public.store_campaigns is 'Published product-linked store campaigns; public can read active published campaigns only.';
