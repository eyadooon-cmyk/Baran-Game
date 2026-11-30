-- Approved Free Fire customer sale prices.
-- Prices are approved in USD; the storefront's SYP display uses the current
-- market FX rate and configured FX buffer. Products remain hidden and inactive.
do $$
declare
  v_count integer;
begin
  select count(*)
    into v_count
  from (values
    ('FREEFIRE_ROBOT_110', 1.00::numeric),
    ('FREEFIRE_ROBOT_210', 1.99::numeric),
    ('FREEFIRE_ROBOT_583', 4.98::numeric),
    ('FREEFIRE_ROBOT_1188', 9.86::numeric),
    ('FREEFIRE_ROBOT_2420', 19.71::numeric)
  ) approved(product_code, sale_usd)
  join public.products p on p.product_code = approved.product_code
  join public.supplier_products sp on sp.product_id = p.id
  join public.suppliers s on s.id = sp.supplier_id and lower(s.name) = 'homscard'
  where sp.unit_cost > 0
    and sp.unit_cost < approved.sale_usd;

  if v_count <> 5 then
    raise exception 'Free Fire price approval blocked: expected five verified HomsCard mappings with positive cost below approved sale price; found %', v_count;
  end if;

  if not exists (
    select 1 from public.store_settings
    where id = 'main' and market_exchange_rate > 0
      and fx_buffer_percent >= 0
  ) then
    raise exception 'Free Fire price approval blocked: valid store FX settings are missing';
  end if;
end $$;

update public.products p
set price_usd = approved.sale_usd,
    price_syp = round(
      approved.sale_usd * (
        ss.market_exchange_rate * (1 + ss.fx_buffer_percent / 100) / 100
      ), 2
    ),
    description = 'شحن جواهر Free Fire عبر Player ID — سعر بيع معتمد.',
    is_active = false,
    catalog_visible = false,
    updated_at = now()
from (values
  ('FREEFIRE_ROBOT_110', 1.00::numeric),
  ('FREEFIRE_ROBOT_210', 1.99::numeric),
  ('FREEFIRE_ROBOT_583', 4.98::numeric),
  ('FREEFIRE_ROBOT_1188', 9.86::numeric),
  ('FREEFIRE_ROBOT_2420', 19.71::numeric)
) as approved(product_code, sale_usd)
cross join public.store_settings ss
where p.product_code = approved.product_code
  and ss.id = 'main';
