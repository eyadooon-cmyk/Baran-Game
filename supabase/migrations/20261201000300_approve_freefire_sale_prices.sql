-- Restore the original automatic-finance sale prices visible in the approved storefront.
-- SYP is calculated by the existing store FX formula: USD * market rate * (1 + FX buffer) / 100.
-- Do not modify the exchange rate, FX buffer, or product markup settings.
-- Keep products hidden/inactive until supplier readiness and launch controls are explicitly enabled.
do $$
declare
  v_count integer;
begin
  select count(*)
    into v_count
  from (values
    ('FREEFIRE_ROBOT_110', 0.99::numeric),
    ('FREEFIRE_ROBOT_210', 1.99::numeric),
    ('FREEFIRE_ROBOT_583', 4.97::numeric),
    ('FREEFIRE_ROBOT_1188', 9.93::numeric),
    ('FREEFIRE_ROBOT_2420', 19.86::numeric)
  ) approved(product_code, sale_usd)
  join public.products p on p.product_code = approved.product_code
  join public.supplier_products sp on sp.product_id = p.id
  join public.suppliers s on s.id = sp.supplier_id and lower(s.name) = 'homscard'
  where sp.unit_cost > 0
    and sp.unit_cost < approved.sale_usd;

  if v_count <> 5 then
    raise exception 'Free Fire price restore blocked: expected five verified HomsCard mappings with positive cost below restored sale price; found %', v_count;
  end if;

  if not exists (
    select 1 from public.store_settings
    where id = 'main' and market_exchange_rate > 0
      and fx_buffer_percent >= 0
  ) then
    raise exception 'Free Fire price restore blocked: valid store FX settings are missing';
  end if;
end $$;

update public.products p
set price_usd = approved.sale_usd,
    price_syp = round(
      approved.sale_usd * (
        ss.market_exchange_rate * (1 + ss.fx_buffer_percent / 100) / 100
      ), 2
    ),
    description = 'شحن جواهر Free Fire عبر Player ID — تسعير النظام المالي التلقائي.',
    is_active = false,
    catalog_visible = false,
    updated_at = now()
from (values
  ('FREEFIRE_ROBOT_110', 0.99::numeric),
  ('FREEFIRE_ROBOT_210', 1.99::numeric),
  ('FREEFIRE_ROBOT_583', 4.97::numeric),
  ('FREEFIRE_ROBOT_1188', 9.93::numeric),
  ('FREEFIRE_ROBOT_2420', 19.86::numeric)
) as approved(product_code, sale_usd)
cross join public.store_settings ss
where p.product_code = approved.product_code
  and ss.id = 'main';
