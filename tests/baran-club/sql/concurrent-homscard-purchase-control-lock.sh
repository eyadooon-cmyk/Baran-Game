#!/usr/bin/env bash
set -euo pipefail

wait_for_lock_query() {
  pattern="$1"
  for _ in $(seq 1 100); do
    n="$(psql -Atq -c "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND state='active' AND wait_event_type='Lock' AND query LIKE '%${pattern}%';")"
    if [[ "$n" -ge 1 ]]; then return 0; fi
    sleep 0.1
  done
  return 1
}

# Case 1: checkout owns shared locks first; disable must wait.
psql -Atq -v ON_ERROR_STOP=1 -c "SELECT hc_gate_race.checkout_authorize(2);" >/tmp/hc-gate-checkout-first.log 2>&1 &
CHECKOUT_PID=$!
n=0
for _ in $(seq 1 100); do
  n="$(psql -Atq -c "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND state='active' AND wait_event='PgSleep' AND query LIKE '%hc_gate_race.checkout_authorize%';")"
  [[ "$n" -ge 1 ]] && break
  sleep 0.1
done
if [[ "$n" -lt 1 ]]; then echo "checkout did not enter its lock-holding pause"; cat /tmp/hc-gate-checkout-first.log; exit 1; fi
psql -Atq -v ON_ERROR_STOP=1 -c "SELECT hc_gate_race.disable_supplier(0);" >/tmp/hc-gate-disable-after.log 2>&1 &
DISABLE_PID=$!
if ! wait_for_lock_query "hc_gate_race.disable_supplier"; then echo "disable did not wait for in-flight checkout"; cat /tmp/hc-gate-disable-after.log; kill "$CHECKOUT_PID" 2>/dev/null || true; exit 1; fi
wait "$CHECKOUT_PID"
wait "$DISABLE_PID"
grep -Fxq 't' /tmp/hc-gate-checkout-first.log
[[ "$(psql -Atq -c "SELECT enabled FROM hc_gate_race.purchase_controls WHERE scope='supplier' AND scope_key='homscard';")" == "f" ]]

# Case 2: disable owns the exclusive lock first; checkout must queue and reject.
psql -v ON_ERROR_STOP=1 -c "UPDATE hc_gate_race.purchase_controls SET enabled=true WHERE scope='supplier' AND scope_key='homscard';" >/dev/null
psql -Atq -v ON_ERROR_STOP=1 -c "SELECT hc_gate_race.disable_supplier(2);" >/tmp/hc-gate-disable-first.log 2>&1 &
DISABLE2_PID=$!
n=0
for _ in $(seq 1 100); do
  n="$(psql -Atq -c "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND state='active' AND wait_event='PgSleep' AND query LIKE '%hc_gate_race.disable_supplier%';")"
  [[ "$n" -ge 1 ]] && break
  sleep 0.1
done
if [[ "$n" -lt 1 ]]; then echo "disable did not enter its exclusive-lock pause"; cat /tmp/hc-gate-disable-first.log; exit 1; fi
psql -Atq -v ON_ERROR_STOP=1 -c "SELECT hc_gate_race.checkout_authorize(0);" >/tmp/hc-gate-checkout-after.log 2>&1 &
CHECKOUT2_PID=$!
if ! wait_for_lock_query "hc_gate_race.checkout_authorize"; then echo "checkout did not queue behind disable"; cat /tmp/hc-gate-checkout-after.log; kill "$DISABLE2_PID" 2>/dev/null || true; exit 1; fi
wait "$DISABLE2_PID"
wait "$CHECKOUT2_PID"
grep -Fxq 'f' /tmp/hc-gate-checkout-after.log
[[ "$(psql -Atq -c "SELECT enabled FROM hc_gate_race.purchase_controls WHERE scope='supplier' AND scope_key='homscard';")" == "f" ]]

echo "HomsCard purchase-control lock contract: PASS (checkout-first completes before disable; disable-first blocks and rejects later checkout)"
