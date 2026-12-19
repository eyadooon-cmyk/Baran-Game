\set ON_ERROR_STOP on
-- Disposable compatibility test: the current wallet ledger allows one refund row per order.
-- This documents why multiple partial refunds need a separate append-only refund-event ledger.
begin;

do $setup$
begin
  if to_regclass('public.wallet_transactions_one_order_refund') is null then
    raise exception 'FAIL: expected existing one-refund-per-order index is missing';
  end if;
end;
$setup$;

insert into auth.users(id)
values ('00000000-0000-0000-0000-000000000091');

insert into public.orders(id,user_id,product_code,status,total_price_usd)
values ('21000000-0000-0000-0000-000000000091',
        '00000000-0000-0000-0000-000000000091',
        'REFUND-COMPAT-FIXTURE','completed',10);

insert into public.wallet_transactions
  (id,user_id,order_id,amount,currency,transaction_type)
values
  ('31000000-0000-0000-0000-000000000091',
   '00000000-0000-0000-0000-000000000091',
   '21000000-0000-0000-0000-000000000091',2,'USD','order_refund');

do $assert$
begin
  begin
    insert into public.wallet_transactions
      (id,user_id,order_id,amount,currency,transaction_type)
    values
      ('31000000-0000-0000-0000-000000000092',
       '00000000-0000-0000-0000-000000000091',
       '21000000-0000-0000-0000-000000000091',3,'USD','order_refund');
    raise exception 'FAIL: second partial refund row unexpectedly succeeded';
  exception
    when unique_violation then
      null; -- Expected: existing production-shaped index allows only one refund row/order.
  end;

  if (select count(*) from public.wallet_transactions
       where order_id='21000000-0000-0000-0000-000000000091'
         and transaction_type='order_refund') <> 1 then
    raise exception 'FAIL: refund row count changed unexpectedly';
  end if;
end;
$assert$;

rollback;
select 'BARAN completed-refund compatibility limit: PASS (one refund row/order)' as result;
