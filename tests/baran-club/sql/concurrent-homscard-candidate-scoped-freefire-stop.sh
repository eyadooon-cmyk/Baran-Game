#!/usr/bin/env bash
set -euo pipefail

USER_ID="00000000-0000-0000-0000-000000000021"
ACTOR_ID="00000000-0000-0000-0000-000000000099"
SUPPLIER_ID="31000000-0000-0000-0000-000000000002"
REQ_ORDERED="${REQ_ORDERED:-00000000-0000-0000-0000-000000000794}"
REQ_BLOCKED="${REQ_BLOCKED:-00000000-0000-0000-0000-000000000795}"

wait_for_lock() {
  local app="$1"
  for _ in $(seq 1 150); do
    if psql -X -Atqc "SELECT 1 FROM pg_stat_activity
      WHERE application_name='$app' AND state='active'
        AND wait_event_type='Lock' LIMIT 1" | grep -qx 1; then
      return 0
    fi
    sleep 0.1
  done
  echo "Timed out waiting for $app to enter a PostgreSQL lock wait" >&2
  return 1
}

reset_fixture() {
  psql -X -v ON_ERROR_STOP=1 <<SQL
UPDATE private.baran_supplier_api_configs
   SET integration_enabled=true,execution_enabled=true,connection_status='ready',
       adapter_key='homscard',auth_secret_name='HOMSCARD_API_TOKEN',
       last_health_check_at=now(),last_balance_check_at=now(),
       last_balance=100,balance_currency='USD',low_balance_threshold=5
 WHERE supplier_id='$SUPPLIER_ID';
UPDATE private.baran_supplier_balance_snapshots
   SET balance=100,checked_at=now(),status='ok',currency='USD',threshold=5
 WHERE supplier_id='$SUPPLIER_ID';
UPDATE private.baran_purchase_controls SET enabled=true
 WHERE (scope='store' AND scope_key='checkout')
    OR (scope='supplier' AND scope_key='homscard')
    OR (scope='game' AND scope_key IN ('freefire','pubg','jawaker'))
    OR (scope='product' AND scope_key IN ('95','96','92','93','94','483','484'));
UPDATE public.products SET is_active=true,catalog_visible=true
 WHERE product_code IN ('FREEFIRE_ROBOT_110','FREEFIRE_ROBOT_210','FREEFIRE_ROBOT_583',
   'FREEFIRE_ROBOT_1188','FREEFIRE_ROBOT_2420','HOMSCARD_483','HOMSCARD_484');
SQL
}

reset_fixture

# Checkout obtains the supplier-config lock first. The exact candidate stop RPC
# must wait, then stop only Free Fire after the order transaction commits.
PGAPPNAME=hc-candidate-checkout-config-first psql -X -v ON_ERROR_STOP=1 \
  > /tmp/hc-candidate-checkout-config-first.log 2>&1 <<SQL &
BEGIN;
SELECT supplier_id FROM private.baran_supplier_api_configs
 WHERE supplier_id='$SUPPLIER_ID' FOR NO KEY UPDATE;
SELECT pg_sleep(2);
SELECT public.baran_create_homscard_selected_order(
  '$USER_ID','FREEFIRE_ROBOT_110',1,'USD','PLAYER-CANDIDATE-STOP-RACE','$REQ_ORDERED',4.00
);
COMMIT;
SQL
checkout_pid=$!
checkout_paused=false
for _ in $(seq 1 100); do
  if psql -X -Atqc "SELECT 1 FROM pg_stat_activity
    WHERE application_name='hc-candidate-checkout-config-first'
      AND state='active' AND wait_event='PgSleep' LIMIT 1" | grep -qx 1; then
    checkout_paused=true
    break
  fi
  sleep 0.1
done
if [[ "$checkout_paused" != true ]]; then
  echo "FAIL: checkout did not acquire the supplier-config lock before the scoped stop test" >&2
  cat /tmp/hc-candidate-checkout-config-first.log >&2
  exit 1
fi

PGAPPNAME=hc-candidate-stop-waits psql -X -v ON_ERROR_STOP=1 \
  > /tmp/hc-candidate-stop-waits.log 2>&1 <<SQL &
SELECT set_config('request.jwt.claims','{"role":"service_role"}',false);
SELECT public.baran_admin_set_freefire_launch(
  false,'$ACTOR_ID','CI candidate scoped Free Fire stop serialization'
);
SQL
stop_pid=$!
wait_for_lock "hc-candidate-stop-waits"
if ! wait "$checkout_pid"; then
  echo "FAIL: checkout-first transaction failed unexpectedly" >&2
  cat /tmp/hc-candidate-checkout-config-first.log /tmp/hc-candidate-stop-waits.log >&2
  exit 1
