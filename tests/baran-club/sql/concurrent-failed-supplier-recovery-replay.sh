#!/usr/bin/env bash
set -euo pipefail

order_id="b2900000-0000-4000-8000-000000000199"
supplier_uuid="b3900000-0000-4000-8000-000000000199"

psql -v ON_ERROR_STOP=1 -c "
  INSERT INTO baran_failed_supplier_recovery_contract.attempts
    (order_id,supplier_id,supplier_order_uuid,provider_order_id,attempted_price_usd,outcome)
  VALUES ('$order_id','HOMSCARD','$supplier_uuid','HC-CONCURRENT-199',5.12500000,'cancelled');
"

query="SELECT baran_failed_supplier_recovery_contract.record_recovery(
 '$order_id','$supplier_uuid','HC-CONCURRENT-199',
 'homs-event-concurrent-199','idem-concurrent-199','check_cancelled',
 5.12500000,'USD',true,'confirmed_final');"

psql -v ON_ERROR_STOP=1 -Atc "$query" >/tmp/baran-failed-recovery-a.log 2>&1 &
pid_a=$!
psql -v ON_ERROR_STOP=1 -Atc "$query" >/tmp/baran-failed-recovery-b.log 2>&1 &
pid_b=$!
wait "$pid_a"
wait "$pid_b"

id_a="$(tr -d '[:space:]' </tmp/baran-failed-recovery-a.log)"
id_b="$(tr -d '[:space:]' </tmp/baran-failed-recovery-b.log)"
if [[ -z "$id_a" || "$id_a" != "$id_b" ]]; then
  cat /tmp/baran-failed-recovery-a.log /tmp/baran-failed-recovery-b.log
  echo "FAIL concurrent exact replay did not return the same event id"
  exit 1
fi

actual="$(psql -v ON_ERROR_STOP=1 -Atc "
  SELECT count(*)::text || '|' ||
         count(DISTINCT provider_event_id)::text || '|' ||
         count(DISTINCT idempotency_key)::text
    FROM baran_failed_supplier_recovery_contract.recovery_events
   WHERE order_id='$order_id';
")"
if [[ "$actual" != "1|1|1" ]]; then
  echo "FAIL concurrent replay created duplicate evidence: $actual"
  exit 1
fi

echo "BARAN concurrent failed-supplier recovery replay: PASS (same event returned; one immutable row; isolated model only)"
