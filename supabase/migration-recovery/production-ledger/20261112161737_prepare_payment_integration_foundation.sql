
create table if not exists private.baran_payment_intents (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders(id) on delete restrict,
  deposit_request_id uuid references public.deposit_requests(id) on delete restrict,
  provider_key text not null check (provider_key in ('sham_cash','wallet','manual')),
  amount numeric(20,4) not null check (amount > 0),
  currency text not null check (currency in ('USD','SYP')),
  status text not null default 'pending'
    check (status in ('pending','authorized','paid','failed','cancelled','refunded','review_required')),
  idempotency_key text not null unique check (length(btrim(idempotency_key)) between 8 and 160),
  provider_transaction_id text,
  provider_reference text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  paid_at timestamptz,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  constraint baran_payment_intents_exactly_one_target
    check (((order_id is not null)::int + (deposit_request_id is not null)::int) = 1)
);
create unique index if not exists baran_payment_intents_provider_tx_unique
  on private.baran_payment_intents(provider_key, provider_transaction_id)
  where provider_transaction_id is not null;
create index if not exists baran_payment_intents_order_idx
  on private.baran_payment_intents(order_id, created_at desc)
  where order_id is not null;
create index if not exists baran_payment_intents_deposit_idx
  on private.baran_payment_intents(deposit_request_id, created_at desc)
  where deposit_request_id is not null;

create table if not exists private.baran_payment_events (
  id uuid primary key default gen_random_uuid(),
  provider_key text not null check (provider_key in ('sham_cash','wallet','manual')),
  provider_event_id text not null check (length(btrim(provider_event_id)) between 1 and 200),
  event_type text not null check (length(btrim(event_type)) between 1 and 100),
  intent_id uuid references private.baran_payment_intents(id) on delete restrict,
  processing_status text not null default 'received'
    check (processing_status in ('received','processed','ignored','failed','review_required')),
  payload_sha256 text check (payload_sha256 is null or payload_sha256 ~ '^[a-f0-9]{64}$'),
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  error_code text,
  safe_details jsonb not null default '{}'::jsonb check (jsonb_typeof(safe_details) = 'object'),
  unique(provider_key, provider_event_id)
);

alter table private.baran_payment_intents enable row level security;
alter table private.baran_payment_events enable row level security;
revoke all on private.baran_payment_intents from public, anon, authenticated;
revoke all on private.baran_payment_events from public, anon, authenticated;
grant all on private.baran_payment_intents to service_role;
grant all on private.baran_payment_events to service_role;
