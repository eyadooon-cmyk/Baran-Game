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
    'order_failed'::text
  ]));

grant delete on table public.baran_notifications to service_role;