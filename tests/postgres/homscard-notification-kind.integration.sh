#!/usr/bin/env bash
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is required}"
PSQL=(psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1)

"${PSQL[@]}" <<'SQL'
create table public.baran_notifications (
  id bigserial primary key,
  kind text not null,
  constraint baran_notifications_kind_check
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
    ]))
);
SQL

"${PSQL[@]}" -f supabase/migration-recovery/candidates/20261228154000_allow_homscard_balance_increase_notification_kind.sql

"${PSQL[@]}" <<'SQL'
do $test$
declare
  v_kind text;
  v_allowed text[] := array[
    'deposit_new','deposit_status','support_new','support_update',
    'order_status','order_new','admin_monitor','wallet_transfer',
    'wallet_deposit','store_announcement','customer_registered',
    'order_failed','supplier_balance_increased'
  ];
begin
  foreach v_kind in array v_allowed loop
    insert into public.baran_notifications(kind) values(v_kind);
  end loop;

  begin
    insert into public.baran_notifications(kind) values('not_a_real_notification_kind');
    raise exception 'Unexpectedly accepted an invalid notification kind';
  exception when check_violation then
    null;
  end;

  if (select count(*) from public.baran_notifications) <> cardinality(v_allowed) then
    raise exception 'Expected exactly % allowed kinds, got %',
      cardinality(v_allowed), (select count(*) from public.baran_notifications);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid='public.baran_notifications'::regclass
      and conname='baran_notifications_kind_check'
  ) then
    raise exception 'Notification kind constraint was not restored';
  end if;
end;
$test$;
select 'PASS: all existing notification kinds and supplier_balance_increased are accepted; invalid kinds remain rejected.' as result;
SQL
