create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.syrimarket_catalog_backups (
  backup_id bigint generated always as identity primary key,
  source_id text not null,
  snapshot jsonb not null,
  created_at timestamptz not null default now()
);
revoke all on private.syrimarket_catalog_backups from public, anon, authenticated;
insert into private.syrimarket_catalog_backups (source_id, snapshot)
select id, to_jsonb(c)
from public.syrimarket_catalog_cache c
where id = 'main'
and not exists (
  select 1 from private.syrimarket_catalog_backups b
  where b.source_id = c.id
    and b.created_at > now() - interval '10 minutes'
);
create table if not exists private.syrimarket_catalog_page_audit (
  audit_id bigint generated always as identity primary key,
  run_id uuid not null,
  page integer not null,
  reported_page integer,
  total_pages integer,
  supplier_total integer,
  raw_count integer not null,
  unique_id_count integer not null,
  duplicate_id_count integer not null,
  missing_id_count integer not null,
  fetched_at timestamptz not null default now(),
  unique (run_id, page)
);
revoke all on private.syrimarket_catalog_page_audit from public, anon, authenticated;