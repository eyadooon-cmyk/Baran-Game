#!/usr/bin/env bash
set -euo pipefail

wait_for_sleep_count() {
  local expected="$1"
  for _ in $(seq 1 100); do
    local count
    count="$(psql -Atqc "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND query LIKE '%pg_sleep(2)%' AND wait_event='PgSleep'")"
    if [[ "$count" -ge "$expected" ]]; then return 0; fi
    sleep 0.1
  done
  echo "Timed out waiting for $expected sleeping PostgreSQL sessions" >&2
  return 1
}

wait_for_lock_wait() {
  for _ in $(seq 1 100); do
    if psql -Atqc "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND wait_event_type='Lock' AND query LIKE '%hc_lock_order_test.supplier_config%' LIMIT 1" | grep -q '^1$'; then
      return 0
    fi
    sleep 0.1
  done
  echo "Timed out waiting for supplier row-lock queue" >&2
  return 1
}

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# Phase 1: current inverted topology. Checkout takes product first; launch takes supplier first.
set +e
psql -v ON_ERROR_STOP=1 >"$tmp/checkout-inverted.log" 2>&1 <<'SQL' &
BEGIN;
SELECT id FROM hc_lock_order_test.products WHERE id=1 FOR UPDATE;
SELECT pg_sleep(2);
SELECT id FROM hc_lock_order_test.supplier_config WHERE id=1 FOR UPDATE;
COMMIT;
SQL
checkout_pid=$!
wait_for_sleep_count 1
psql -v ON_ERROR_STOP=1 >"$tmp/launch-inverted.log" 2>&1 <<'SQL' &
BEGIN;
SELECT id FROM hc_lock_order_test.supplier_config WHERE id=1 FOR UPDATE;
SELECT pg_sleep(2);
SELECT id FROM hc_lock_order_test.products WHERE id=1 FOR UPDATE;
COMMIT;
SQL
launch_pid=$!
wait_for_sleep_count 2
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

# Phase 2: common order supplier -> product. The second session must queue, then both commit.
psql -v ON_ERROR_STOP=1 >"$tmp/checkout-ordered.log" 2>&1 <<'SQL' &
BEGIN;
SELECT id FROM hc_lock_order_test.supplier_config WHERE id=1 FOR UPDATE;
SELECT pg_sleep(2);
SELECT id FROM hc_lock_order_test.products WHERE id=1 FOR UPDATE;
COMMIT;
SQL
checkout2_pid=$!
wait_for_sleep_count 1
psql -v ON_ERROR_STOP=1 >"$tmp/launch-ordered.log" 2>&1 <<'SQL' &
BEGIN;
SELECT id FROM hc_lock_order_test.supplier_config WHERE id=1 FOR UPDATE;
SELECT id FROM hc_lock_order_test.products WHERE id=1 FOR UPDATE;
COMMIT;
SQL
launch2_pid=$!
wait_for_lock_wait
wait "$checkout2_pid"
wait "$launch2_pid"

psql -v ON_ERROR_STOP=1 -Atqc "SELECT (SELECT enabled FROM hc_lock_order_test.supplier_config WHERE id=1)::text || ':' || (SELECT active FROM hc_lock_order_test.products WHERE id=1)::text" | grep -qx 'true:true'
echo "PASS: inverted lock order reproduced PostgreSQL deadlock; common supplier->product order serialized both sessions."
