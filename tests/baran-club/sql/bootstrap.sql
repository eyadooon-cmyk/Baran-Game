\set ON_ERROR_STOP on
create schema auth;
create function auth.uid() returns uuid
language sql stable
as $auth_uid$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$auth_uid$;
create table auth.users (id uuid primary key);
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create table public.orders (
  id uuid primary key,
  user_id uuid not null references auth.users(id),
  product_code text not null,
  status text not null,
  total_price_usd numeric(20,6) not null
);

create table public.products (
  product_code text primary key,
  category text not null
);

create table public.wallet_transactions (
  id uuid primary key,
  user_id uuid not null references auth.users(id),
  order_id uuid not null references public.orders(id),
  amount numeric(20,6) not null check (amount > 0),
  currency text not null check (currency in ('USD','SYP')),
  transaction_type text not null check (transaction_type in ('order_payment','order_refund'))
);

create table public.wallets (
  user_id uuid primary key references auth.users(id),
  balance_usd numeric(20,6) not null default 0 check (balance_usd >= 0),
  balance_syp numeric(20,6) not null default 0 check (balance_syp >= 0)
);

create table public.order_fulfillment (
  order_id uuid primary key references public.orders(id),
  supplier_status text not null,
  dispatch_state text not null,
  refund_status text not null,
  refund_transaction_id uuid,
  supplier_total_cost numeric(20,6) not null,
  supplier_cost_currency text not null,
  supplier_cost_exchange_rate numeric(20,6)
);