fi
if ! wait "$stop_pid"; then
  echo "FAIL: scoped stop failed unexpectedly" >&2
  cat /tmp/hc-candidate-checkout-config-first.log /tmp/hc-candidate-stop-waits.log >&2
  exit 1
fi

if ! psql -X -Atqc "SELECT 1 FROM public.orders WHERE client_request_id='$REQ_ORDERED' LIMIT 1" | grep -qx 1; then
  echo "FAIL: checkout did not complete before scoped Free Fire stop" >&2
  cat /tmp/hc-candidate-checkout-config-first.log /tmp/hc-candidate-stop-waits.log >&2
  exit 1
fi
if ! psql -X -Atqc "SELECT
  (SELECT execution_enabled=true FROM private.baran_supplier_api_configs WHERE supplier_id='$SUPPLIER_ID')
  AND (SELECT enabled FROM private.baran_purchase_controls WHERE scope='store' AND scope_key='checkout')
  AND (SELECT enabled FROM private.baran_purchase_controls WHERE scope='supplier' AND scope_key='homscard')
  AND (SELECT enabled FROM private.baran_purchase_controls WHERE scope='game' AND scope_key='pubg')
  AND (SELECT enabled FROM private.baran_purchase_controls WHERE scope='game' AND scope_key='jawaker')
  AND (SELECT count(*)=8 FROM private.baran_purchase_controls WHERE
    (scope='game' AND scope_key='freefire' AND enabled=false) OR
    (scope='product' AND scope_key IN ('95','96','92','93','94','483','484') AND enabled=false))
  AND (SELECT count(*)=7 FROM public.products WHERE product_code IN
    ('FREEFIRE_ROBOT_110','FREEFIRE_ROBOT_210','FREEFIRE_ROBOT_583',
     'FREEFIRE_ROBOT_1188','FREEFIRE_ROBOT_2420','HOMSCARD_483','HOMSCARD_484')
      AND is_active=false AND catalog_visible=false)" | grep -qx t; then
  echo "FAIL: scoped stop changed global supplier/store or unrelated game state" >&2
  exit 1
fi
if grep -qi "deadlock detected" /tmp/hc-candidate-checkout-config-first.log /tmp/hc-candidate-stop-waits.log; then
  echo "FAIL: candidate checkout and scoped stop deadlocked" >&2
  exit 1
fi

# Stop obtains the config lock first. A new checkout must wait, then fail closed
# after the Free Fire product and game controls are disabled.
reset_fixture
PGAPPNAME=hc-candidate-stop-config-first psql -X -v ON_ERROR_STOP=1 \
  > /tmp/hc-candidate-stop-config-first.log 2>&1 <<SQL &
BEGIN;
SELECT supplier_id FROM private.baran_supplier_api_configs
 WHERE supplier_id='$SUPPLIER_ID' FOR UPDATE;
SELECT pg_sleep(2);
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true);
SELECT public.baran_admin_set_freefire_launch(
  false,'$ACTOR_ID','CI candidate stop-before-checkout serialization'
);
COMMIT;
SQL
stop_first_pid=$!
sleep 0.3
PGAPPNAME=hc-candidate-checkout-after-stop psql -X -v ON_ERROR_STOP=1 \
  > /tmp/hc-candidate-checkout-after-stop.log 2>&1 <<SQL &
SELECT public.baran_create_homscard_selected_order(
  '$USER_ID','FREEFIRE_ROBOT_110',1,'USD','PLAYER-CANDIDATE-STOP-BLOCK','$REQ_BLOCKED',4.00
);
SQL
blocked_checkout_pid=$!
wait_for_lock "hc-candidate-checkout-after-stop"
if ! wait "$stop_first_pid"; then
  echo "FAIL: stop-first transaction failed unexpectedly" >&2
  cat /tmp/hc-candidate-stop-config-first.log >&2
  exit 1
fi
set +e
wait "$blocked_checkout_pid"
blocked_status=$?
set -e
if [[ "$blocked_status" -eq 0 ]]; then
  echo "FAIL: checkout was accepted after Free Fire stop committed" >&2
  exit 1
fi
if ! grep -Eqi "منتج غير معتمد|المنتج غير معتمد|الشراء متوقف|not approved|purchase stopped" /tmp/hc-candidate-checkout-after-stop.log; then
  echo "FAIL: blocked checkout failed for an unexpected reason" >&2
  cat /tmp/hc-candidate-checkout-after-stop.log >&2
  exit 1
