
create or replace function public.baran_award_order_loyalty_points()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_category text;
  v_f public.order_fulfillment%rowtype;
  v_sale_usd numeric(18,4);
  v_cost_usd numeric(18,4);
  v_profit_usd numeric(18,4);
  v_points bigint;
  v_tx_id uuid;
begin
  if new.status <> 'completed' or old.status = 'completed' then
    return new;
  end if;

  select p.category into v_category
  from public.products p
  where p.product_code = new.product_code;

  if v_category is null or v_category not in ('game','ai','vpn','app') then
    return new;
  end if;

  select * into v_f
  from public.order_fulfillment f
  where f.order_id = new.id
  for update;

  if not found
     or v_f.supplier_status <> 'completed'
     or v_f.dispatch_state <> 'succeeded'
     or v_f.supplier_total_cost is null
     or v_f.supplier_cost_currency not in ('USD','SYP') then
    return new;
  end if;

  if v_f.supplier_cost_currency = 'USD' then
    v_cost_usd := round(v_f.supplier_total_cost,4);
  else
    if coalesce(v_f.supplier_cost_exchange_rate,0) <= 0 then
      return new;
    end if;
    v_cost_usd := round(v_f.supplier_total_cost / v_f.supplier_cost_exchange_rate,4);
  end if;

  v_sale_usd := round(coalesce(new.total_price_usd,0),4);
  v_profit_usd := round(v_sale_usd - v_cost_usd,4);

  if v_sale_usd <= 0 or v_profit_usd <= 0 then
    return new;
  end if;

  -- Base: 10 points per eligible USD.
  -- Safety cap: reward value cannot exceed 10% of realized gross profit.
  v_points := least(floor(v_sale_usd * 10), floor(v_profit_usd * 100))::bigint;
  if v_points < 1 then
    return new;
  end if;

  insert into public.loyalty_transactions
    (user_id,points,transaction_type,description,order_id)
  values
    (new.user_id,v_points,'earn',
     'مكافأة نقاط عن الطلب المكتمل #' || left(new.id::text,8),new.id)
  on conflict (order_id)
    where order_id is not null and transaction_type='earn'
  do nothing
  returning id into v_tx_id;

  if v_tx_id is not null then
    insert into public.customer_loyalty(user_id,points_balance,lifetime_earned,updated_at)
    values(new.user_id,v_points,v_points,now())
    on conflict(user_id) do update set
      points_balance=public.customer_loyalty.points_balance+excluded.points_balance,
      lifetime_earned=public.customer_loyalty.lifetime_earned+excluded.lifetime_earned,
      updated_at=now();
  end if;

  return new;
end;
$function$;

create or replace function public.baro_award_manual_order_loyalty_points()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_sale_usd numeric(18,4);
  v_profit_usd numeric(18,4);
  v_points bigint;
  v_tx_id uuid;
begin
  if new.status is distinct from 'completed'
     or new.payment_status is distinct from 'verified'
     or coalesce(new.supplier_cost_usd,0) <= 0 then
    return new;
  end if;

  if coalesce(new.customer_price_usd,0) > 0 then
    v_sale_usd := round(new.customer_price_usd,4);
  elsif coalesce(new.customer_price_syp,0) > 0
        and coalesce(new.payment_exchange_rate_snapshot,0) > 0 then
    v_sale_usd := round(new.customer_price_syp / new.payment_exchange_rate_snapshot,4);
  else
    return new;
  end if;

  v_profit_usd := round(v_sale_usd - new.supplier_cost_usd,4);
  if v_sale_usd <= 0 or v_profit_usd <= 0 then
    return new;
  end if;

  -- Base: 10 points per eligible USD.
  -- Safety cap: reward value cannot exceed 10% of realized gross profit.
  v_points := least(floor(v_sale_usd * 10), floor(v_profit_usd * 100))::bigint;
  if v_points < 1 then
    return new;
  end if;

  insert into public.loyalty_transactions
    (user_id, points, transaction_type, description, manual_order_id)
  values (new.user_id, v_points, 'earn',
     'مكافأة نقاط عن طلب BARO المكتمل #' || left(new.id::text,8), new.id)
  on conflict (manual_order_id)
    where manual_order_id is not null and transaction_type = 'earn'
  do nothing
  returning id into v_tx_id;

  if v_tx_id is not null then
    insert into public.customer_loyalty
      (user_id, points_balance, lifetime_earned, updated_at)
    values (new.user_id, v_points, v_points, now())
    on conflict (user_id) do update set
      points_balance = public.customer_loyalty.points_balance + excluded.points_balance,
      lifetime_earned = public.customer_loyalty.lifetime_earned + excluded.lifetime_earned,
      updated_at = now();
  end if;

  return new;
end;
$function$;

revoke execute on function public.baran_award_order_loyalty_points() from public, anon, authenticated;
revoke execute on function public.baro_award_manual_order_loyalty_points() from public, anon, authenticated;
