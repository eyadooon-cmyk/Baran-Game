create table if not exists public.account_recovery_audit (
  id uuid primary key default gen_random_uuid(),
  target_user_id uuid not null references auth.users(id) on delete restrict,
  admin_id uuid not null references auth.users(id) on delete restrict,
  action text not null check (action in ('password_reset_sent')),
  target_email text not null,
  verified_facts text[] not null check (cardinality(verified_facts) >= 2),
  verification_notes text not null check (char_length(btrim(verification_notes)) >= 30),
  created_at timestamptz not null default now()
);

create index if not exists account_recovery_audit_target_created_idx
  on public.account_recovery_audit (target_user_id, created_at desc);

alter table public.account_recovery_audit enable row level security;
revoke all on public.account_recovery_audit from public, anon, authenticated;
grant select, insert on public.account_recovery_audit to service_role;