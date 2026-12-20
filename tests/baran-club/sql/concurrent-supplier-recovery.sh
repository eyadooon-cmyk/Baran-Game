#!/usr/bin/env bash
set -euo pipefail

order_id="a2900000-0000-4000-8000-000000000105"
user_id="a1900000-0000-4000-8000-000000000105"
payment_id="a3900000-0000-4000-8000-000000000105"

psql -v ON_ERROR_STOP=1 -c "
  INSERT INTO baran_refund_evidence_contract.orders
    (order_id,user_id,original_payment_id,supplier_id,supplier_order_reference,
     original_net_sale_usd,original_supplier_cost_usd,last_corrected_profit_usd)
  VALUES ('$order_id','$user_id','$payment_id','HOMSCARD','HC-RECOVERY-CONCURRENT-105',100,70,30);
"

query_a="SELECT baran_refund_evidence_contract.record_supplier_recovery(
 '$order_id','HOMSCARD','HC-RECOVERY-CONCURRENT-105',
 'supplier-credit-concurrent-a','supplier-idem-concurrent-a',50,
 'confirmed_supplier_credit','confirmed_final');"
query_b="SELECT baran_refund_evidence_contract.record_supplier_recovery(
 '$order_id','HOMSCARD','HC-RECOVERY-CONCURRENT-105',
 'supplier-credit-concurrent-b','supplier-idem-concurrent-b',50,
 'confirmed_supplier_credit','confirmed_final');"

set +e
psql -v ON_ERROR_STOP=1 -c "$query_a" >/tmp/baran-recovery-a.log 2>&1 &
pid_a=$!
psql -v ON_ERROR_STOP=1 -c "$query_b" >/tmp/baran-recovery-b.log 2>&1 &
pid_b=$!
wait "$pid_a"
status_a=$?
wait "$pid_b"
status_b=$?
set -e

successes=0
failures=0
[[ "$status_a" -eq 0 ]] && successes=$((successes+1)) || failures=$((failures+1))
[[ "$status_b" -eq 0 ]] && successes=$((successes+1)) || failures=$((failures+1))

if [[ "$successes" -ne 1 || "$failures" -ne 1 ]]; then
  cat /tmp/baran-recovery-a.log /tmp/baran-recovery-b.log
  echo "FAIL expected exactly one concurrent supplier recovery to succeed"
  exit 1
fi

if ! grep -q "supplier recovery exceeds original supplier cost" /tmp/baran-recovery-a.log /tmp/baran-recovery-b.log; then
  cat /tmp/baran-recovery-a.log /tmp/baran-recovery-b.log
  echo "FAIL losing concurrent recovery did not fail at original-cost cap"
  exit 1
fi

psql -v ON_ERROR_STOP=1 -Atc "
  SELECT
    (SELECT count(*) FROM baran_refund_evidence_contract.supplier_recoveries
      WHERE order_id='$order_id')::text || '|' ||
    (SELECT coalesce(sum(amount_usd),0) FROM baran_refund_evidence_contract.supplier_recoveries
      WHERE order_id='$order_id')::text || '|' ||
    (SELECT count(*) FROM baran_refund_evidence_contract.profit_corrections
      WHERE order_id='$order_id')::text || '|' ||
    (SELECT last_corrected_profit_usd FROM baran_refund_evidence_contract.orders
      WHERE order_id='$order_id')::text
" >/tmp/baran-recovery-state.log

actual="$(cat /tmp/baran-recovery-state.log)"
if [[ "$actual" != "1|50.000000|1|80.000000" ]]; then
  echo "FAIL unexpected concurrent supplier recovery state: $actual"
  exit 1
fi

echo "BARAN concurrent supplier recovery cap: PASS (one winner, one blocked; isolated contract model only)"
