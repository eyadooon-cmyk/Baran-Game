
create unique index if not exists admin_treasury_baro_wallet_allocation_uidx
on public.admin_treasury_entries(reference)
where reference like 'baro-wallet-allocation:%';

create or replace function public.baran_allocate_baro_wallet_charge_to_treasury()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id uuid;
begin
  if new.transaction_type <> 'baro_manual_wallet_charge'
     or new.baro_manual_order_id is null
     or new.amount >= 0
     or new.currency not in ('USD','SYP') then
    return new;
  end if;

  select au.user_id
    into v_admin_id
  from public.admin_users au
  order by au.created_at asc
  limit 1;

  if v_admin_id is null then
    raise exception 'تعذر تحديد حساب الإدارة لتسجيل تخصيص محفظة BARO.';
  end if;

  insert into public.admin_treasury_entries
    (entry_type,title,amount,currency,reference,notes,created_by)
  values
    ('transfer_out',
     'تخصيص رصيد محفظة إلى BARO اليدوي',
     round(abs(new.amount),2),
     new.currency,
     'baro-wallet-allocation:' || new.id::text,
     'تحويل تخصيص داخلي من مالية BARAN العامة إلى دفتر BARO مقابل طلب BARO مدفوع من محفظة الزبون. ليس مصروفاً خارجياً ولا مبيعاً جديداً في BARAN. طلب BARO: ' || new.baro_manual_order_id::text,
     v_admin_id)
  on conflict (reference)
    where reference like 'baro-wallet-allocation:%'
  do nothing;

  return new;
end;
$$;

drop trigger if exists baran_treasury_allocate_baro_wallet_charge
on public.wallet_transactions;

create trigger baran_treasury_allocate_baro_wallet_charge
after insert on public.wallet_transactions
for each row
execute function public.baran_allocate_baro_wallet_charge_to_treasury();
