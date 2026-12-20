#!/usr/bin/env bash
set -euo pipefail

ADMIN='11111111-1111-4111-8111-111111111111'
DISABLE_REQ='45454545-4545-4545-8545-454545454545'
CREATE_REQ='56565656-5656-4565-8565-565656565656'

# A blocker holds the supplier row. Queue route-disable first, then product
# creation behind it. When released, disable must commit first and creation
# must re-check readiness after acquiring the same supplier lock and fail.
psql -v ON_ERROR_STOP=1 -c "BEGIN; SELECT 1 FROM cm_full.suppliers WHERE id='homscard' FOR UPDATE; SELECT pg_sleep(3); COMMIT;" >/tmp/baran-route-disable-blocker.log 2>&1 &
BLOCKER_PID=$!

BLOCKER_READY=false
for _ in $(seq 1 60); do
  n="$(psql -Atq -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND state='active' AND wait_event='PgSleep' AND query LIKE '%pg_sleep(3)%';")"
  if [[ "$n" -ge 1 ]]; then BLOCKER_READY=true; break; fi
  sleep 0.1
done
if [[ "$BLOCKER_READY" != true ]]; then
  echo "supplier-row blocker did not start"
  cat /tmp/baran-route-disable-blocker.log
  exit 1
fi

psql -v ON_ERROR_STOP=1 -c "SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','${ADMIN}',false); SELECT cm_full.catalog_prepare_link('${DISABLE_REQ}','{\"operation\":\"disable_supplier_route\",\"supplier_id\":\"homscard\"}'::jsonb);" >/tmp/baran-route-disable.log 2>&1 &
DISABLE_PID=$!

DISABLE_WAITING=false
for _ in $(seq 1 60); do
  n="$(psql -Atq -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND state='active' AND wait_event_type='Lock' AND query LIKE '%cm_full.catalog_prepare_link%' AND query LIKE '%disable_supplier_route%';")"
  if [[ "$n" -ge 1 ]]; then DISABLE_WAITING=true; break; fi
  sleep 0.1
done
if [[ "$DISABLE_WAITING" != true ]]; then
  echo "route-disable RPC did not queue on supplier row"
  cat /tmp/baran-route-disable.log
  kill "$BLOCKER_PID" 2>/dev/null || true
  wait "$BLOCKER_PID" 2>/dev/null || true
  exit 1
fi

psql -v ON_ERROR_STOP=1 -c "SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','${ADMIN}',false); SELECT cm_full.catalog_prepare_link('${CREATE_REQ}','{\"id\":\"route-race-product\",\"product_code\":\"ROUTE-RACE\",\"name\":\"Route Race Product\",\"sku\":\"ROUTE-RACE-SKU\",\"unit_cost\":9.00}'::jsonb);" >/tmp/baran-route-create.log 2>&1 &
CREATE_PID=$!

BOTH_WAITING=false
for _ in $(seq 1 60); do
  n="$(psql -Atq -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND state='active' AND wait_event_type='Lock' AND query LIKE '%cm_full.catalog_prepare_link%';")"
  if [[ "$n" -ge 2 ]]; then BOTH_WAITING=true; break; fi
  sleep 0.1
done
if [[ "$BOTH_WAITING" != true ]]; then
  echo "route-disable and product-create did not both queue on the supplier lock"
  cat /tmp/baran-route-disable.log /tmp/baran-route-create.log
  kill "$BLOCKER_PID" 2>/dev/null || true
  wait "$BLOCKER_PID" 2>/dev/null || true
  exit 1
fi

wait "$BLOCKER_PID"
wait "$DISABLE_PID"
if wait "$CREATE_PID"; then
  echo "product creation unexpectedly succeeded after supplier route disable"
  cat /tmp/baran-route-create.log
  exit 1
fi

RESULT="$(psql -Atq -v ON_ERROR_STOP=1 -c "
SELECT
 (SELECT route_enabled IS FALSE FROM cm_full.suppliers WHERE id='homscard')
 AND (SELECT allowed IS FALSE FROM cm_full.controls WHERE scope='supplier' AND scope_key='homscard')
 AND NOT EXISTS(SELECT 1 FROM cm_full.products WHERE id='route-race-product')
 AND NOT EXISTS(SELECT 1 FROM cm_full.mappings WHERE product_id='route-race-product')
 AND NOT EXISTS(SELECT 1 FROM cm_full.receipts WHERE actor_id='${ADMIN}'::uuid AND request_id='${CREATE_REQ}'::uuid)
 AND (SELECT count(*)=1 FROM cm_full.receipts WHERE actor_id='${ADMIN}'::uuid AND request_id='${DISABLE_REQ}'::uuid)
 AND NOT EXISTS(SELECT 1 FROM cm_full.products p JOIN cm_full.mappings m ON m.product_id=p.id
   WHERE m.supplier_id='homscard' AND p.fulfillment_class='automatic_supplier')
 AND (SELECT count(*)=(SELECT count(*) FROM cm_full.mappings WHERE supplier_id='homscard') FROM cm_full.audit_events WHERE request_id='${DISABLE_REQ}'::uuid)
 AND (SELECT count(*)=1 FROM cm_full.control_events e JOIN cm_full.control_event_test_requests r ON r.event_id=e.id
   WHERE r.request_id='${DISABLE_REQ}'::uuid AND e.scope='supplier' AND e.scope_key='homscard' AND e.new_enabled=false);
")"
if [[ "$RESULT" != "t" ]]; then
  echo "route-disable/create serialization assertions failed: $RESULT"
  cat /tmp/baran-route-disable.log /tmp/baran-route-create.log
  exit 1
fi

echo "HomsCard route-disable vs product-create concurrency: PASS (disable acquired supplier lock first; subsequent creation rechecked readiness and failed closed; no automatic product remained on disabled route)"
