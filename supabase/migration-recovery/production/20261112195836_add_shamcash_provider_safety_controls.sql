create table if not exists private.baran_payment_provider_controls (
  provider_key text primary key,
  provider_label text not null,
  integration_enabled boolean not null default false,
  auto_credit_enabled boolean not null default false,
  environment text not null default 'unconfigured',
  max_single_amount numeric not null default 0,
  daily_amount_limit numeric not null default 0,
  updated_at timestamptz not null default now(),
  updated_by uuid null references auth.users(id),
  last_verified_at timestamptz null,
  last_error_code text null,
  constraint baran_payment_provider_controls_provider_key_check
    check (provider_key in ('sham_cash')),
  constraint baran_payment_provider_controls_environment_check
    check (environment in ('unconfigured','sandbox','live')),
  constraint baran_payment_provider_controls_limits_check
    check (max_single_amount >= 0 and daily_amount_limit >= 0),
  constraint baran_payment_provider_controls_auto_credit_check
    check (not auto_credit_enabled or integration_enabled),
  constraint baran_payment_provider_controls_label_check
    check (length(btrim(provider_label)) between 2 and 120),
  constraint baran_payment_provider_controls_error_check
    check (last_error_code is null or length(last_error_code) <= 100)
);

alter table private.baran_payment_provider_controls enable row level security;

drop policy if exists baran_payment_provider_controls_service_access
  on private.baran_payment_provider_controls;

create policy baran_payment_provider_controls_service_access
  on private.baran_payment_provider_controls
  for all to service_role
  using (true) with check (true);

revoke all on table private.baran_payment_provider_controls from public, anon, authenticated;
grant all on table private.baran_payment_provider_controls to service_role;

insert into private.baran_payment_provider_controls
  (provider_key, provider_label, integration_enabled, auto_credit_enabled, environment, max_single_amount, daily_amount_limit)
values
  ('sham_cash', 'ShamCash API - independent technical provider', false, false, 'unconfigured', 0, 0)
on conflict (provider_key) do nothing;

create index if not exists baran_payment_events_intent_id_idx
  on private.baran_payment_events (intent_id)
  where intent_id is not null;