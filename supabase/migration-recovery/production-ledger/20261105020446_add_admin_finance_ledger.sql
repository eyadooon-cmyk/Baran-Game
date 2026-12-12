
create table if not exists public.admin_finance_entries (
  id uuid primary key default gen_random_uuid(),
  entry_type text not null check (entry_type in ('capital','sale','expense')),
  title text not null check (length(btrim(title)) between 2 and 160),
  product_name text,
  quantity integer not null default 1 check (quantity > 0),
  unit_sale_price numeric(14,2),
  unit_cost_price numeric(14,2),
  amount numeric(14,2) not null check (amount > 0),
  cost_amount numeric(14,2) not null default 0 check (cost_amount >= 0),
  currency text not null check (currency in ('USD','SYP')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  constraint admin_finance_sale_fields check (
    (entry_type = 'sale'
      and product_name is not null
      and length(btrim(product_name)) between 1 and 160
      and unit_sale_price is not null and unit_sale_price > 0
      and unit_cost_price is not null and unit_cost_price >= 0
      and amount = round(quantity * unit_sale_price, 2)
      and cost_amount = round(quantity * unit_cost_price, 2))
    or
    (entry_type in ('capital','expense')
      and product_name is null
      and quantity = 1
      and unit_sale_price is null
      and unit_cost_price is null
      and cost_amount = 0)
  )
);

alter table public.admin_finance_entries enable row level security;
revoke all on table public.admin_finance_entries from public, anon, authenticated;
grant select, insert on table public.admin_finance_entries to service_role;

create or replace function public.admin_finance_data(p_admin_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today_start timestamptz :=
    date_trunc('day', now() at time zone 'Asia/Damascus') at time zone 'Asia/Damascus';
  v_month_start timestamptz :=
    date_trunc('month', now() at time zone 'Asia/Damascus') at time zone 'Asia/Damascus';
  v_result jsonb;
begin
  if not exists (select 1 from public.admin_users where user_id = p_admin_id) then
    raise exception 'Administrator access required';
  end if;

  select jsonb_build_object(
    'totals',
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'currency', c.currency,
        'capital', coalesce(a.capital,0),
        'sales', coalesce(a.sales,0),
        'cost', coalesce(a.cost,0),
        'expenses', coalesce(a.expenses,0),
        'profit', coalesce(a.sales,0) - coalesce(a.cost,0) - coalesce(a.expenses,0),
        'today_sales', coalesce(a.today_sales,0),
        'today_profit', coalesce(a.today_sales,0) - coalesce(a.today_cost,0) - coalesce(a.today_expenses,0),
        'month_sales', coalesce(a.month_sales,0),
        'month_profit', coalesce(a.month_sales,0) - coalesce(a.month_cost,0) - coalesce(a.month_expenses,0)
      ) order by c.currency)
      from (values ('USD'::text),('SYP'::text)) as c(currency)
      left join lateral (
        select
          sum(amount) filter (where entry_type='capital') as capital,
          sum(amount) filter (where entry_type='sale') as sales,
          sum(cost_amount) filter (where entry_type='sale') as cost,
          sum(amount) filter (where entry_type='expense') as expenses,
          sum(amount) filter (where entry_type='sale' and created_at >= v_today_start) as today_sales,
          sum(cost_amount) filter (where entry_type='sale' and created_at >= v_today_start) as today_cost,
          sum(amount) filter (where entry_type='expense' and created_at >= v_today_start) as today_expenses,
          sum(amount) filter (where entry_type='sale' and created_at >= v_month_start) as month_sales,
          sum(cost_amount) filter (where entry_type='sale' and created_at >= v_month_start) as month_cost,
          sum(amount) filter (where entry_type='expense' and created_at >= v_month_start) as month_expenses
        from public.admin_finance_entries e
        where e.currency = c.currency
      ) a on true
    ), '[]'::jsonb),
    'entries',
    coalesce((
      select jsonb_agg(to_jsonb(x) order by x.created_at desc)
      from (
        select id, entry_type, title, product_name, quantity,
               unit_sale_price, unit_cost_price, amount, cost_amount,
               currency, created_at
        from public.admin_finance_entries
        order by created_at desc
        limit 150
      ) x
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

create or replace function public.admin_finance_add(
  p_admin_id uuid,
  p_entry_type text,
  p_title text,
  p_product_name text,
  p_amount numeric,
  p_quantity integer,
  p_unit_sale_price numeric,
  p_unit_cost_price numeric,
  p_currency text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_amount numeric(14,2);
  v_cost numeric(14,2);
  v_row public.admin_finance_entries%rowtype;
begin
  if not exists (select 1 from public.admin_users where user_id = p_admin_id) then
    raise exception 'Administrator access required';
  end if;

  if p_entry_type not in ('capital','sale','expense') then
    raise exception 'Invalid finance entry type';
  end if;
  if p_currency not in ('USD','SYP') then
    raise exception 'Invalid currency';
  end if;
  if p_title is null or length(btrim(p_title)) not between 2 and 160 then
    raise exception 'Title must be between 2 and 160 characters';
  end if;

  if p_entry_type = 'sale' then
    if p_product_name is null or length(btrim(p_product_name)) not between 1 and 160
       or p_quantity is null or p_quantity < 1
       or p_unit_sale_price is null or p_unit_sale_price <= 0
       or p_unit_cost_price is null or p_unit_cost_price < 0 then
      raise exception 'Invalid sale details';
    end if;
    v_amount := round(p_quantity * p_unit_sale_price, 2);
    v_cost := round(p_quantity * p_unit_cost_price, 2);
    insert into public.admin_finance_entries(
      entry_type,title,product_name,quantity,unit_sale_price,unit_cost_price,
      amount,cost_amount,currency,created_by
    ) values (
      p_entry_type,btrim(p_title),btrim(p_product_name),p_quantity,
      p_unit_sale_price,p_unit_cost_price,v_amount,v_cost,p_currency,p_admin_id
    ) returning * into v_row;
  else
    if p_amount is null or p_amount <= 0 then
      raise exception 'Amount must be greater than zero';
    end if;
    v_amount := round(p_amount,2);
    insert into public.admin_finance_entries(
      entry_type,title,amount,cost_amount,currency,created_by
    ) values (
      p_entry_type,btrim(p_title),v_amount,0,p_currency,p_admin_id
    ) returning * into v_row;
  end if;

  return jsonb_build_object(
    'id',v_row.id,'entry_type',v_row.entry_type,'title',v_row.title,
    'amount',v_row.amount,'cost_amount',v_row.cost_amount,'currency',v_row.currency
  );
end;
$$;

revoke all on function public.admin_finance_data(uuid) from public, anon, authenticated;
revoke all on function public.admin_finance_add(uuid,text,text,text,numeric,integer,numeric,numeric,text) from public, anon, authenticated;
grant execute on function public.admin_finance_data(uuid) to service_role;
grant execute on function public.admin_finance_add(uuid,text,text,text,numeric,integer,numeric,numeric,text) to service_role;
