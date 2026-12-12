alter table public.loyalty_transactions
  add column if not exists manual_order_id uuid
  references public.leo_manual_orders(id) on delete set null;

create unique index if not exists loyalty_transactions_one_manual_order_earn
  on public.loyalty_transactions(manual_order_id)
  where manual_order_id is not null and transaction_type = 'earn';

create or replace function public.baro_award_manual_order_loyalty_points()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_sale_usd numeric(18,4);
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

  if v_sale_usd <= new.supplier_cost_usd then
    return new;
  end if;

  v_points := floor(v_sale_usd * 10)::bigint;
  if v_points < 1 then
    return new;
  end if;

  insert into public.loyalty_transactions
    (user_id, points, transaction_type, description, manual_order_id)
  values
    (new.user_id, v_points, 'earn',
     'مكافأة نقاط عن طلب BARO المكتمل #' || left(new.id::text,8),
     new.id)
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

drop trigger if exists baro_manual_award_loyalty_points on public.leo_manual_orders;
create trigger baro_manual_award_loyalty_points
after insert or update of status, payment_status, supplier_cost_usd,
  customer_price_usd, customer_price_syp, payment_exchange_rate_snapshot
on public.leo_manual_orders
for each row execute function public.baro_award_manual_order_loyalty_points();

with candidates as (
  select m.id, m.user_id,
    floor((
      case
        when coalesce(m.customer_price_usd,0) > 0 then m.customer_price_usd
        when coalesce(m.customer_price_syp,0) > 0
          and coalesce(m.payment_exchange_rate_snapshot,0) > 0
          then m.customer_price_syp / m.payment_exchange_rate_snapshot
        else 0
      end
    ) * 10)::bigint as points
  from public.leo_manual_orders m
  where m.id in (
    'd93fd5ec-9731-41bf-93a4-1c08b997ded2'::uuid,
    '787b5841-4fea-4921-900f-d03fe83c58af'::uuid
  )
    and m.status = 'completed'
    and m.payment_status = 'verified'
    and coalesce(m.supplier_cost_usd,0) > 0
    and (
      case
        when coalesce(m.customer_price_usd,0) > 0 then m.customer_price_usd
        when coalesce(m.customer_price_syp,0) > 0
          and coalesce(m.payment_exchange_rate_snapshot,0) > 0
          then m.customer_price_syp / m.payment_exchange_rate_snapshot
        else 0
      end
    ) > m.supplier_cost_usd
),
inserted as (
  insert into public.loyalty_transactions
    (user_id, points, transaction_type, description, manual_order_id)
  select c.user_id, c.points, 'earn',
    'مكافأة نقاط عن طلب BARO المكتمل #' || left(c.id::text,8),
    c.id
  from candidates c
  where c.points > 0
  on conflict (manual_order_id)
    where manual_order_id is not null and transaction_type = 'earn'
  do nothing
  returning user_id, points
),
totals as (
  select user_id, sum(points)::bigint as points
  from inserted
  group by user_id
)
insert into public.customer_loyalty
  (user_id, points_balance, lifetime_earned, updated_at)
select user_id, points, points, now()
from totals
on conflict (user_id) do update set
  points_balance = public.customer_loyalty.points_balance + excluded.points_balance,
  lifetime_earned = public.customer_loyalty.lifetime_earned + excluded.lifetime_earned,
  updated_at = now();