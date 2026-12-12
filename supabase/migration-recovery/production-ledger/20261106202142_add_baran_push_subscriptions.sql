create table if not exists public.baran_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  expiration_time bigint,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint baran_push_subscriptions_endpoint_key unique(endpoint)
);
create index if not exists baran_push_subscriptions_user_id_idx
  on public.baran_push_subscriptions(user_id);
alter table public.baran_push_subscriptions enable row level security;
drop policy if exists baran_push_subscriptions_select_own on public.baran_push_subscriptions;
create policy baran_push_subscriptions_select_own
  on public.baran_push_subscriptions for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists baran_push_subscriptions_delete_own on public.baran_push_subscriptions;
create policy baran_push_subscriptions_delete_own
  on public.baran_push_subscriptions for delete to authenticated
  using ((select auth.uid()) = user_id);
revoke all on public.baran_push_subscriptions from anon, authenticated;
grant select, delete on public.baran_push_subscriptions to authenticated;
