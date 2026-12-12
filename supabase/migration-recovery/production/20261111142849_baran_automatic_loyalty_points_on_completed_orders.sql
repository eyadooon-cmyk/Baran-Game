
create unique index if not exists loyalty_transactions_one_order_earn
on public.loyalty_transactions(order_id)
where order_id is not null and transaction_type = 'earn';

create or replace function public.baran_award_order_loyalty_points()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_category text;
  v_f public.order_fulfillment%rowtype;
  v_sale_usd numeric(18,4);
  v_cost_usd numeric(18,4);
  v_points bigint;
  v_tx_id uuid;
begin
  if new.status <> 'completed' or old.status = 'completed' then
    return new;
  end if;

  select p.category
    into v_category
  from public.products p
  where p.product_code = new.product_code;

  -- Gift cards and unknown categories stay excluded until their margins are verified.
  if v_category not in ('game','ai','vpn','app') then
    return new;
  end if;

  select *
    into v_f
  from public.order_fulfillment f
  where f.order_id = new.id
  for update;

  if not found
     or v_f.supplier_status <> 'completed'
     or v_f.dispatch_state <> 'succeeded'
     or v_f.supplier_total_cost is null
     or v_f.supplier_cost_currency not in ('USD','SYP')
     or coalesce(v_f.supplier_cost_exchange_rate,0) <= 0 then
    return new;
  end if;

  v_sale_usd := round(coalesce(new.total_price_usd,0),4);

  if v_f.supplier_cost_currency = 'USD' then
    v_cost_usd := round(v_f.supplier_total_cost,4);
  else
    v_cost_usd := round(v_f.supplier_total_cost / v_f.supplier_cost_exchange_rate,4);
  end if;

  -- No rewards for free, unpriced, or non-profitable orders.
  if v_sale_usd <= 0 or v_sale_usd <= v_cost_usd then
    return new;
  end if;

  -- 10 points per USD actually charged; fractional points are rounded down.
  v_points := floor(v_sale_usd * 10)::bigint;
  if v_points < 1 then
    return new;
  end if;

  insert into public.loyalty_transactions
    (user_id, points, transaction_type, description, order_id)
  values
    (new.user_id, v_points, 'earn',
     'مكافأة نقاط عن الطلب المكتمل #' || left(new.id::text,8),
     new.id)
  on conflict (order_id)
    where order_id is not null and transaction_type = 'earn'
  do nothing
  returning id into v_tx_id;

  if v_tx_id is not null then
    insert into public.customer_loyalty
      (user_id, points_balance, lifetime_earned, updated_at)
    values
      (new.user_id, v_points, v_points, now())
    on conflict (user_id)
    do update set
      points_balance = public.customer_loyalty.points_balance + excluded.points_balance,
      lifetime_earned = public.customer_loyalty.lifetime_earned + excluded.lifetime_earned,
      updated_at = now();
  end if;

  return new;
end;
$function$;

drop trigger if exists baran_award_order_loyalty_points on public.orders;

create trigger baran_award_order_loyalty_points
after update of status on public.orders
for each row
when (new.status = 'completed' and old.status is distinct from new.status)
execute function public.baran_award_order_loyalty_points();

comment on function public.baran_award_order_loyalty_points() is
'Automatically awards 10 loyalty points per USD on completed, supplier-fulfilled, profitable eligible orders. One earn transaction per order; gift cards excluded.';
