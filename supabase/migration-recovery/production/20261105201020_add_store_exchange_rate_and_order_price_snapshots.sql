
create table public.store_settings (
  id text primary key check (id = 'main'),
  exchange_rate numeric(18,4) not null check (exchange_rate > 0),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

insert into public.store_settings (id, exchange_rate)
values ('main', 14400);

alter table public.store_settings enable row level security;
grant select on public.store_settings to anon, authenticated;
grant select, insert, update, delete on public.store_settings to service_role;
create policy "store_settings_public_read"
  on public.store_settings for select
  to anon, authenticated
  using (true);

revoke insert, update, delete, truncate, references, trigger
  on public.store_settings from anon, authenticated;

alter table public.orders
  add column exchange_rate numeric(18,4) check (exchange_rate is null or exchange_rate > 0),
  add column unit_price_usd numeric(18,4) check (unit_price_usd is null or unit_price_usd >= 0),
  add column unit_price_syp numeric(18,2) check (unit_price_syp is null or unit_price_syp >= 0),
  add column total_price_usd numeric(18,4) check (total_price_usd is null or total_price_usd >= 0),
  add column total_price_syp numeric(18,2) check (total_price_syp is null or total_price_syp >= 0);

create or replace function public.sync_product_syp_prices()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.products
     set price_syp = round(price_usd * new.exchange_rate),
         updated_at = now();
  return new;
end;
$$;

create trigger store_settings_sync_product_prices
after update of exchange_rate on public.store_settings
for each row
when (old.exchange_rate is distinct from new.exchange_rate)
execute function public.sync_product_syp_prices();

revoke execute on function public.sync_product_syp_prices() from public, anon, authenticated;
