-- Exact customer directory totals without sending every wallet row to the browser.
begin;

create index if not exists profiles_created_at_id_directory_idx
  on public.profiles (created_at desc, id asc);

create index if not exists orders_user_id_created_at_directory_idx
  on public.orders (user_id, created_at desc);

create index if not exists customer_loyalty_updated_at_directory_idx
  on public.customer_loyalty (updated_at desc);

create or replace function public.admin_customer_directory_totals(p_admin_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if p_admin_id is null or not exists (
    select 1 from public.admin_users a where a.user_id = p_admin_id
  ) then
    raise exception 'Administrator access required';
  end if;

  select jsonb_build_object(
    'users', (
      select count(*)
      from public.profiles p
      where not exists (
        select 1 from public.admin_users a where a.user_id = p.id
      )
    ),
    'balance_usd', (
      select coalesce(sum(w.balance_usd), 0)
      from public.wallets w
      join public.profiles p on p.id = w.user_id
      where not exists (
        select 1 from public.admin_users a where a.user_id = p.id
      )
    ),
    'balance_syp', (
      select coalesce(sum(w.balance_syp), 0)
      from public.wallets w
      join public.profiles p on p.id = w.user_id
      where not exists (
        select 1 from public.admin_users a where a.user_id = p.id
      )
    )
  ) into result;

  return result;
end;
$$;

revoke all on function public.admin_customer_directory_totals(uuid) from public, anon, authenticated;
grant execute on function public.admin_customer_directory_totals(uuid) to service_role;

commit;
