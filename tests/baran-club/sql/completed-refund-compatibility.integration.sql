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
values ('a1900000-0000-4000-8000-000000000091');

-- Supply the order-price snapshot trigger with a valid disposable product.
insert into public.products(product_code,category,name,price_usd,price_syp,is_active,catalog_visible,
 catalog_group,markup_percent)
values('REFUND-COMPAT-FIXTURE','game','Refund compatibility fixture',10,1598,true,true,'homscard_variable',0)
on conflict(product_code) do update set category='game',name='Refund compatibility fixture',
 price_usd=10,price_syp=1598,is_active=true,catalog_visible=true,
 catalog_group='homscard_variable',markup_percent=0;

insert into public.orders(id,user_id,product_code,status,total_price_usd)
values ('a2900000-0000-4000-8000-000000000091',
        'a1900000-0000-4000-8000-000000000091',
        'REFUND-COMPAT-FIXTURE','completed',10);

insert into public.wallet_transactions
  (id,user_id,order_id,amount,currency,transaction_type)
values
  ('a3900000-0000-4000-8000-000000000091',
   'a1900000-0000-4000-8000-000000000091',
   'a2900000-0000-4000-8000-000000000091',2,'USD','order_refund');

do $assert$
begin
  begin
    insert into public.wallet_transactions
      (id,user_id,order_id,amount,currency,transaction_type)
    values
      ('a3900000-0000-4000-8000-000000000092',
       'a1900000-0000-4000-8000-000000000091',
       'a2900000-0000-4000-8000-000000000091',3,'USD','order_refund');
    raise exception 'FAIL: second partial refund row unexpectedly succeeded';
  exception
    when unique_violation then
      null; -- Expected: existing production-shaped index allows only one refund row/order.
  end;

  if (select count(*) from public.wallet_transactions
       where order_id='a2900000-0000-4000-8000-000000000091'
         and transaction_type='order_refund') <> 1 then
    raise exception 'FAIL: refund row count changed unexpectedly';
  end if;
end;
$assert$;

rollback;
select 'BARAN completed-refund compatibility limit: PASS (one refund row/order)' as result;
