#!/usr/bin/env bash
set -euo pipefail

# Both transactions lock distinct orders, then contend for the same coupon row.
psql -v ON_ERROR_STOP=1 > /tmp/baran-club-coupon-a.log 2>&1 <<'SQL' &
begin;
select id from public.orders
 where id='20000000-0000-0000-0000-000000000006' for update;
select pg_sleep(1);
set role service_role;
select baran_club_private.reserve_coupon(
 '30000000-0000-0000-0000-000000000006',
 '00000000-0000-0000-0000-000000000001',
 '20000000-0000-0000-0000-000000000006',
 '40000000-0000-0000-0000-000000000006',
 now()+interval '5 minutes','concurrent-reserve:a');
commit;
SQL
PID_A=$!

sleep 0.15
psql -v ON_ERROR_STOP=1 > /tmp/baran-club-coupon-b.log 2>&1 <<'SQL' &
begin;
select id from public.orders
 where id='20000000-0000-0000-0000-000000000007' for update;
set role service_role;
select baran_club_private.reserve_coupon(
 '30000000-0000-0000-0000-000000000006',
 '00000000-0000-0000-0000-000000000001',
 '20000000-0000-0000-0000-000000000007',
 '40000000-0000-0000-0000-000000000007',
 now()+interval '5 minutes','concurrent-reserve:b');
commit;
SQL
PID_B=$!

set +e
wait "$PID_A"
STATUS_A=$?
wait "$PID_B"
STATUS_B=$?
set -e

if { [[ "$STATUS_A" -eq 0 ]] && [[ "$STATUS_B" -eq 0 ]]; } ||
   { [[ "$STATUS_A" -ne 0 ]] && [[ "$STATUS_B" -ne 0 ]]; }; then
  echo "Expected exactly one concurrent reservation to succeed; A=$STATUS_A B=$STATUS_B"
  cat /tmp/baran-club-coupon-a.log
  cat /tmp/baran-club-coupon-b.log
  exit 1
fi

RESULT="$(psql -Atq -v ON_ERROR_STOP=1 -c "
select
  (select count(*)=1 from baran_club_private.coupons
    where id='30000000-0000-0000-0000-000000000006'
      and status='reserved'
      and reserved_order_id in (
        '20000000-0000-0000-0000-000000000006',
        '20000000-0000-0000-0000-000000000007'
      ))
  and
  (select count(*)=1 from baran_club_private.coupon_events
    where coupon_id='30000000-0000-0000-0000-000000000006'
      and event_type='reserved'
      and event_key in ('concurrent-reserve:a','concurrent-reserve:b'));
")"

if [[ "$RESULT" != "t" ]]; then
  echo "Concurrent coupon reservation invariant failed: $RESULT"
  cat /tmp/baran-club-coupon-a.log
  cat /tmp/baran-club-coupon-b.log
  exit 1
fi

echo "BARAN CLUB concurrent coupon reservation: PASS (one winner, one blocked order)"
