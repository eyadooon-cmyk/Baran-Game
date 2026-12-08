-- Repair notification kinds used by existing database triggers and restore
-- the narrowly required cleanup privilege for the authenticated Edge Function.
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

-- baran-direct-chat uses the service-role client and deletes only legacy
-- direct_chat notification rows for the exact private conversation.
grant delete on table public.baran_notifications to service_role;
