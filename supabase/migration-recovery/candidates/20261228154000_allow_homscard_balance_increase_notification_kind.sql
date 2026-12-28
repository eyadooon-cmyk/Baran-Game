-- HomsCard balance notification compatibility repair.
-- Keep public.baran_supplier_record_balance(...) and its grants/body unchanged.
-- The existing RPC already emits supplier_balance_increased for admin-only
-- balance-increase notices; this CHECK must permit that established kind.
-- Candidate only: do not apply to production until migration provenance review.

begin;

alter table public.baran_notifications
  drop constraint if exists baran_notifications_kind_check;

alter table public.baran_notifications
  add constraint baran_notifications_kind_check
  check (kind = any (array[
    'deposit_new'::text,
    'deposit_status'::text,
    'support_new'::text,
    'support_update'::text,
    'order_status'::text,
    'order_new'::text,
    'admin_monitor'::text,
    'wallet_transfer'::text,
    'wallet_deposit'::text,
    'store_announcement'::text,
    'customer_registered'::text,
    'order_failed'::text,
    'supplier_balance_increased'::text
  ]));

commit;
