
create table if not exists private.syrimarket_catalog_audit_runs (
  run_id uuid primary key default gen_random_uuid(),
  status text not null default 'running' check (status in ('running','completed','count_mismatch','error')),
  next_page integer not null default 1,
  total_pages integer,
  supplier_total integer,
  raw_total integer not null default 0,
  unique_total integer not null default 0,
  duplicate_total integer not null default 0,
  missing_id_total integer not null default 0,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  last_error text
);
create unique index if not exists syrimarket_one_active_audit_run
on private.syrimarket_catalog_audit_runs ((status))
where status = 'running';

create table if not exists private.syrimarket_catalog_audit_product_ids (
  run_id uuid not null references private.syrimarket_catalog_audit_runs(run_id) on delete cascade,
  product_id text not null,
  first_page integer not null,
  occurrences integer not null default 1,
  primary key (run_id, product_id)
);
alter table private.syrimarket_catalog_page_audit
  add column if not exists per_page integer;
revoke all on private.syrimarket_catalog_audit_runs from public, anon, authenticated;
revoke all on private.syrimarket_catalog_audit_product_ids from public, anon, authenticated;
revoke all on private.syrimarket_catalog_page_audit from public, anon, authenticated;
