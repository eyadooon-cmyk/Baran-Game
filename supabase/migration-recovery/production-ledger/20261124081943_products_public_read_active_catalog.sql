grant select on table public.products to anon;
create policy products_public_read_active_catalog
on public.products
for select
to anon
using (is_active = true);