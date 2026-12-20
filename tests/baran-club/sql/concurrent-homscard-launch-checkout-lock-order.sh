#!/usr/bin/env bash
set -euo pipefail

wait_for_query() {
  local needle="$1"
  local wait_type="$2"
  for _ in $(seq 1 80); do
    if psql -Atqc "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND query LIKE '%' || '$needle' || '%' AND wait_event_type='$wait_type' LIMIT 1" | grep -q '^1$'; then
      return 0
    fi
    sleep 0.1
  done
  echo "Timed out waiting for $needle ($wait_type)" >&2
  return 1
}

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# Phase 1: reproduce the current inverted order:
# checkout holds product then requests supplier; launch holds supplier then requests product.
set +e
psql -v ON_ERROR_STOP=1 >"$tmp/checkout-inverted.log" 2>&1 <<'SQL'
BEGIN;
SELECT id FROM hc_lock_order_test.products WHERE id=1 FOR UPDATE;
SELECT pg_sleep(2);
SELECT id FROM hc_lock_order_test.supplier_config WHERE id=1 FOR UPDATE;
COMMIT;
SQL
checkout_pid=$!
psql -v ON_ERROR_STOP=1 >"$tmp/launch-inverted.log" 2>&1 <<'SQL' &
BEGIN;
SELECT id FROM hc_lock_order_test.supplier_config WHERE id=1 FOR UPDATE;
SELECT pg_sleep(2);
SELECT id FROM hc_lock_order_test.products WHERE id=1 FOR UPDATE;
COMMIT;
SQL
launch_pid=$!
# Wait until launch is holding the supplier lock inside its deliberate pause.
wait_for_query "pg_sleep(2)" "Client" || true
wait "$checkout_pid"; checkout_rc=$?
wait "$launch_pid"; launch_rc=$?
set -e
if [[ "$checkout_rc" -eq 0 && "$launch_rc" -eq 0 ]]; then
  echo "FAIL: inverted lock order did not reproduce a deadlock" >&2
  exit 1
fi
if ! grep -qi "deadlock detected" "$tmp/checkout-inverted.log" "$tmp/launch-inverted.log"; then
  echo "FAIL: a session failed, but PostgreSQL did not report a deadlock" >&2
  cat "$tmp/checkout-inverted.log" "$tmp/launch-inverted.log" >&2
  exit 1
fi

# Reset only disposable fixture rows, then test one global order: supplier -> product.
psql -v ON_ERROR_STOP=1 -c "UPDATE hc_lock_order_test.supplier_config SET enabled=true; UPDATE hc_lock_order_test.products SET active=true;" >/dev/null
psql -v ON_ERROR_STOP=1 >"$tmp/checkout-ordered.log" 2>&1 <<'SQL' &
BEGIN;
SELECT id FROM hc_lock_order_test.supplier_config WHERE id=1 FOR UPDATE;
SELECT pg_sleep(2);
SELECT id FROM hc_lock_order_test.products WHERE id=1 FOR UPDATE;
COMMIT;
SQL
checkout2_pid=$!
wait_for_query "pg_sleep(2)" "Client"
psql -v ON_ERROR_STOP=1 >"$tmp/launch-ordered.log" 2>&1 <<'SQL' &
BEGIN;
SELECT id FROM hc_lock_order_test.supplier_config WHERE id=1 FOR UPDATE;
SELECT id FROM hc_lock_order_test.products WHERE id=1 FOR UPDATE;
COMMIT;
SQL
launch2_pid=$!
wait_for_query "FROM hc_lock_order_test.supplier_config" "Lock"
wait "$checkout2_pid"
wait "$launch2_pid"

# Final integrity check: both rows remain present and enabled/active.
psql -v ON_ERROR_STOP=1 -Atqc "SELECT (SELECT enabled FROM hc_lock_order_test.supplier_config WHERE id=1)::text || ':' || (SELECT active FROM hc_lock_order_test.products WHERE id=1)::text" | grep -qx 'true:true'
echo "PASS: inverted order reproduced PostgreSQL deadlock; common supplier->product order serialized both sessions."
