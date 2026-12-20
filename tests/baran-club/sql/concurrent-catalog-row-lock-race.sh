#!/usr/bin/env bash
set -euo pipefail

wait_for_sleep_holder() {
  local found=false
  for _ in $(seq 1 80); do
    local n
    n="$(psql -Atq -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND state='active' AND wait_event='PgSleep' AND query LIKE '%cm_lock_race.%';")"
    if [[ "$n" -ge 1 ]]; then found=true; break; fi
    sleep 0.1
  done
  [[ "$found" == true ]] || { echo "first session did not reach lock-holding sleep"; exit 1; }
}

run_order() {
  local label="$1" first_sql="$2" second_sql="$3" expected="$4"
  psql -v ON_ERROR_STOP=1 -c "$first_sql" >"/tmp/baran-lock-${label}-a.log" 2>&1 &
  local pid_a=$!
  wait_for_sleep_holder
  psql -v ON_ERROR_STOP=1 -c "$second_sql" >"/tmp/baran-lock-${label}-b.log" 2>&1 &
  local pid_b=$!
  wait "$pid_a"
  wait "$pid_b"
  local actual
  actual="$(psql -Atq -v ON_ERROR_STOP=1 -c "SELECT p.active::text || ':' || p.visible::text || ':' || c.purchase_allowed::text || ':' || p.fulfillment_class FROM cm_lock_race.products p JOIN cm_lock_race.controls c ON c.scope='product' AND c.scope_key='SKU-P1' WHERE p.id='p1';")"
  if [[ "$actual" != "$expected" ]]; then
    echo "$label: expected $expected but got $actual"
    cat "/tmp/baran-lock-${label}-a.log" "/tmp/baran-lock-${label}-b.log"
    exit 1
  fi
}

# Visibility is presentation-only and must not demote an otherwise eligible product.
psql -v ON_ERROR_STOP=1 -c "UPDATE cm_lock_race.products SET visible=false WHERE id='p1'; SELECT cm_lock_race.refresh('p1');" >/dev/null
visibility_class="$(psql -Atq -v ON_ERROR_STOP=1 -c "SELECT fulfillment_class FROM cm_lock_race.products WHERE id='p1';")"
[[ "$visibility_class" == "automatic_supplier" ]] || { echo "visibility-only change incorrectly demoted product: $visibility_class"; exit 1; }
psql -v ON_ERROR_STOP=1 -c "UPDATE cm_lock_race.products SET visible=true WHERE id='p1';" >/dev/null

# Disable owns the product lock first; later activation is the final serialized action.
run_order "disable-then-activate" \
  "SELECT cm_lock_race.disable_purchase('p1',1.0);" \
  "SELECT cm_lock_race.activate('p1',0);" \
  "true:true:true:automatic_supplier"

# Reset baseline. Activation owns the lock first; later disable must win and demote.
psql -v ON_ERROR_STOP=1 -c "UPDATE cm_lock_race.products SET active=true,visible=true,fulfillment_class='automatic_supplier' WHERE id='p1'; UPDATE cm_lock_race.controls SET purchase_allowed=true WHERE scope='product' AND scope_key='SKU-P1';" >/dev/null
run_order "activate-then-disable" \
  "SELECT cm_lock_race.activate('p1',1.0);" \
  "SELECT cm_lock_race.disable_purchase('p1',0);" \
  "true:false:false:review_required"

echo "BARAN catalog row-lock race: PASS (both operation orders serialize; last lock holder's committed intent determines final state)"
