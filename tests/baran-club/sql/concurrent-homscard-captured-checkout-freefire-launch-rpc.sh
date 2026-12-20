#!/usr/bin/env bash
set -euo pipefail

USER_ID="00000000-0000-0000-0000-000000000021"
ACTOR_ID="00000000-0000-0000-0000-000000000099"
SUPPLIER_ID="31000000-0000-0000-0000-000000000002"
PRODUCT_CODE="FREEFIRE_ROBOT_110"
REQ_INVERTED="${REQ_INVERTED:-00000000-0000-0000-0000-000000000691}"
REQ_ORDERED="${REQ_ORDERED:-00000000-0000-0000-0000-000000000692}"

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
UPDATE public.products SET is_active=true,catalog_visible=true,
       category='game',catalog_group='homscard_fixed'
 WHERE product_code IN ('FREEFIRE_ROBOT_110','FREEFIRE_ROBOT_210','FREEFIRE_ROBOT_583',
   'FREEFIRE_ROBOT_1188','FREEFIRE_ROBOT_2420','HOMSCARD_483','HOMSCARD_484');
SQL
}

reset_fixture

# Race 1: the captured checkout obtains product/mapping/control locks first.
# The captured launch RPC then obtains the supplier config lock and waits on product;
# checkout later requests that config lock, exposing the actual two-function cycle.
PGAPPNAME=hc-captured-checkout-launch-race psql -X -v ON_ERROR_STOP=1 \
  > /tmp/hc-captured-checkout-launch-race.log 2>&1 <<SQL &
BEGIN;
SELECT set_config('baran.test_purchase_control_pause_seconds','3',true);
SELECT public.baran_create_homscard_selected_order(
  '$USER_ID','$PRODUCT_CODE',1,'USD','PLAYER-FREEFIRE-RACE','$REQ_INVERTED',4.00
);
COMMIT;
SQL
checkout_pid=$!
checkout_paused=false
for _ in $(seq 1 100); do
  if psql -X -Atqc "SELECT 1 FROM pg_stat_activity
    WHERE application_name='hc-captured-checkout-launch-race'
      AND state='active' AND wait_event='PgSleep' LIMIT 1" | grep -qx 1; then
    checkout_paused=true
    break
  fi
  sleep 0.1
done
if [[ "$checkout_paused" != true ]]; then
  echo "FAIL: captured checkout did not reach the deterministic purchase-gate pause" >&2
  cat /tmp/hc-captured-checkout-launch-race.log >&2
  exit 1
fi

PGAPPNAME=hc-captured-launch-rpc-race psql -X -v ON_ERROR_STOP=1 \
  > /tmp/hc-captured-launch-rpc-race.log 2>&1 <<SQL &
SELECT set_config('request.jwt.claims','{"role":"service_role"}',false);
SELECT public.baran_admin_set_freefire_launch(
  false,'$ACTOR_ID','CI concurrent Free Fire stop lock-order test'
);
SQL
launch_pid=$!
wait_for_lock "hc-captured-launch-rpc-race"

set +e
wait "$checkout_pid"
checkout_status=$?
wait "$launch_pid"
launch_status=$?
set -e

if { [[ "$checkout_status" -eq 0 && "$launch_status" -eq 0 ]]; } ||
   { [[ "$checkout_status" -ne 0 && "$launch_status" -ne 0 ]]; }; then
  echo "FAIL: expected exactly one transaction to survive the captured inverted lock cycle (checkout=$checkout_status launch=$launch_status)" >&2
  exit 1
fi
if ! grep -qi "deadlock detected" /tmp/hc-captured-checkout-launch-race.log /tmp/hc-captured-launch-rpc-race.log; then
  echo "FAIL: full captured Free Fire stop / checkout race did not report a PostgreSQL deadlock" >&2
  cat /tmp/hc-captured-checkout-launch-race.log /tmp/hc-captured-launch-rpc-race.log >&2
  exit 1
fi

