#!/usr/bin/env bash
set -euo pipefail

expect_one_winner() {
  local label="$1"
  local sql_a="$2"
  local sql_b="$3"
  local log_a="/tmp/baran-${label}-a.log"
  local log_b="/tmp/baran-${label}-b.log"

  set +e
  psql -v ON_ERROR_STOP=1 -c "$sql_a" >"$log_a" 2>&1 &
  local pid_a=$!
  psql -v ON_ERROR_STOP=1 -c "$sql_b" >"$log_b" 2>&1 &
  local pid_b=$!
  wait "$pid_a"; local status_a=$?
  wait "$pid_b"; local status_b=$?
  set -e

  if [[ "$status_a" -eq 0 && "$status_b" -eq 0 ]]; then
    echo "$label: both competing writes committed; uniqueness guard failed"
    cat "$log_a" "$log_b"
    exit 1
  fi
  if [[ "$status_a" -ne 0 && "$status_b" -ne 0 ]]; then
    echo "$label: both competing writes failed; fixture/setup is invalid"
    cat "$log_a" "$log_b"
    exit 1
  fi
}

expect_one_winner "product-code" \
  "INSERT INTO cm_constraints.products(id,product_code) SELECT 'code-a','RACE-CODE' FROM (SELECT pg_sleep(0.35)) s;" \
  "INSERT INTO cm_constraints.products(id,product_code) SELECT 'code-b','RACE-CODE' FROM (SELECT pg_sleep(0.35)) s;"
CODE_COUNT="$(psql -Atq -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM cm_constraints.products WHERE product_code='RACE-CODE';")"
[[ "$CODE_COUNT" == "1" ]] || { echo "product_code race left $CODE_COUNT rows"; exit 1; }

expect_one_winner "supplier-sku" \
  "INSERT INTO cm_constraints.supplier_products(supplier_id,product_id,supplier_sku) SELECT 'supplier-a','seed-product','RACE-SKU' FROM (SELECT pg_sleep(0.35)) s;" \
  "INSERT INTO cm_constraints.supplier_products(supplier_id,product_id,supplier_sku) SELECT 'supplier-a','preferred-target','RACE-SKU' FROM (SELECT pg_sleep(0.35)) s;"
SKU_COUNT="$(psql -Atq -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM cm_constraints.supplier_products WHERE supplier_id='supplier-a' AND supplier_sku='RACE-SKU';")"
[[ "$SKU_COUNT" == "1" ]] || { echo "supplier SKU race left $SKU_COUNT rows"; exit 1; }

expect_one_winner "preferred-mapping" \
  "INSERT INTO cm_constraints.supplier_products(supplier_id,product_id,supplier_sku,preferred) SELECT 'supplier-a','preferred-target','PREF-A',true FROM (SELECT pg_sleep(0.35)) s;" \
  "INSERT INTO cm_constraints.supplier_products(supplier_id,product_id,supplier_sku,preferred) SELECT 'supplier-b','preferred-target','PREF-B',true FROM (SELECT pg_sleep(0.35)) s;"
PREFERRED_COUNT="$(psql -Atq -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM cm_constraints.supplier_products WHERE product_id='preferred-target' AND preferred;")"
[[ "$PREFERRED_COUNT" == "1" ]] || { echo "preferred mapping race left $PREFERRED_COUNT rows"; exit 1; }

echo "BARAN catalog uniqueness races: PASS (one winner each for product_code, supplier SKU, and preferred mapping)"
