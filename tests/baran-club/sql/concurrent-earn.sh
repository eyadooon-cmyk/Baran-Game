#!/usr/bin/env bash
set -euo pipefail

ORDER_ID="10000000-0000-0000-0000-000000000012"
SQL="set role service_role; select baran_club_private.award_completed_order('${ORDER_ID}');"

psql -v ON_ERROR_STOP=1 -c "$SQL" > /tmp/baran-club-earn-a.log &
PID_A=$!
psql -v ON_ERROR_STOP=1 -c "$SQL" > /tmp/baran-club-earn-b.log &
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
