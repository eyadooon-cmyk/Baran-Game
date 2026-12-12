create table if not exists public.syrimarket_catalog_sync_state (
  id text primary key check (id = 'main'),
  run_id uuid not null,
  next_page integer not null default 1 check (next_page >= 1),
  total_pages integer not null default 1 check (total_pages >= 1),
  supplier_total integer,
  raw_total integer not null default 0,
  raw_categories jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create table if not exists public.syrimarket_catalog_sync_stage (
  run_id uuid not null,
  product_id text not null,
  product jsonb not null,
  source_page integer not null,
  primary key (run_id, product_id)
);
alter table public.syrimarket_catalog_sync_state enable row level security;
alter table public.syrimarket_catalog_sync_stage enable row level security;
revoke all on public.syrimarket_catalog_sync_state from anon, authenticated, public;
revoke all on public.syrimarket_catalog_sync_stage from anon, authenticated, public;
grant all on public.syrimarket_catalog_sync_state to service_role;
grant all on public.syrimarket_catalog_sync_stage to service_role;
create index if not exists syrimarket_catalog_sync_stage_run_idx on public.syrimarket_catalog_sync_stage(run_id);