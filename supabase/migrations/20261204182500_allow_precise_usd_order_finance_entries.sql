-- Keep precise USD accounting for telecom and other HomsCard orders.
-- SYP ledger rows remain rounded to two decimals; USD rows retain eight decimals.

alter table public.admin_finance_entries
  drop constraint if exists admin_finance_sale_fields;

alter table public.admin_finance_entries
  add constraint admin_finance_sale_fields check (
    (
      entry_type = 'sale'
      and product_name is not null
      and length(btrim(product_name)) between 1 and 160
      and unit_sale_price is not null
      and unit_sale_price > 0
      and unit_cost_price is not null
      and unit_cost_price >= 0
      and (
        (
          currency = 'USD'
          and amount = round(quantity::numeric * unit_sale_price, 8)
          and cost_amount = round(quantity::numeric * unit_cost_price, 8)
        )
        or
        (
          currency = 'SYP'
          and amount = round(quantity::numeric * unit_sale_price, 2)
          and cost_amount = round(quantity::numeric * unit_cost_price, 2)
        )
      )
    )
    or
    (
      entry_type = any (array['capital','expense','deposit'])
      and product_name is null
      and quantity = 1
      and unit_sale_price is null
      and unit_cost_price is null
      and cost_amount = 0
    )
  );
