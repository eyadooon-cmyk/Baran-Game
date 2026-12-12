create table if not exists public.baro_manual_external_sales (
  id uuid primary key default gen_random_uuid(),
  product_name text not null check (char_length(btrim(product_name)) between 2 and 160),
  customer_name text not null default '',
  player_id text not null default '',
  supplier_id uuid not null references public.baro_manual_suppliers(id) on delete restrict,
  supplier_name_snapshot text not null,
  sale_amount numeric(20,6) not null check (sale_amount > 0),
  sale_currency text not null check (sale_currency in ('USD','SYP')),
  sale_exchange_rate numeric(20,6) not null check (sale_exchange_rate > 0),
  sale_usd_equivalent numeric(20,6) not null check (sale_usd_equivalent > 0),
  supplier_cost_amount numeric(20,6) not null check (supplier_cost_amount > 0),
  supplier_cost_currency text not null check (supplier_cost_currency in ('USD','SYP')),
  supplier_cost_exchange_rate numeric(20,6) not null check (supplier_cost_exchange_rate > 0),
  supplier_cost_usd_equivalent numeric(20,6) not null check (supplier_cost_usd_equivalent > 0),
  profit_usd_equivalent numeric(20,6) generated always as (sale_usd_equivalent - supplier_cost_usd_equivalent) stored,
  payment_method text not null check (payment_method in ('sham_cash','cash','other')),
  customer_reference text not null default '',
  supplier_reference text not null default '',
  notes text not null default '',
  idempotency_key text not null unique check (char_length(btrim(idempotency_key)) between 8 and 160),
  created_by uuid not null,
  created_at timestamptz not null default now()
);
alter table public.baro_manual_finance_entries
  add column if not exists external_sale_id uuid references public.baro_manual_external_sales(id) on delete restrict;
create unique index if not exists baro_external_sale_ledger_entry_once
  on public.baro_manual_finance_entries(external_sale_id,entry_type)
  where external_sale_id is not null;
create index if not exists baro_external_sales_created_idx
  on public.baro_manual_external_sales(created_at desc);
create index if not exists baro_external_sales_supplier_idx
  on public.baro_manual_external_sales(supplier_id,created_at desc);
alter table public.baro_manual_external_sales enable row level security;
revoke all on public.baro_manual_external_sales from public,anon,authenticated;
drop policy if exists baro_manual_external_sales_deny_client_access on public.baro_manual_external_sales;
create policy baro_manual_external_sales_deny_client_access
  on public.baro_manual_external_sales for all to anon,authenticated
  using(false) with check(false);