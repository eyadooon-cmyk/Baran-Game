create table if not exists public.baran_homscard_catalog_change_events (
  id bigint generated always as identity primary key,
  sync_run_id uuid not null references public.baran_homscard_catalog_sync_runs(id) on delete cascade,
  product_id text not null,
  product_name text not null,
  event_type text not null check (event_type in ('product_added','product_removed','product_returned','supplier_price_changed','availability_changed','product_details_changed')),
  old_value jsonb,
  new_value jsonb,
  detected_at timestamptz not null default now()
);
create index if not exists baran_homscard_catalog_change_events_detected_idx
  on public.baran_homscard_catalog_change_events (detected_at desc);
create index if not exists baran_homscard_catalog_change_events_product_idx
  on public.baran_homscard_catalog_change_events (product_id, detected_at desc);
alter table public.baran_homscard_catalog_change_events enable row level security;
revoke all on table public.baran_homscard_catalog_change_events from public, anon, authenticated;
grant select, insert on table public.baran_homscard_catalog_change_events to service_role;
grant usage, select on sequence public.baran_homscard_catalog_change_events_id_seq to service_role;