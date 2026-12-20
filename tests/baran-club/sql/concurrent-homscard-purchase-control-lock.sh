#!/usr/bin/env bash
set -euo pipefail

# Case 1: checkout obtains shared control locks first. Disable must wait;
# the already-authorized checkout finishes before the disable commits.
psql -v ON_ERROR_STOP=1 -c "SELECT hc_gate_race.checkout_authorize(2);" >/tmp/hc-gate-checkout-first.log 2>&1 &
CHECKOUT_PID=$!
READY=false
for _ in $(seq 1 80); do
  n="$(psql -Atq -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND state='active' AND wait_event='PgSleep' AND query LIKE '%hc_gate_race.checkout_authorize%';")"
  if [[ "$n" -ge 1 ]]; then READY=true; break; fi
  sleep 0.1
done
if [[ "$READY" != true ]]; then echo "checkout did not acquire gate locks"; cat /tmp/hc-gate-checkout-first.log; exit 1; fi

psql -v ON_ERROR_STOP=1 -c "SELECT hc_gate_race.disable_supplier(0);" >/tmp/hc-gate-disable-after.log 2>&1 &
DISABLE_PID=$!
WAITING=false
for _ in $(seq 1 80); do
  n="$(psql -Atq -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND state='active' AND wait_event_type='Lock' AND query LIKE '%hc_gate_race.disable_supplier%';")"
  if [[ "$n" -ge 1 ]]; then WAITING=true; break; fi
  sleep 0.1
done
if [[ "$WAITING" != true ]]; then echo "disable did not wait for in-flight checkout"; cat /tmp/hc-gate-disable-after.log; kill "$CHECKOUT_PID" 2>/dev/null || true; exit 1; fi
wait "$CHECKOUT_PID"
wait "$DISABLE_PID"
grep -Eq '^t
[[ "$(psql -Atq -c "SELECT enabled FROM hc_gate_race.purchase_controls WHERE scope='supplier' AND scope_key='homscard';")" == "f" ]]

# Case 2: restore the test switch, then let disable acquire FOR UPDATE first.
# Checkout queues behind it and must observe the committed disabled value.
psql -v ON_ERROR_STOP=1 -c "UPDATE hc_gate_race.purchase_controls SET enabled=true WHERE scope='supplier' AND scope_key='homscard';" >/dev/null
psql -v ON_ERROR_STOP=1 -c "SELECT hc_gate_race.disable_supplier(2);" >/tmp/hc-gate-disable-first.log 2>&1 &
DISABLE2_PID=$!
READY=false
for _ in $(seq 1 80); do
  n="$(psql -Atq -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND state='active' AND wait_event='PgSleep' AND query LIKE '%hc_gate_race.disable_supplier%';")"
  if [[ "$n" -ge 1 ]]; then READY=true; break; fi
  sleep 0.1
done
if [[ "$READY" != true ]]; then echo "disable did not acquire exclusive gate lock"; cat /tmp/hc-gate-disable-first.log; exit 1; fi
psql -v ON_ERROR_STOP=1 -c "SELECT hc_gate_race.checkout_authorize(0);" >/tmp/hc-gate-checkout-after.log 2>&1 &
CHECKOUT2_PID=$!
WAITING=false
for _ in $(seq 1 80); do
  n="$(psql -Atq -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND state='active' AND wait_event_type='Lock' AND query LIKE '%hc_gate_race.checkout_authorize%';")"
  if [[ "$n" -ge 1 ]]; then WAITING=true; break; fi
  sleep 0.1
done
if [[ "$WAITING" != true ]]; then echo "checkout did not queue behind disable"; cat /tmp/hc-gate-checkout-after.log; kill "$DISABLE2_PID" 2>/dev/null || true; exit 1; fi
wait "$DISABLE2_PID"
wait "$CHECKOUT2_PID"
grep -Eq '^f
[[ "$(psql -Atq -c "SELECT enabled FROM hc_gate_race.purchase_controls WHERE scope='supplier' AND scope_key='homscard';")" == "f" ]]

echo "HomsCard purchase-control lock contract: PASS (checkout-first completes before disable; disable-first blocks and rejects later checkout)"
 /tmp/hc-gate-checkout-first.log
[[ "$(psql -Atq -c "SELECT enabled FROM hc_gate_race.purchase_controls WHERE scope='supplier' AND scope_key='homscard';")" == "f" ]]

