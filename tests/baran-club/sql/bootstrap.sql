\set ON_ERROR_STOP on
create schema auth;
create table auth.users (id uuid primary key);
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;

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

create table public.order_fulfillment (
  order_id uuid primary key references public.orders(id),
  supplier_status text not null,
  dispatch_state text not null,
  refund_status text not null,
  supplier_total_cost numeric(20,6) not null,
  supplier_cost_currency text not null,
  supplier_cost_exchange_rate numeric(20,6)
);

-- Test-only server role may adjust fixture order snapshots during lifecycle assertions.
grant update on public.orders to service_role;
