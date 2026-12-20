#!/usr/bin/env bash
set -euo pipefail

ADMIN='11111111-1111-4111-8111-111111111111'
REQ_A='12121212-1212-4212-8212-121212121212'
REQ_B='34343434-3434-4434-8434-343434343434'

# Hold the shared store gate so both real RPC sessions contend while the
# first request has already acquired the supplier row lock.
psql -v ON_ERROR_STOP=1 -c "BEGIN; SELECT 1 FROM cm_full.controls WHERE scope='store' AND scope_key='checkout' FOR UPDATE; SELECT pg_sleep(3); COMMIT;" >/tmp/baran-jwt-catalog-blocker.log 2>&1 &
BLOCKER_PID=$!

BLOCKER_READY=false
for _ in $(seq 1 60); do
  n="$(psql -Atq -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND state='active' AND wait_event='PgSleep' AND query LIKE '%pg_sleep(3)%';")"
  if [[ "$n" -ge 1 ]]; then BLOCKER_READY=true; break; fi
  sleep 0.1
done
if [[ "$BLOCKER_READY" != true ]]; then
  echo "shared store-control lock holder did not start"
  cat /tmp/baran-jwt-catalog-blocker.log
  exit 1
fi

psql -v ON_ERROR_STOP=1 -c "SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','${ADMIN}',false); SELECT cm_full.catalog_prepare_link('${REQ_A}','{\"id\":\"race-a\",\"product_code\":\"RACE-A\",\"name\":\"Concurrent A\",\"sku\":\"SKU-RACE-A\",\"unit_cost\":7.00}'::jsonb);" >/tmp/baran-jwt-catalog-a.log 2>&1 &
PID_A=$!
psql -v ON_ERROR_STOP=1 -c "SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','${ADMIN}',false); SELECT cm_full.catalog_prepare_link('${REQ_B}','{\"id\":\"race-b\",\"product_code\":\"RACE-B\",\"name\":\"Concurrent B\",\"sku\":\"SKU-RACE-B\",\"unit_cost\":8.00}'::jsonb);" >/tmp/baran-jwt-catalog-b.log 2>&1 &
PID_B=$!

# Require both RPC sessions to be blocked inside the real combined mutation
# before releasing the shared store-control row.
BOTH_WAITING=false
for _ in $(seq 1 60); do
  n="$(psql -Atq -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND state='active' AND wait_event_type='Lock' AND query LIKE '%cm_full.catalog_prepare_link%';")"
  if [[ "$n" -ge 2 ]]; then BOTH_WAITING=true; break; fi
  sleep 0.1
done
if [[ "$BOTH_WAITING" != true ]]; then
  echo "both catalog RPC sessions did not reach the shared-control contention window"
  cat /tmp/baran-jwt-catalog-a.log /tmp/baran-jwt-catalog-b.log
  kill "$BLOCKER_PID" 2>/dev/null || true
  wait "$BLOCKER_PID" 2>/dev/null || true
  exit 1
fi

wait "$BLOCKER_PID"
wait "$PID_A"
wait "$PID_B"

RESULT="$(psql -Atq -v ON_ERROR_STOP=1 -c "
SELECT
 (SELECT count(*)=2 FROM cm_full.products WHERE id IN ('race-a','race-b') AND active AND visible AND fulfillment_class='automatic_supplier')
 AND (SELECT count(*)=2 FROM cm_full.mappings WHERE product_id IN ('race-a','race-b') AND supplier_id='homscard' AND preferred AND currency='USD' AND unit_cost>0)
 AND (SELECT count(*)=2 FROM cm_full.controls WHERE scope='product' AND scope_key IN ('SKU-RACE-A','SKU-RACE-B') AND allowed)
 AND (SELECT count(*)=2 FROM cm_full.receipts WHERE actor_id='${ADMIN}'::uuid AND request_id IN ('${REQ_A}'::uuid,'${REQ_B}'::uuid))
 AND (SELECT count(*)=2 FROM cm_full.audit_events WHERE actor_id='${ADMIN}'::uuid AND request_id IN ('${REQ_A}'::uuid,'${REQ_B}'::uuid))
 AND (SELECT count(*)=2 FROM cm_full.control_event_test_requests WHERE actor_id='${ADMIN}'::uuid AND request_id IN ('${REQ_A}'::uuid,'${REQ_B}'::uuid))
 AND (SELECT bool_and(price >= base_price*1.02) FROM cm_full.products WHERE id IN ('race-a','race-b'))
 AND (SELECT allowed FROM cm_full.controls WHERE scope='store' AND scope_key='checkout')
 AND (SELECT allowed FROM cm_full.controls WHERE scope='supplier' AND scope_key='homscard')
 AND (SELECT fulfillment_class FROM cm_full.products WHERE id='protected-ff')='automatic_supplier'
 AND (SELECT fulfillment_class FROM cm_full.products WHERE id='protected-pubg')='automatic_supplier';
")"
if [[ "$RESULT" != "t" ]]; then
  echo "combined JWT catalog mutation concurrency assertions failed: $RESULT"
  cat /tmp/baran-jwt-catalog-a.log /tmp/baran-jwt-catalog-b.log
  exit 1
fi

echo "BARAN unified JWT catalog mutation concurrency: PASS (two sessions contended on shared store control; both product/mapping/control/provenance/audit/receipt transactions committed atomically)"