# Either transaction may be selected as victim, but the launch RPC must be atomic:
# all seven managed products and eight managed controls are either enabled or disabled, never partially changed.
state_check="$(psql -X -Atqc "SELECT jsonb_build_object(
  'active_products',(SELECT count(*) FROM public.products WHERE product_code IN
    ('FREEFIRE_ROBOT_110','FREEFIRE_ROBOT_210','FREEFIRE_ROBOT_583','FREEFIRE_ROBOT_1188','FREEFIRE_ROBOT_2420','HOMSCARD_483','HOMSCARD_484') AND is_active=true AND catalog_visible=true),
  'inactive_products',(SELECT count(*) FROM public.products WHERE product_code IN
    ('FREEFIRE_ROBOT_110','FREEFIRE_ROBOT_210','FREEFIRE_ROBOT_583','FREEFIRE_ROBOT_1188','FREEFIRE_ROBOT_2420','HOMSCARD_483','HOMSCARD_484') AND is_active=false AND catalog_visible=false),
  'enabled_controls',(SELECT count(*) FROM private.baran_purchase_controls WHERE (scope='game' AND scope_key='freefire' OR scope='product' AND scope_key IN ('95','96','92','93','94','483','484')) AND enabled=true),
  'disabled_controls',(SELECT count(*) FROM private.baran_purchase_controls WHERE (scope='game' AND scope_key='freefire' OR scope='product' AND scope_key IN ('95','96','92','93','94','483','484')) AND enabled=false)
)")"
collateral_state="$(psql -X -Atqc "SELECT jsonb_build_object(
  'execution_enabled',(SELECT execution_enabled FROM private.baran_supplier_api_configs WHERE supplier_id='$SUPPLIER_ID'),
  'store_checkout',(SELECT enabled FROM private.baran_purchase_controls WHERE scope='store' AND scope_key='checkout'),
  'supplier_homscard',(SELECT enabled FROM private.baran_purchase_controls WHERE scope='supplier' AND scope_key='homscard'),
  'pubg',(SELECT enabled FROM private.baran_purchase_controls WHERE scope='game' AND scope_key='pubg'),
  'jawaker',(SELECT enabled FROM private.baran_purchase_controls WHERE scope='game' AND scope_key='jawaker')
)")"
if [[ "$launch_status" -eq 0 ]]; then
  if ! psql -X -Atqc "SELECT
    (SELECT execution_enabled=false FROM private.baran_supplier_api_configs WHERE supplier_id='$SUPPLIER_ID')
    AND NOT (SELECT enabled FROM private.baran_purchase_controls WHERE scope='store' AND scope_key='checkout')
    AND NOT (SELECT enabled FROM private.baran_purchase_controls WHERE scope='supplier' AND scope_key='homscard')
    AND NOT (SELECT enabled FROM private.baran_purchase_controls WHERE scope='game' AND scope_key='pubg')
    AND NOT (SELECT enabled FROM private.baran_purchase_controls WHERE scope='game' AND scope_key='jawaker')" | grep -qx t; then
    echo "FAIL: exact live stop RPC collateral state did not match the captured production behavior (checkout=$checkout_status launch=$launch_status state=$collateral_state)" >&2
    exit 1
  fi
else
  if ! psql -X -Atqc "SELECT
    (SELECT execution_enabled=true FROM private.baran_supplier_api_configs WHERE supplier_id='$SUPPLIER_ID')
    AND (SELECT enabled FROM private.baran_purchase_controls WHERE scope='store' AND scope_key='checkout')
    AND (SELECT enabled FROM private.baran_purchase_controls WHERE scope='supplier' AND scope_key='homscard')
    AND (SELECT enabled FROM private.baran_purchase_controls WHERE scope='game' AND scope_key='pubg')
    AND (SELECT enabled FROM private.baran_purchase_controls WHERE scope='game' AND scope_key='jawaker')" | grep -qx t; then
    echo "FAIL: deadlock rollback changed global supplier or unrelated game controls" >&2
    exit 1
  fi
fi

if ! psql -X -Atqc "SELECT
  (
    (SELECT count(*)=7 FROM public.products WHERE product_code IN
      ('FREEFIRE_ROBOT_110','FREEFIRE_ROBOT_210','FREEFIRE_ROBOT_583',
       'FREEFIRE_ROBOT_1188','FREEFIRE_ROBOT_2420','HOMSCARD_483','HOMSCARD_484')
        AND is_active=true AND catalog_visible=true)
    AND
    (SELECT count(*)=8 FROM private.baran_purchase_controls WHERE
      (scope='game' AND scope_key='freefire' AND enabled=true) OR
      (scope='product' AND scope_key IN ('95','96','92','93','94','483','484') AND enabled=true))
  )
  OR
  (
    (SELECT count(*)=7 FROM public.products WHERE product_code IN
      ('FREEFIRE_ROBOT_110','FREEFIRE_ROBOT_210','FREEFIRE_ROBOT_583',
       'FREEFIRE_ROBOT_1188','FREEFIRE_ROBOT_2420','HOMSCARD_483','HOMSCARD_484')
        AND is_active=false AND catalog_visible=false)
    AND
    (SELECT count(*)=8 FROM private.baran_purchase_controls WHERE
      (scope='game' AND scope_key='freefire' AND enabled=false) OR
      (scope='product' AND scope_key IN ('95','96','92','93','94','483','484') AND enabled=false))
  )
