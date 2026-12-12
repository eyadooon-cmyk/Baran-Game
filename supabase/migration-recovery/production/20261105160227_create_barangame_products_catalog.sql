create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  product_code text not null unique,
  category text not null check (category in ('game','ai','vpn','gift_card','app')),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  description text not null default '' check (char_length(description) <= 500),
  price_usd numeric(12,2) not null default 0 check (price_usd >= 0),
  price_syp numeric(18,2) not null default 0 check (price_syp >= 0),
  is_active boolean not null default true,
  sort_order integer not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint products_has_price check (price_usd > 0 or price_syp > 0),
  constraint products_code_format check (product_code ~ '^[A-Z0-9][A-Z0-9_-]{1,59}$')
);

create index if not exists products_active_category_sort_idx
  on public.products (is_active, category, sort_order, created_at desc);

alter table public.products enable row level security;

drop policy if exists "products_read_active_catalog" on public.products;
create policy "products_read_active_catalog"
  on public.products
  for select
  to authenticated
  using (is_active = true);

revoke all on table public.products from anon, authenticated;
grant select on table public.products to authenticated;
grant all on table public.products to service_role;

comment on table public.products is 'Baran Game product catalogue. Client users can read active products only; all writes are server-admin controlled.';
