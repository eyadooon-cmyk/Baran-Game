create table if not exists private.syrimarket_catalog_classification_draft (
  supplier_product_id text primary key,
  supplier_product_name text not null,
  service_family text,
  source_category_name text,
  source_category_path jsonb not null default '[]'::jsonb,
  new_category_path text[] not null default '{}',
  classification_status text not null default 'needs_review' check (classification_status in ('proposed','needs_review','source_preserved')),
  reason text not null,
  source_product jsonb not null,
  catalog_snapshot_updated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table private.syrimarket_catalog_classification_draft enable row level security;
revoke all on table private.syrimarket_catalog_classification_draft from public, anon, authenticated, service_role;
comment on table private.syrimarket_catalog_classification_draft is 'Isolated non-production SyriaMarket catalog classification proposals. Does not control live catalog or orders.';