
alter table public.baran_notifications
  drop constraint if exists baran_notifications_kind_check;
alter table public.baran_notifications
  add constraint baran_notifications_kind_check
  check (kind in ('deposit_new','deposit_status','support_new','support_update','order_status','order_new','admin_monitor','wallet_transfer','wallet_deposit'));
