
-- BARAN GAME financial reset: preserve accounts, catalogue, supplier configuration and current pricing rules.
-- Delete historical operational/payment records in FK-safe order.
begin;

delete from public.baro_manual_backup_snapshots;
delete from public.baro_manual_wallet_holds;
delete from public.baro_manual_supplier_events;
delete from public.baro_manual_finance_entries;
delete from public.baro_manual_external_sales;
delete from public.leo_manual_order_events;

delete from public.admin_wallet_advances;
delete from public.wallet_exchange_transactions;
delete from public.wallet_transfers;
delete from public.coupon_redemptions;
delete from public.loyalty_coupons;
delete from public.loyalty_transactions;
delete from public.customer_referrals;

delete from private.baran_payment_events;
delete from private.baran_payment_intents;
delete from private.baran_supplier_order_attempts;
delete from private.baran_supplier_events;
delete from private.baran_supplier_balance_snapshots;

delete from public.admin_finance_entries;
delete from public.admin_treasury_entries;
delete from public.order_fulfillment;
delete from public.order_status_events;
delete from public.wallet_transactions;
delete from public.deposit_requests;
delete from public.orders;
delete from public.leo_manual_orders;

delete from public.baran_notifications
where entity_type in ('deposit','order','leo_manual_order')
   or kind in ('deposit_new','deposit_status','order_new','order_status');

update public.wallets
set balance_usd = 0,
    balance_syp = 0;

update public.customer_loyalty
set points_balance = 0,
    lifetime_earned = 0,
    updated_at = now();

commit;
