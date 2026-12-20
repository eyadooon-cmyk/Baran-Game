#!/usr/bin/env bash
set -euo pipefail

USER_ID="00000000-0000-0000-0000-000000000021"
PRODUCT="HOMSCARD_TEST_ORDER"
REQ_INVERTED="00000000-0000-0000-0000-000000000451"
REQ_ORDERED="00000000-0000-0000-0000-000000000452"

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
UPDATE public.products
   SET price_usd=5.00,price_syp=1000,markup_percent=10,is_active=true,catalog_visible=true
 WHERE product_code='$PRODUCT';
UPDATE public.supplier_products
   SET unit_cost=4.00,currency='USD',is_preferred=true
 WHERE supplier_sku='12345';
UPDATE private.baran_supplier_api_configs
   SET integration_enabled=true,execution_enabled=true,connection_status='ready'
 WHERE supplier_id='31000000-0000-0000-0000-000000000002';
UPDATE private.baran_supplier_balance_snapshots
   SET balance=100,checked_at=now(),status='ok'
 WHERE supplier_id='31000000-0000-0000-0000-000000000002';
UPDATE private.baran_purchase_controls
   SET enabled=true
 WHERE (scope='store' AND scope_key='checkout')
    OR (scope='supplier' AND scope_key='homscard')
    OR (scope='product' AND scope_key='12345');
SQL
}

reset_fixture

# Phase 1: current catalog sync ordering updates the mapping first. Its AFTER trigger
# pauses while holding that mapping row; checkout then locks product and waits for
# mapping. The trigger resumes and waits for product: the two sessions form a cycle.
PGAPPNAME=hc-cost-sync-inverted psql -X -v ON_ERROR_STOP=1 \
  > /tmp/hc-cost-sync-inverted.log 2>&1 <<SQL &
BEGIN;
SELECT set_config('baran.test_cost_trigger_pause_seconds','3',true);
UPDATE public.supplier_products SET unit_cost=4.10,updated_at=now()
 WHERE supplier_sku='12345';
COMMIT;
SQL
sync_inverted_pid=$!
wait_for_activity "hc-cost-sync-inverted" "PgSleep" "UPDATE public.supplier_products"

PGAPPNAME=hc-cost-checkout-inverted psql -X -v ON_ERROR_STOP=1 \
  > /tmp/hc-cost-checkout-inverted.log 2>&1 <<SQL &
SELECT public.baran_create_homscard_selected_order(
  '$USER_ID','$PRODUCT',2,'USD','PLAYER-COST-INVERTED','$REQ_INVERTED',4.10
);
SQL
checkout_inverted_pid=$!
# Give checkout time to take the product lock while the cost trigger still holds the mapping.
sleep 0.25
set +e
wait "$sync_inverted_pid"
sync_inverted_status=$?
wait "$checkout_inverted_pid"
checkout_inverted_status=$?
set -e

if [[ "$sync_inverted_status" -eq 0 || "$checkout_inverted_status" -ne 0 ]]; then
  echo "FAIL: expected the mapping-first sync to be the deadlock victim while captured checkout completes" >&2
  cat /tmp/hc-cost-sync-inverted.log /tmp/hc-cost-checkout-inverted.log >&2
  exit 1
fi
if ! grep -qi "deadlock detected" /tmp/hc-cost-sync-inverted.log; then
  echo "FAIL: mapping-first cost-sync transaction was not selected as the PostgreSQL deadlock victim" >&2
  cat /tmp/hc-cost-sync-inverted.log /tmp/hc-cost-checkout-inverted.log >&2
  exit 1
fi
if ! psql -X -Atqc "SELECT 1 FROM public.orders WHERE client_request_id='$REQ_INVERTED' LIMIT 1" | grep -qx 1; then
  echo "FAIL: captured checkout did not complete after PostgreSQL aborted the conflicting cost-sync transaction" >&2
  cat /tmp/hc-cost-sync-inverted.log /tmp/hc-cost-checkout-inverted.log >&2
  exit 1
fi
if ! psql -X -Atqc "SELECT 1 FROM public.supplier_products WHERE supplier_sku='12345' AND unit_cost=4.00" | grep -qx 1; then
  echo "FAIL: aborted cost-sync transaction left a partial supplier-cost update" >&2
  exit 1
fi

# Phase 2: candidate serialization. The cost-sync transaction locks the local product
# before updating the supplier mapping. The trigger updates the already-locked product;
# checkout waits on product, then reads the committed new mapping/cost and completes.
reset_fixture
PGAPPNAME=hc-cost-sync-ordered psql -X -v ON_ERROR_STOP=1 \
  > /tmp/hc-cost-sync-ordered.log 2>&1 <<SQL &
BEGIN;
SELECT id FROM public.products WHERE product_code='$PRODUCT' FOR UPDATE;
SELECT set_config('baran.test_cost_trigger_pause_seconds','2',true);
UPDATE public.supplier_products SET unit_cost=4.10,updated_at=now()
 WHERE supplier_sku='12345';
COMMIT;
SQL
sync_ordered_pid=$!
wait_for_activity "hc-cost-sync-ordered" "PgSleep" "UPDATE public.supplier_products"

PGAPPNAME=hc-cost-checkout-ordered psql -X -v ON_ERROR_STOP=1 \
  > /tmp/hc-cost-checkout-ordered.log 2>&1 <<SQL &
SELECT public.baran_create_homscard_selected_order(
  '$USER_ID','$PRODUCT',2,'USD','PLAYER-COST-ORDERED','$REQ_ORDERED',4.10
);
SQL
checkout_ordered_pid=$!
# Ensure checkout starts while the product-first sync transaction still holds the product lock.
sleep 0.25

wait "$sync_ordered_pid"
wait "$checkout_ordered_pid"

if ! psql -X -Atqc "SELECT 1 FROM public.orders WHERE client_request_id='$REQ_ORDERED' LIMIT 1" | grep -qx 1; then
  echo "FAIL: product-first cost sync did not allow captured checkout to complete with the new mapping cost" >&2
  cat /tmp/hc-cost-sync-ordered.log /tmp/hc-cost-checkout-ordered.log >&2
  exit 1
fi
if ! psql -X -Atqc "SELECT 1 FROM public.supplier_products sp JOIN public.products p ON p.id=sp.product_id WHERE sp.supplier_sku='12345' AND sp.unit_cost=4.10 AND p.price_usd>=4.51" | grep -qx 1; then
  echo "FAIL: serialized cost sync did not preserve the new supplier cost and upward-only product price floor" >&2
  exit 1
fi
if grep -qi "deadlock detected" /tmp/hc-cost-sync-ordered.log /tmp/hc-cost-checkout-ordered.log; then
  echo "FAIL: product-first cost sync still deadlocked with checkout" >&2
  exit 1
fi

echo "PASS: mapping-first cost-sync reproduces a deadlock and PostgreSQL aborts the sync transaction cleanly while checkout completes; product-first serialization commits the updated mapping and upward-only price before checkout."
