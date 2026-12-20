#!/usr/bin/env bash
set -euo pipefail

order_id="a2900000-0000-4000-8000-000000000106"
user_id="a1900000-0000-4000-8000-000000000106"
payment_id="a3900000-0000-4000-8000-000000000106"
wallet_credit_id="a4900000-0000-4000-8000-000000000199"

# Build one confirmed refund correction and its immutable original reward snapshot.
psql -v ON_ERROR_STOP=1 -c "
  INSERT INTO baran_refund_evidence_contract.orders
    (order_id,user_id,original_payment_id,supplier_id,supplier_order_reference,
     original_net_sale_usd,original_supplier_cost_usd,last_corrected_profit_usd)
  VALUES ('$order_id','$user_id','$payment_id','HOMSCARD','HC-POINTS-CONCURRENT-106',100,70,30);
  INSERT INTO baran_refund_evidence_contract.club_accounts
    (user_id,available_points,recovery_due_points,lifetime_earned_points)
  VALUES ('$user_id',20,0,60);
  INSERT INTO baran_refund_evidence_contract.order_reward_snapshots
    (order_id,user_id,original_profit_usd,original_reward_rate,points_per_usd,
     policy_version,pre_order_tier,last_target_points,max_target_points_ever)
  VALUES ('$order_id','$user_id',30,0.02,100,'fixture-policy-v1','Silver',60,60);
  SELECT baran_refund_evidence_contract.record_customer_refund(
    '$order_id','$user_id','$payment_id','wallet-event-concurrent-106',
    'idem-refund-concurrent-106','$wallet_credit_id',15,'confirmed_wallet_credit');
"

correction_id="$(psql -v ON_ERROR_STOP=1 -Atc "
  SELECT correction_id FROM baran_refund_evidence_contract.profit_corrections
   WHERE order_id='$order_id';
")"
if [[ -z "$correction_id" ]]; then
  echo "FAIL missing synthetic profit correction"
  exit 1
fi

query="SELECT baran_refund_evidence_contract.apply_profit_correction_to_points($correction_id);"
psql -v ON_ERROR_STOP=1 -c "$query" >/tmp/baran-points-correction-a.log 2>&1 &
pid_a=$!
psql -v ON_ERROR_STOP=1 -c "$query" >/tmp/baran-points-correction-b.log 2>&1 &
pid_b=$!
wait "$pid_a"
wait "$pid_b"

# Exactly one invocation applies the reversal; the concurrent replay is idempotent.
psql -v ON_ERROR_STOP=1 -Atc "
  SELECT
    (SELECT count(*) FROM baran_refund_evidence_contract.points_correction_applications
      WHERE correction_id=$correction_id)::text || '|' ||
    (SELECT count(*) FROM baran_refund_evidence_contract.club_points_events
      WHERE event_key='correction:'||$correction_id)::text || '|' ||
    (SELECT available_points FROM baran_refund_evidence_contract.club_accounts
      WHERE user_id='$user_id')::text || '|' ||
    (SELECT recovery_due_points FROM baran_refund_evidence_contract.club_accounts
      WHERE user_id='$user_id')::text || '|' ||
    (SELECT count(*) FROM baran_refund_evidence_contract.club_recovery_due_events
      WHERE event_key='due:create:correction:'||$correction_id)::text
" >/tmp/baran-points-correction-state.log

actual="$(cat /tmp/baran-points-correction-state.log)"
if [[ "$actual" != "1|1|0.000000|10.000000|1" ]]; then
  cat /tmp/baran-points-correction-a.log /tmp/baran-points-correction-b.log
  echo "FAIL unexpected concurrent points correction state: $actual"
  exit 1
fi

echo "BARAN concurrent refund-to-points correction: PASS (one application, one replay; isolated contract model only)"
