create table if not exists public.syrimarket_catalog_cache (
  id text primary key default 'main' check (id = 'main'),
  categories jsonb not null default '[]'::jsonb,
  products jsonb not null default '[]'::jsonb,
  raw_categories jsonb not null default '{}'::jsonb,
  raw_products jsonb not null default '{}'::jsonb,
  category_count integer not null default 0 check (category_count >= 0),
  product_count integer not null default 0 check (product_count >= 0),
  sync_status text not null default 'not_synced' check (sync_status in ('not_synced','success','error')),
  last_error text,
  fetched_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.syrimarket_catalog_cache enable row level security;
revoke all on table public.syrimarket_catalog_cache from anon, authenticated;
grant all on table public.syrimarket_catalog_cache to service_role;
comment on table public.syrimarket_catalog_cache is 'Server-only read-only cache of Syria Market supplier catalog; never used to create orders.';