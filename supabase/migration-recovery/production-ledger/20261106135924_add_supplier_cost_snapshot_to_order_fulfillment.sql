
alter table public.order_fulfillment
  add column if not exists supplier_unit_cost numeric(18,4),
  add column if not exists supplier_total_cost numeric(18,4),
  add column if not exists supplier_cost_currency text,
  add column if not exists supplier_cost_exchange_rate numeric(18,6);

alter table public.order_fulfillment
  drop constraint if exists order_fulfillment_supplier_unit_cost_nonnegative,
  add constraint order_fulfillment_supplier_unit_cost_nonnegative
    check (supplier_unit_cost is null or supplier_unit_cost >= 0),
  drop constraint if exists order_fulfillment_supplier_total_cost_nonnegative,
  add constraint order_fulfillment_supplier_total_cost_nonnegative
    check (supplier_total_cost is null or supplier_total_cost >= 0),
  drop constraint if exists order_fulfillment_supplier_cost_currency_valid,
  add constraint order_fulfillment_supplier_cost_currency_valid
    check (supplier_cost_currency is null or supplier_cost_currency in ('USD','SYP')),
  drop constraint if exists order_fulfillment_supplier_cost_exchange_rate_positive,
  add constraint order_fulfillment_supplier_cost_exchange_rate_positive
    check (supplier_cost_exchange_rate is null or supplier_cost_exchange_rate > 0);
