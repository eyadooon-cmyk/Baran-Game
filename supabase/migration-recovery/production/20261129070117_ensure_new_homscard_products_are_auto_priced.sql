
create or replace function public.price_new_homscard_product_on_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  current_unit_cost numeric;
  calculated_usd numeric;
begin
  if new.category not in ('game', 'app') then
    return new;
  end if;

  select sp.unit_cost
    into current_unit_cost
  from public.supplier_products sp
  join public.suppliers su on su.id = sp.supplier_id
  where sp.product_id = new.id
    and su.name = 'HomsCard'
    and sp.is_preferred = true
    and sp.currency = 'USD'
    and sp.unit_cost > 0
  order by sp.updated_at desc
  limit 1;

  if current_unit_cost is null then
    return new;
  end if;

  calculated_usd := round(
    current_unit_cost * (1 + coalesce(new.markup_percent, 4) / 100),
    2
  );

  if calculated_usd > 0 then
    update public.products
       set price_usd = greatest(coalesce(price_usd, 0), calculated_usd),
           updated_at = now()
     where id = new.id;
  end if;

  return new;
end;
$$;

drop trigger if exists products_price_homscard_on_insert on public.products;
create trigger products_price_homscard_on_insert
after insert on public.products
for each row
execute function public.price_new_homscard_product_on_insert();