" | grep -qx t; then
  echo "FAIL: deadlock victim rollback left Free Fire products and controls in a mixed state: $state_check" >&2
  exit 1
fi

# Race 2: checkout takes the supplier-config lock before invoking the unchanged
# captured checkout RPC. The exact production launch/stop RPC must queue behind it.
reset_fixture
PGAPPNAME=hc-captured-checkout-config-first psql -X -v ON_ERROR_STOP=1 \
  > /tmp/hc-captured-checkout-config-first.log 2>&1 <<SQL &
BEGIN;
SELECT supplier_id FROM private.baran_supplier_api_configs
 WHERE supplier_id='$SUPPLIER_ID' FOR NO KEY UPDATE;
SELECT pg_sleep(2);
SELECT public.baran_create_homscard_selected_order(
  '$USER_ID','$PRODUCT_CODE',1,'USD','PLAYER-FREEFIRE-ORDERED','$REQ_ORDERED',4.00
);
COMMIT;
SQL
ordered_checkout_pid=$!
checkout_paused=false
for _ in $(seq 1 100); do
  if psql -X -Atqc "SELECT 1 FROM pg_stat_activity
    WHERE application_name='hc-captured-checkout-config-first'
      AND state='active' AND wait_event='PgSleep' LIMIT 1" | grep -qx 1; then
    checkout_paused=true
    break
  fi
  sleep 0.1
done
if [[ "$checkout_paused" != true ]]; then
  echo "FAIL: config-first checkout did not reach the deterministic pause" >&2
  cat /tmp/hc-captured-checkout-config-first.log >&2
  exit 1
fi

PGAPPNAME=hc-captured-launch-config-queued psql -X -v ON_ERROR_STOP=1 \
  > /tmp/hc-captured-launch-config-queued.log 2>&1 <<SQL &
SELECT set_config('request.jwt.claims','{"role":"service_role"}',false);
SELECT public.baran_admin_set_freefire_launch(
  false,'$ACTOR_ID','CI ordered Free Fire stop lock-order test'
);
SQL
ordered_launch_pid=$!
wait_for_lock "hc-captured-launch-config-queued"
wait "$ordered_checkout_pid"
wait "$ordered_launch_pid"

if ! psql -X -Atqc "SELECT 1 FROM public.orders WHERE client_request_id='$REQ_ORDERED' LIMIT 1" | grep -qx 1; then
  echo "FAIL: captured checkout did not complete before captured launch RPC" >&2
  cat /tmp/hc-captured-checkout-config-first.log /tmp/hc-captured-launch-config-queued.log >&2
  exit 1
fi
if ! psql -X -Atqc "SELECT
  (SELECT count(*)=7 FROM public.products WHERE product_code IN
    ('FREEFIRE_ROBOT_110','FREEFIRE_ROBOT_210','FREEFIRE_ROBOT_583',
     'FREEFIRE_ROBOT_1188','FREEFIRE_ROBOT_2420','HOMSCARD_483','HOMSCARD_484')
      AND is_active=false AND catalog_visible=false)
  AND
  (SELECT count(*)=8 FROM private.baran_purchase_controls WHERE
    (scope='game' AND scope_key='freefire' AND enabled=false) OR
    (scope='product' AND scope_key IN ('95','96','92','93','94','483','484') AND enabled=false))
  AND (SELECT execution_enabled=false FROM private.baran_supplier_api_configs WHERE supplier_id='$SUPPLIER_ID')
  AND NOT (SELECT enabled FROM private.baran_purchase_controls WHERE scope='store' AND scope_key='checkout')
  AND NOT (SELECT enabled FROM private.baran_purchase_controls WHERE scope='supplier' AND scope_key='homscard')
  AND NOT (SELECT enabled FROM private.baran_purchase_controls WHERE scope='game' AND scope_key='pubg')
  AND NOT (SELECT enabled FROM private.baran_purchase_controls WHERE scope='game' AND scope_key='jawaker')" | grep -qx t; then
  echo "FAIL: exact captured Free Fire stop RPC did not disable all seven products and all eight Free Fire purchase-control rows after checkout" >&2
  exit 1
fi
if grep -qi "deadlock detected" /tmp/hc-captured-checkout-config-first.log /tmp/hc-captured-launch-config-queued.log; then
  echo "FAIL: config-first checkout and exact launch RPC still deadlocked" >&2
  exit 1
fi

echo "PASS: exact captured Free Fire launch/stop RPC passed readiness validation; inverted checkout/stop locks reproduced a deadlock atomically; config-first checkout serialized both full captured RPCs."
