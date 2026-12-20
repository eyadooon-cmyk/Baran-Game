#!/usr/bin/env bash
set -euo pipefail

USER_ID="00000000-0000-0000-0000-000000000021"
PRODUCT="HOMSCARD_TEST_ORDER"
SUPPLIER_ID="31000000-0000-0000-0000-000000000002"
REQ_INVERTED="00000000-0000-0000-0000-000000000441"
REQ_ORDERED="00000000-0000-0000-0000-000000000442"

wait_for_activity() {
  local app="$1" wait_event="$2" query_fragment="$3"
  for _ in $(seq 1 150); do
    if psql -X -Atqc "SELECT 1 FROM pg_stat_activity
      WHERE application_name='$app' AND state='active'
        AND (wait_event='$wait_event' OR wait_event_type='$wait_event')
        AND query LIKE '%$query_fragment%' LIMIT 1" | grep -qx 1; then
      return 0
    fi
    sleep 0.1
  done
  echo "Timed out waiting for $app / $wait_event / $query_fragment" >&2
  return 1
}

reset_fixture() {
  psql -X -v ON_ERROR_STOP=1 <<SQL
UPDATE private.baran_supplier_api_configs
   SET integration_enabled=true,execution_enabled=true,connection_status='ready'
 WHERE supplier_id='$SUPPLIER_ID';
UPDATE private.baran_supplier_balance_snapshots
   SET balance=100,checked_at=now(),status='ok'
 WHERE supplier_id='$SUPPLIER_ID';
UPDATE private.baran_purchase_controls SET enabled=true
 WHERE (scope='store' AND scope_key='checkout')
    OR (scope='supplier' AND scope_key='homscard')
    OR (scope='product' AND scope_key='12345');
UPDATE public.products SET is_active=true,catalog_visible=true
 WHERE product_code='$PRODUCT';
SQL
}

reset_fixture

# Phase 1 reproduces the real inversion using the captured production checkout RPC:
# checkout holds product/mapping locks and pauses in its gate; launch takes the
# supplier-config lock and waits for the product; checkout then requests config.
PGAPPNAME=hc-real-checkout-inverted psql -X -v ON_ERROR_STOP=1 \
  > /tmp/hc-real-checkout-inverted.log 2>&1 <<SQL &
BEGIN;
SELECT set_config('baran.test_purchase_control_pause_seconds','3',true);
SELECT public.baran_create_homscard_selected_order(
  '$USER_ID','$PRODUCT',2,'USD','PLAYER-INVERTED-ORDER','$REQ_INVERTED',4.00
);
COMMIT;
SQL
checkout_inverted_pid=$!
wait_for_activity "hc-real-checkout-inverted" "PgSleep" "baran_create_homscard_selected_order"

PGAPPNAME=hc-real-launch-inverted psql -X -v ON_ERROR_STOP=1 \
  > /tmp/hc-real-launch-inverted.log 2>&1 <<SQL &
BEGIN;
SELECT supplier_id FROM private.baran_supplier_api_configs
 WHERE supplier_id='$SUPPLIER_ID' FOR UPDATE;
UPDATE public.products SET is_active=is_active WHERE product_code='$PRODUCT';
COMMIT;
SQL
launch_inverted_pid=$!
wait_for_activity "hc-real-launch-inverted" "Lock" "UPDATE public.products"

set +e
wait "$checkout_inverted_pid"
checkout_inverted_status=$?
wait "$launch_inverted_pid"
launch_inverted_status=$?
set -e

if [[ "$checkout_inverted_status" -eq 0 && "$launch_inverted_status" -eq 0 ]]; then
  echo "FAIL: captured production checkout and launch both completed despite the expected inverted-lock race" >&2
  exit 1
fi
if ! grep -qi "deadlock detected" /tmp/hc-real-checkout-inverted.log /tmp/hc-real-launch-inverted.log; then
  echo "FAIL: inverted captured-RPC race did not report PostgreSQL deadlock" >&2
  cat /tmp/hc-real-checkout-inverted.log /tmp/hc-real-launch-inverted.log >&2
  exit 1
fi

# Phase 2 models the proposed fix at the transaction boundary: checkout acquires
# the supplier-config NO KEY UPDATE lock before invoking the unchanged captured
# RPC. Launch must wait on that lock before touching products; both then commit.
reset_fixture
PGAPPNAME=hc-real-checkout-ordered psql -X -v ON_ERROR_STOP=1 \
  > /tmp/hc-real-checkout-ordered.log 2>&1 <<SQL &
BEGIN;
SELECT supplier_id FROM private.baran_supplier_api_configs
 WHERE supplier_id='$SUPPLIER_ID' FOR NO KEY UPDATE;
SELECT pg_sleep(2);
SELECT public.baran_create_homscard_selected_order(
  '$USER_ID','$PRODUCT',2,'USD','PLAYER-ORDERED-LOCK','$REQ_ORDERED',4.00
);
COMMIT;
SQL
checkout_ordered_pid=$!
wait_for_activity "hc-real-checkout-ordered" "PgSleep" "pg_sleep"

PGAPPNAME=hc-real-launch-ordered psql -X -v ON_ERROR_STOP=1 \
  > /tmp/hc-real-launch-ordered.log 2>&1 <<SQL &
BEGIN;
SELECT supplier_id FROM private.baran_supplier_api_configs
 WHERE supplier_id='$SUPPLIER_ID' FOR UPDATE;
UPDATE public.products SET is_active=is_active WHERE product_code='$PRODUCT';
COMMIT;
SQL
launch_ordered_pid=$!
wait_for_activity "hc-real-launch-ordered" "Lock" "supplier_api_configs"

wait "$checkout_ordered_pid"
wait "$launch_ordered_pid"

if ! psql -X -Atqc "SELECT 1 FROM public.orders WHERE client_request_id='$REQ_ORDERED' LIMIT 1" | grep -qx 1; then
  echo "FAIL: common-order checkout did not create its isolated order" >&2
  cat /tmp/hc-real-checkout-ordered.log /tmp/hc-real-launch-ordered.log >&2
  exit 1
fi
if grep -qi "deadlock detected" /tmp/hc-real-checkout-ordered.log /tmp/hc-real-launch-ordered.log; then
  echo "FAIL: common-order transactions still deadlocked" >&2
  exit 1
fi

echo "PASS: captured production checkout RPC reproduces the inverted config/product deadlock; supplier-config-first serialization completes both transactions."
