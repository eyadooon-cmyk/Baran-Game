-- Aggregate a single visible customer page inside PostgreSQL.
-- This avoids transferring every historical order row and making one Auth API call per customer.
begin;

create index if not exists orders_customer_directory_user_created_idx
  on public.orders (user_id, created_at desc);

create index if not exists baran_push_subscriptions_user_id_idx
  on public.baran_push_subscriptions (user_id);

create or replace function public.admin_customer_directory_page_enrichment(
  p_admin_id uuid,
  p_customer_ids uuid[]
)
returns table (
  user_id uuid,
  email text,
  display_name text,
  avatar_url text,
  last_sign_in_at timestamptz,
  last_seen_at timestamptz,
  push_subscription_count bigint,
  order_count bigint,
  lifetime_spend_usd numeric,
  lifetime_spend_syp numeric,
  last_order_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_admin_id is null or not exists (
    select 1 from public.admin_users a where a.user_id = p_admin_id
  ) then
    raise exception using errcode = '42501', message = 'Administrator access required';
  end if;

  if coalesce(cardinality(p_customer_ids), 0) > 50 then
    raise exception using errcode = '22023', message = 'Customer page is too large';
  end if;

  return query
  select
    p.id,
    au.email,
    coalesce(
      nullif(p.full_name, ''),
      nullif(au.raw_user_meta_data ->> 'full_name', ''),
      nullif(au.raw_user_meta_data ->> 'name', ''),
      nullif(google_identity.identity_data ->> 'full_name', ''),
      nullif(google_identity.identity_data ->> 'name', ''),
      nullif(google_identity.identity_data ->> 'given_name', '')
    ) as display_name,
    coalesce(
      nullif(au.raw_user_meta_data ->> 'avatar_url', ''),
      nullif(au.raw_user_meta_data ->> 'picture', ''),
      nullif(au.raw_user_meta_data ->> 'avatar', ''),
      nullif(google_identity.identity_data ->> 'avatar_url', ''),
      nullif(google_identity.identity_data ->> 'picture', '')
    ) as avatar_url,
    au.last_sign_in_at,
    presence_stats.last_seen_at,
    coalesce(push_stats.push_subscription_count, 0)::bigint,
    coalesce(order_stats.order_count, 0)::bigint,
    coalesce(order_stats.lifetime_spend_usd, 0)::numeric,
    coalesce(order_stats.lifetime_spend_syp, 0)::numeric,
    order_stats.last_order_at
  from public.profiles p
  left join auth.users au on au.id = p.id
  left join lateral (
    select i.identity_data
    from auth.identities i
    where i.user_id = p.id and i.provider = 'google'
    limit 1
  ) google_identity on true
  left join lateral (
    select max(cp.last_seen_at) as last_seen_at
    from public.customer_presence cp
    where cp.user_id = p.id
  ) presence_stats on true
  left join lateral (
    select count(*)::bigint as push_subscription_count
    from public.baran_push_subscriptions bps
    where bps.user_id = p.id
  ) push_stats on true
  left join lateral (
    select
      count(*)::bigint as order_count,
      coalesce(sum(o.total_price_usd), 0)::numeric as lifetime_spend_usd,
      coalesce(sum(o.total_price_syp), 0)::numeric as lifetime_spend_syp,
      max(o.created_at) as last_order_at
    from public.orders o
    where o.user_id = p.id
  ) order_stats on true
  where p.id = any(coalesce(p_customer_ids, array[]::uuid[]))
    and not exists (
      select 1 from public.admin_users a where a.user_id = p.id
    );
end;
$$;

revoke all on function public.admin_customer_directory_page_enrichment(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.admin_customer_directory_page_enrichment(uuid, uuid[]) to service_role;



create index if not exists customer_loyalty_positive_updated_at_idx
  on public.customer_loyalty (updated_at desc)
  where points_balance > 0;

create or replace function public.admin_customer_email_lookup(
  p_admin_id uuid,
  p_customer_ids uuid[]
)
returns table (
  user_id uuid,
  email text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_admin_id is null or not exists (
    select 1 from public.admin_users a where a.user_id = p_admin_id
  ) then
    raise exception using errcode = '42501', message = 'Administrator access required';
  end if;

  if coalesce(cardinality(p_customer_ids), 0) > 100 then
    raise exception using errcode = '22023', message = 'Customer lookup page is too large';
  end if;

  return query
  select au.id, au.email
  from auth.users au
  where au.id = any(coalesce(p_customer_ids, array[]::uuid[]));
end;
$$;

revoke all on function public.admin_customer_email_lookup(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.admin_customer_email_lookup(uuid, uuid[]) to service_role;

create or replace function public.admin_customer_loyalty_summary(p_admin_id uuid)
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
    raise exception using errcode = '42501', message = 'Administrator access required';
  end if;

  select jsonb_build_object(
    'members_with_points', count(*) filter (where coalesce(l.points_balance, 0) > 0),
    'total_points', coalesce(sum(l.points_balance), 0),
    'lifetime_points', coalesce(sum(l.lifetime_earned), 0)
  ) into result
  from public.customer_loyalty l
  join public.profiles p on p.id = l.user_id
  where not exists (
    select 1 from public.admin_users a where a.user_id = p.id
  );

  return result;
end;
$$;

revoke all on function public.admin_customer_loyalty_summary(uuid) from public, anon, authenticated;
grant execute on function public.admin_customer_loyalty_summary(uuid) to service_role;

commit;
