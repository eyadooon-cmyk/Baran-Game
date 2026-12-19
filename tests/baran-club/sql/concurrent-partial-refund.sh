#!/usr/bin/env bash
set -euo pipefail

order_id="a2900000-0000-4000-8000-000000000104"
user_id="a1900000-0000-4000-8000-000000000104"
payment_id="a3900000-0000-4000-8000-000000000104"
credit_a="a4900000-0000-4000-8000-000000000105"
credit_b="a4900000-0000-4000-8000-000000000106"

psql -v ON_ERROR_STOP=1 -c "
  INSERT INTO baran_refund_evidence_contract.orders
    (order_id,user_id,original_payment_id,supplier_id,supplier_order_reference,
     original_net_sale_usd,original_supplier_cost_usd,last_corrected_profit_usd)
  VALUES ('$order_id','$user_id','$payment_id','HOMSCARD','HC-CONCURRENT-104',100,70,30);
"

query_a="SELECT baran_refund_evidence_contract.record_customer_refund(
 '$order_id','$user_id','$payment_id','concurrent-wallet-event-a','concurrent-idem-a',
 '$credit_a',60,'confirmed_wallet_credit');"
query_b="SELECT baran_refund_evidence_contract.record_customer_refund(
 '$order_id','$user_id','$payment_id','concurrent-wallet-event-b','concurrent-idem-b',
 '$credit_b',60,'confirmed_wallet_credit');"

set +e
psql -v ON_ERROR_STOP=1 -c "$query_a" >/tmp/baran-refund-a.log 2>&1 &
pid_a=$!
psql -v ON_ERROR_STOP=1 -c "$query_b" >/tmp/baran-refund-b.log 2>&1 &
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
  cat /tmp/baran-refund-a.log /tmp/baran-refund-b.log
  echo "FAIL expected exactly one concurrent partial refund to succeed"
  exit 1
fi

if ! grep -q "customer refund exceeds original net sale" /tmp/baran-refund-a.log /tmp/baran-refund-b.log; then
  cat /tmp/baran-refund-a.log /tmp/baran-refund-b.log
  echo "FAIL losing concurrent refund did not fail at cumulative refund cap"
  exit 1
fi

psql -v ON_ERROR_STOP=1 -Atc "
  SELECT
    (SELECT count(*) FROM baran_refund_evidence_contract.customer_refunds
      WHERE order_id='$order_id')::text || '|' ||
    (SELECT coalesce(sum(amount_usd),0) FROM baran_refund_evidence_contract.customer_refunds
      WHERE order_id='$order_id')::text || '|' ||
    (SELECT count(*) FROM baran_refund_evidence_contract.profit_corrections
      WHERE order_id='$order_id')::text || '|' ||
    (SELECT last_corrected_profit_usd FROM baran_refund_evidence_contract.orders
      WHERE order_id='$order_id')::text
" >/tmp/baran-refund-state.log

actual="$(cat /tmp/baran-refund-state.log)"
if [[ "$actual" != "1|60.000000|1|-30.000000" ]]; then
  echo "FAIL unexpected concurrent refund state: $actual"
  exit 1
fi

echo "BARAN concurrent partial refund cap: PASS (one winner, one blocked; isolated contract model only)"
