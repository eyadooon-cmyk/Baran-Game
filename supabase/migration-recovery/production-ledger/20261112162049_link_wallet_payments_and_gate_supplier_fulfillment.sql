
create unique index if not exists baran_payment_intents_one_wallet_payment_per_order
  on private.baran_payment_intents(order_id)
  where provider_key='wallet' and order_id is not null;

create or replace function private.baran_record_wallet_order_payment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.transaction_type = 'order_payment' and new.order_id is not null then
    insert into private.baran_payment_intents(
      order_id, provider_key, amount, currency, status, idempotency_key,
      provider_transaction_id, paid_at, metadata
    )
    values (
      new.order_id, 'wallet', abs(new.amount), new.currency, 'paid',
      'wallet-order:' || new.order_id::text,
      new.id::text, coalesce(new.created_at, now()),
      jsonb_build_object('source','wallet_transaction','wallet_transaction_id',new.id)
    )
    on conflict (idempotency_key) do nothing;
  end if;
  return new;
end;
$$;

revoke all on function private.baran_record_wallet_order_payment() from public, anon, authenticated;

drop trigger if exists baran_wallet_order_payment_record on public.wallet_transactions;
create trigger baran_wallet_order_payment_record
after insert on public.wallet_transactions
for each row execute function private.baran_record_wallet_order_payment();

create or replace function private.baran_require_paid_order_before_fulfillment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment_status text;
begin
  if new.dispatch_state in ('queued','sending','awaiting_result','succeeded','failed','refunded') then
    select pi.status into v_payment_status
    from private.baran_payment_intents pi
    where pi.order_id = new.order_id
      and pi.provider_key in ('wallet','sham_cash','manual')
    order by case when pi.status='paid' then 0 when pi.status='refunded' then 1 else 2 end,
             pi.created_at desc
    limit 1;

    if v_payment_status is null or v_payment_status not in ('paid','refunded') then
      raise exception 'لا يمكن إرسال الطلب أو تحديث تنفيذ المورد قبل وجود إثبات دفع موثوق.'
        using errcode='55000';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.baran_require_paid_order_before_fulfillment() from public, anon, authenticated;

drop trigger if exists baran_require_paid_order_before_fulfillment on public.order_fulfillment;
create trigger baran_require_paid_order_before_fulfillment
before insert or update of dispatch_state on public.order_fulfillment
for each row execute function private.baran_require_paid_order_before_fulfillment();
