#!/usr/bin/env bash
set -euo pipefail

ORDER_ID="10000000-0000-0000-0000-000000000012"

# Session A deliberately holds the order row lock before invoking the earn RPC.
# Session B starts while A owns that lock and must wait, then observe A's ledger row.
psql -v ON_ERROR_STOP=1 -c "
begin;
select id from public.orders where id = '${ORDER_ID}' for update;
select pg_sleep(1);
set role service_role;
select baran_club_private.award_completed_order('${ORDER_ID}');
commit;
" > /tmp/baran-club-earn-a.log &
PID_A=$!

sleep 0.15
psql -v ON_ERROR_STOP=1 -c "
set role service_role;
select baran_club_private.award_completed_order('${ORDER_ID}');
" > /tmp/baran-club-earn-b.log &
PID_B=$!

wait "$PID_A"
wait "$PID_B"

RESULT="$(psql -Atq -v ON_ERROR_STOP=1 -c "
select
  (select count(*) = 1
     from baran_club_private.ledger
    where source_order_id = '${ORDER_ID}' and event_type = 'earn')
  and
  (select available_points = 8 and lifetime_earned_points = 8
     from baran_club_private.accounts
    where user_id = '00000000-0000-0000-0000-000000000001');
")"

if [[ "$RESULT" != "t" ]]; then
  echo "Concurrent earning idempotency failed: $RESULT"
  cat /tmp/baran-club-earn-a.log
  cat /tmp/baran-club-earn-b.log
  exit 1
fi

echo "BARAN CLUB concurrent earning idempotency: PASS"
cat /tmp/baran-club-earn-a.log
cat /tmp/baran-club-earn-b.log
