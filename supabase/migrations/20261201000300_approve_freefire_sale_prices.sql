-- Restore the original automatic-finance pricing formula for the five Free Fire packages.
-- USD sale = round(HomsCard unit_cost * (1 + product markup / 100), 2).
-- With the latest successful audit and the existing 4% markup, expected USD prices:
-- 110=$0.99, 210=$1.99, 583=$4.97, 1188=$9.93, 2420=$19.86.
-- SYP display = USD sale * market_exchange_rate * (1 + fx_buffer_percent / 100) / 100.
-- Keep exchange rate, FX buffer, and markup settings unchanged.
-- Products remain hidden/inactive until supplier readiness and launch controls are explicitly enabled.
do $$
declare
  v_count integer;
begin
  select count(*)
    into v_count
  from public.products p
  join public.supplier_products sp on sp.product_id = p.id
  join public.suppliers s on s.id = sp.supplier_id and lower(s.name) = 'homscard'
  cross join public.store_settings ss
  where p.product_code in (
    'FREEFIRE_ROBOT_110','FREEFIRE_ROBOT_210','FREEFIRE_ROBOT_583',
    'FREEFIRE_ROBOT_1188','FREEFIRE_ROBOT_2420'
  )
    and ss.id = 'main'
    and sp.is_preferred = true
    and sp.currency = 'USD'
    and sp.unit_cost > 0
    and coalesce(p.markup_percent, ss.product_markup_percent) > 0
    and round(sp.unit_cost * (1 + coalesce(p.markup_percent, ss.product_markup_percent) / 100), 2) > sp.unit_cost;

  if v_count <> 5 then
    raise exception 'Free Fire price restore blocked: expected five verified HomsCard mappings with positive cost and markup; found %', v_count;
  end if;

  if not exists (
    select 1 from public.store_settings
    where id = 'main' and market_exchange_rate > 0
      and fx_buffer_percent >= 0 and product_markup_percent > 0
  ) then
    raise exception 'Free Fire price restore blocked: valid legacy finance settings are missing';
  end if;
end $$;

update public.products p
set price_usd = round(sp.unit_cost * (1 + coalesce(p.markup_percent, ss.product_markup_percent) / 100), 2),
    price_syp = round(
      round(sp.unit_cost * (1 + coalesce(p.markup_percent, ss.product_markup_percent) / 100), 2)
      * (ss.market_exchange_rate * (1 + ss.fx_buffer_percent / 100) / 100),
      2
    ),
    description = 'شحن جواهر Free Fire عبر Player ID — تسعير النظام المالي التلقائي.',
    is_active = false,
    catalog_visible = false,
    updated_at = now()
from public.supplier_products sp
join public.suppliers s on s.id = sp.supplier_id and lower(s.name) = 'homscard'
cross join public.store_settings ss
where sp.product_id = p.id
  and p.product_code in (
    'FREEFIRE_ROBOT_110','FREEFIRE_ROBOT_210','FREEFIRE_ROBOT_583',
    'FREEFIRE_ROBOT_1188','FREEFIRE_ROBOT_2420'
  )
  and sp.is_preferred = true
  and sp.currency = 'USD'
  and sp.unit_cost > 0
  and ss.id = 'main';
