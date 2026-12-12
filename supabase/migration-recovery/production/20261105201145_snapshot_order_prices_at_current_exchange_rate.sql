
create or replace function public.set_order_price_snapshot()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  current_rate numeric;
  current_price numeric;
begin
  select p.price_usd
    into current_price
    from public.products p
   where p.product_code = new.product_code
     and p.is_active = true;

  if current_price is null or current_price <= 0 then
    raise exception 'Product is unavailable or has no valid USD price';
  end if;

  select s.exchange_rate
    into current_rate
    from public.store_settings s
   where s.id = 'main';

  if current_rate is null or current_rate <= 0 then
    raise exception 'Store exchange rate is unavailable';
  end if;

  new.exchange_rate := current_rate;
  new.unit_price_usd := current_price;
  new.unit_price_syp := round(current_price * current_rate);
  new.total_price_usd := round(current_price * new.quantity, 4);
  new.total_price_syp := round(current_price * current_rate * new.quantity, 2);
  return new;
end;
$$;

create trigger orders_set_price_snapshot
before insert on public.orders
for each row
execute function public.set_order_price_snapshot();

revoke execute on function public.set_order_price_snapshot() from public, anon, authenticated;