fi
if psql -X -Atqc "SELECT 1 FROM public.orders WHERE client_request_id='$REQ_BLOCKED' LIMIT 1" | grep -qx 1; then
  echo "FAIL: rejected checkout left an order row" >&2
  exit 1
fi
if grep -qi "deadlock detected" /tmp/hc-candidate-stop-config-first.log /tmp/hc-candidate-checkout-after-stop.log; then
  echo "FAIL: stop-first candidate schedule deadlocked" >&2
  exit 1
fi

# The independent global HomsCard execution switch uses the same supplier-config
# lock as checkout. It must block new orders without changing game/product controls.
reset_fixture
PGAPPNAME=hc-candidate-execution-off-first psql -X -v ON_ERROR_STOP=1 \
  > /tmp/hc-candidate-execution-off-first.log 2>&1 <<SQL &
BEGIN;
SELECT supplier_id FROM private.baran_supplier_api_configs
 WHERE supplier_id='$SUPPLIER_ID' FOR UPDATE;
SELECT pg_sleep(2);
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true);
SELECT public.baran_admin_set_homscard_execution(
  false,'$ACTOR_ID','CI global HomsCard execution disable race'
);
COMMIT;
SQL
execution_off_pid=$!
sleep 0.3
PGAPPNAME=hc-candidate-checkout-after-execution-off psql -X -v ON_ERROR_STOP=1 \
  > /tmp/hc-candidate-checkout-after-execution-off.log 2>&1 <<SQL &
SELECT public.baran_create_homscard_selected_order(
  '$USER_ID','FREEFIRE_ROBOT_110',1,'USD','PLAYER-GLOBAL-EXECUTION-GATE','$REQ_BLOCKED',4.00
);
SQL
execution_blocked_checkout_pid=$!
wait_for_lock "hc-candidate-checkout-after-execution-off"
if ! wait "$execution_off_pid"; then
  echo "FAIL: global execution disable transaction failed unexpectedly" >&2
  cat /tmp/hc-candidate-execution-off-first.log >&2
  exit 1
fi
set +e
wait "$execution_blocked_checkout_pid"
execution_blocked_status=$?
set -e
if [[ "$execution_blocked_status" -eq 0 ]]; then
  echo "FAIL: checkout was accepted after global HomsCard execution was disabled" >&2
  exit 1
fi
if ! grep -Eqi "الشراء متوقف|purchase stopped" /tmp/hc-candidate-checkout-after-execution-off.log; then
  echo "FAIL: global execution gate rejected checkout for an unexpected reason" >&2
  cat /tmp/hc-candidate-checkout-after-execution-off.log >&2
  exit 1
fi
if ! psql -X -Atqc "SELECT
  (SELECT execution_enabled=false FROM private.baran_supplier_api_configs WHERE supplier_id='$SUPPLIER_ID')
  AND (SELECT enabled FROM private.baran_purchase_controls WHERE scope='game' AND scope_key='freefire')
  AND (SELECT enabled FROM private.baran_purchase_controls WHERE scope='game' AND scope_key='pubg')
  AND (SELECT enabled FROM private.baran_purchase_controls WHERE scope='game' AND scope_key='jawaker')
  AND (SELECT count(*)=7 FROM public.products WHERE product_code IN
    ('FREEFIRE_ROBOT_110','FREEFIRE_ROBOT_210','FREEFIRE_ROBOT_583',
     'FREEFIRE_ROBOT_1188','FREEFIRE_ROBOT_2420','HOMSCARD_483','HOMSCARD_484')
      AND is_active=true AND catalog_visible=true)" | grep -qx t; then
  echo "FAIL: global execution toggle changed game controls or product activation" >&2
  exit 1
fi
if psql -X -Atqc "SELECT 1 FROM public.orders WHERE client_request_id='$REQ_BLOCKED' LIMIT 1" | grep -qx 1; then
  echo "FAIL: global execution rejection left an order row" >&2
  exit 1
fi
if grep -qi "deadlock detected" /tmp/hc-candidate-execution-off-first.log /tmp/hc-candidate-checkout-after-execution-off.log; then
  echo "FAIL: global execution toggle and checkout deadlocked" >&2
  exit 1
fi

echo "PASS: scoped Free Fire stop and independent global HomsCard execution both serialize with checkout; unrelated game controls remain unchanged and blocked requests leave no order."

