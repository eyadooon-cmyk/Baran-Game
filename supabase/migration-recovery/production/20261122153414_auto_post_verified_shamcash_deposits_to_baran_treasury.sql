
create unique index if not exists admin_treasury_shamcash_deposit_reference_uidx
on public.admin_treasury_entries (reference)
where reference like 'shamcash-deposit:%';

create or replace function public.baran_post_verified_customer_deposit_to_treasury()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id uuid;
begin
  if new.status <> 'approved'
     or old.status is not distinct from new.status
     or new.request_source <> 'customer'
     or new.payment_method <> 'sham_cash'
     or new.amount is null or new.amount <= 0
     or new.currency not in ('USD','SYP') then
    return new;
  end if;

  select coalesce(new.reviewer_id, (
    select au.user_id from public.admin_users au
    order by au.created_at asc
    limit 1
  )) into v_admin_id;

  if v_admin_id is null then
    raise exception 'تعذر تحديد حساب الإدارة لتسجيل حوالة الخزنة.';
  end if;

  insert into public.admin_treasury_entries (
    entry_type, title, amount, currency, reference, notes, created_by
  ) values (
    'cash_in',
    'قبض شام كاش مؤكد — إيداع محفظة زبون',
    round(new.amount, 2),
    new.currency,
    'shamcash-deposit:' || new.id::text,
    'تسجيل تلقائي لحركة نقدية واردة بعد اعتماد طلب الإيداع. هذا قبض نقدي مقابل التزام رصيد للزبون، وليس مبيعاً أو ربحاً.',
    v_admin_id
  )
  on conflict (reference)
  where reference like 'shamcash-deposit:%'
  do nothing;

  return new;
end;
$$;

drop trigger if exists baran_treasury_post_verified_customer_deposit
on public.deposit_requests;

create trigger baran_treasury_post_verified_customer_deposit
after update of status on public.deposit_requests
for each row
when (old.status is distinct from new.status)
execute function public.baran_post_verified_customer_deposit_to_treasury();

comment on function public.baran_post_verified_customer_deposit_to_treasury()
is 'Posts only newly approved, verified customer ShamCash deposits to the general BARAN treasury as cash-in; never revenue. Idempotent by deposit request ID. Historical requests are not backfilled.';