# Case 2: restore the test switch, then let disable acquire FOR UPDATE first.
# Checkout queues behind it and must observe the committed disabled value.
psql -v ON_ERROR_STOP=1 -c "UPDATE hc_gate_race.purchase_controls SET enabled=true WHERE scope='supplier' AND scope_key='homscard';" >/dev/null
psql -v ON_ERROR_STOP=1 -c "SELECT hc_gate_race.disable_supplier(2);" >/tmp/hc-gate-disable-first.log 2>&1 &
DISABLE2_PID=$!
READY=false
for _ in $(seq 1 80); do
  n="$(psql -Atq -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND state='active' AND wait_event='PgSleep' AND query LIKE '%hc_gate_race.disable_supplier%';")"
  if [[ "$n" -ge 1 ]]; then READY=true; break; fi
  sleep 0.1
done
if [[ "$READY" != true ]]; then echo "disable did not acquire exclusive gate lock"; cat /tmp/hc-gate-disable-first.log; exit 1; fi
psql -v ON_ERROR_STOP=1 -c "SELECT hc_gate_race.checkout_authorize(0);" >/tmp/hc-gate-checkout-after.log 2>&1 &
CHECKOUT2_PID=$!
WAITING=false
for _ in $(seq 1 80); do
  n="$(psql -Atq -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND state='active' AND wait_event_type='Lock' AND query LIKE '%hc_gate_race.checkout_authorize%';")"
  if [[ "$n" -ge 1 ]]; then WAITING=true; break; fi
  sleep 0.1
done
if [[ "$WAITING" != true ]]; then echo "checkout did not queue behind disable"; cat /tmp/hc-gate-checkout-after.log; kill "$DISABLE2_PID" 2>/dev/null || true; exit 1; fi
wait "$DISABLE2_PID"
wait "$CHECKOUT2_PID"
grep -Eq 'f' /tmp/hc-gate-checkout-after.log
[[ "$(psql -Atq -c "SELECT enabled FROM hc_gate_race.purchase_controls WHERE scope='supplier' AND scope_key='homscard';")" == "f" ]]

echo "HomsCard purchase-control lock contract: PASS (checkout-first completes before disable; disable-first blocks and rejects later checkout)"
 /tmp/hc-gate-checkout-after.log
[[ "$(psql -Atq -c "SELECT enabled FROM hc_gate_race.purchase_controls WHERE scope='supplier' AND scope_key='homscard';")" == "f" ]]

echo "HomsCard purchase-control lock contract: PASS (checkout-first completes before disable; disable-first blocks and rejects later checkout)"
 /tmp/hc-gate-checkout-first.log
[[ "$(psql -Atq -c "SELECT enabled FROM hc_gate_race.purchase_controls WHERE scope='supplier' AND scope_key='homscard';")" == "f" ]]

# Case 2: restore the test switch, then let disable acquire FOR UPDATE first.
# Checkout queues behind it and must observe the committed disabled value.
psql -v ON_ERROR_STOP=1 -c "UPDATE hc_gate_race.purchase_controls SET enabled=true WHERE scope='supplier' AND scope_key='homscard';" >/dev/null
psql -v ON_ERROR_STOP=1 -c "SELECT hc_gate_race.disable_supplier(2);" >/tmp/hc-gate-disable-first.log 2>&1 &
DISABLE2_PID=$!
READY=false
for _ in $(seq 1 80); do
  n="$(psql -Atq -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND state='active' AND wait_event='PgSleep' AND query LIKE '%hc_gate_race.disable_supplier%';")"
  if [[ "$n" -ge 1 ]]; then READY=true; break; fi
  sleep 0.1
done
if [[ "$READY" != true ]]; then echo "disable did not acquire exclusive gate lock"; cat /tmp/hc-gate-disable-first.log; exit 1; fi
psql -v ON_ERROR_STOP=1 -c "SELECT hc_gate_race.checkout_authorize(0);" >/tmp/hc-gate-checkout-after.log 2>&1 &
CHECKOUT2_PID=$!
WAITING=false
for _ in $(seq 1 80); do
  n="$(psql -Atq -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND state='active' AND wait_event_type='Lock' AND query LIKE '%hc_gate_race.checkout_authorize%';")"
  if [[ "$n" -ge 1 ]]; then WAITING=true; break; fi
  sleep 0.1
done
if [[ "$WAITING" != true ]]; then echo "checkout did not queue behind disable"; cat /tmp/hc-gate-checkout-after.log; kill "$DISABLE2_PID" 2>/dev/null || true; exit 1; fi
wait "$DISABLE2_PID"
wait "$CHECKOUT2_PID"
grep -Eq 'f' /tmp/hc-gate-checkout-after.log
[[ "$(psql -Atq -c "SELECT enabled FROM hc_gate_race.purchase_controls WHERE scope='supplier' AND scope_key='homscard';")" == "f" ]]

echo "HomsCard purchase-control lock contract: PASS (checkout-first completes before disable; disable-first blocks and rejects later checkout)"
