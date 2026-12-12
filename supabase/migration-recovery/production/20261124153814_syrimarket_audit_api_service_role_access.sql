
alter table private.syrimarket_catalog_audit_runs set schema public;
alter table private.syrimarket_catalog_audit_product_ids set schema public;
alter table private.syrimarket_catalog_page_audit set schema public;
alter table public.syrimarket_catalog_audit_runs enable row level security;
alter table public.syrimarket_catalog_audit_product_ids enable row level security;
alter table public.syrimarket_catalog_page_audit enable row level security;
revoke all on public.syrimarket_catalog_audit_runs from public, anon, authenticated;
revoke all on public.syrimarket_catalog_audit_product_ids from public, anon, authenticated;
revoke all on public.syrimarket_catalog_page_audit from public, anon, authenticated;
grant all on public.syrimarket_catalog_audit_runs to service_role;
grant all on public.syrimarket_catalog_audit_product_ids to service_role;
grant all on public.syrimarket_catalog_page_audit to service_role;
grant usage, select on all sequences in schema public to service_role;
