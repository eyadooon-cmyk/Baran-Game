
create table if not exists public.loyalty_coupons (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  code text not null unique,
  discount_amount_usd numeric(12,2) not null default 1.00 check (discount_amount_usd = 1.00),
  points_spent bigint not null default 1000 check (points_spent = 1000),
  status text not null default 'active' check (status in ('active','redeemed','cancelled')),
  created_at timestamptz not null default now(),
  redeemed_at timestamptz,
  redeemed_order_id uuid,
  constraint loyalty_coupon_redeem_consistency check (
    (status = 'redeemed' and redeemed_at is not null and redeemed_order_id is not null)
    or (status <> 'redeemed' and redeemed_at is null and redeemed_order_id is null)
  )
);
create index if not exists loyalty_coupons_user_status_idx
  on public.loyalty_coupons(user_id,status,created_at desc);
alter table public.loyalty_coupons enable row level security;
revoke all on public.loyalty_coupons from anon, authenticated;
drop policy if exists loyalty_coupons_no_client_access on public.loyalty_coupons;
create policy loyalty_coupons_no_client_access on public.loyalty_coupons
  for all to anon, authenticated using (false) with check (false);

create or replace function public.redeem_loyalty_coupon()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_balance bigint;
  v_code text;
  v_coupon_id uuid;
begin
  if v_user_id is null then
    raise exception 'يجب تسجيل الدخول أولاً';
  end if;

  insert into public.customer_loyalty(user_id)
  values (v_user_id)
  on conflict (user_id) do nothing;

  select points_balance into v_balance
  from public.customer_loyalty
  where user_id = v_user_id
  for update;

  if coalesce(v_balance,0) < 1000 then
    raise exception 'تحتاج إلى 1000 نقطة على الأقل للاستبدال';
  end if;

  update public.customer_loyalty
  set points_balance = points_balance - 1000,
      updated_at = now()
  where user_id = v_user_id
  returning points_balance into v_balance;

  v_code := 'BARAN-' || upper(encode(extensions.gen_random_bytes(6),'hex'));

  insert into public.loyalty_coupons(user_id,code,discount_amount_usd,points_spent)
  values(v_user_id,v_code,1.00,1000)
  returning id into v_coupon_id;

  insert into public.loyalty_transactions(user_id,points,transaction_type,description)
  values(v_user_id,1000,'redeem','استبدال 1000 نقطة بقسيمة خصم بقيمة 1 دولار');

  return jsonb_build_object(
    'coupon_id',v_coupon_id,
    'code',v_code,
    'discount_amount_usd',1.00,
    'points_spent',1000,
    'remaining_points',v_balance,
    'status','active'
  );
end;
$function$;

create or replace function public.get_my_loyalty_coupons()
returns table (
  coupon_id uuid,
  code text,
  discount_amount_usd numeric,
  status text,
  created_at timestamptz,
  redeemed_at timestamptz
)
language sql
security definer
set search_path = ''
as $function$
  select c.id,c.code,c.discount_amount_usd,c.status,c.created_at,c.redeemed_at
  from public.loyalty_coupons c
  where c.user_id = auth.uid()
  order by c.created_at desc;
$function$;

revoke all on function public.redeem_loyalty_coupon() from public, anon;
grant execute on function public.redeem_loyalty_coupon() to authenticated;
revoke all on function public.get_my_loyalty_coupons() from public, anon;
grant execute on function public.get_my_loyalty_coupons() to authenticated;
