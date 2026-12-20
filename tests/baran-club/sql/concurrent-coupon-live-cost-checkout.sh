#!/usr/bin/env bash
set -euo pipefail

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# Session A reserves the coupon and holds the row lock until COMMIT.
psql -X -v ON_ERROR_STOP=1 >"$tmp/first.log" 2>&1 <<'SQL' &
BEGIN;
SET ROLE service_role;
SELECT baran_club_live_cost_test.create_selected_order_v2(
  '00000000-0000-0000-0000-000000000083',
  'CLUB-LIVE-OK',
  2,
  'USD',
  'PLAYER-RACE-A',
  '00000000-0000-0000-0000-000000000285',
  4.00,
  decode('f1a2b3','hex')
);
SELECT pg_sleep(2);
COMMIT;
SQL
first_pid=$!

# Session B races with a different request ID for the same owner-bound coupon.
sleep 0.25
set +e
psql -X -v ON_ERROR_STOP=1 >"$tmp/second.log" 2>&1 <<'SQL'
SET ROLE service_role;
SELECT baran_club_live_cost_test.create_selected_order_v2(
  '00000000-0000-0000-0000-000000000083',
  'CLUB-LIVE-OK',
  2,
  'USD',
  'PLAYER-RACE-B',
  '00000000-0000-0000-0000-000000000286',
  4.00,
  decode('f1a2b3','hex')
);
SQL
second_status=$?
set -e

wait "$first_pid"

if [[ "$second_status" -eq 0 ]]; then
  echo "FAIL: both concurrent checkouts reserved the same coupon"
  cat "$tmp/first.log" "$tmp/second.log"
  exit 1
fi

# Exactly one checkout, debit, paid intent, supplier attempt, and reservation event.
psql -X -v ON_ERROR_STOP=1 <<'SQL'
DO $$
DECLARE
  v_order_count integer;
  v_payment_count integer;
  v_intent_count integer;
  v_attempt_count integer;
  v_event_count integer;
  v_coupon_status text;
  v_balance numeric;
BEGIN
  SELECT count(*) INTO v_order_count
    FROM baran_club_live_cost_test.orders
   WHERE request_id IN (
     '00000000-0000-0000-0000-000000000285',
     '00000000-0000-0000-0000-000000000286'
   );
  SELECT count(*) INTO v_payment_count
    FROM baran_club_live_cost_test.wallet_transactions
   WHERE order_id IN (SELECT id FROM baran_club_live_cost_test.orders
     WHERE request_id IN (
       '00000000-0000-0000-0000-000000000285',
       '00000000-0000-0000-0000-000000000286'
     ));
  SELECT count(*) INTO v_intent_count
    FROM baran_club_live_cost_test.payment_intents
   WHERE order_id IN (SELECT id FROM baran_club_live_cost_test.orders
     WHERE request_id IN (
       '00000000-0000-0000-0000-000000000285',
       '00000000-0000-0000-0000-000000000286'
     ));
  SELECT count(*) INTO v_attempt_count
    FROM baran_club_live_cost_test.supplier_attempts
   WHERE order_id IN (SELECT id FROM baran_club_live_cost_test.orders
     WHERE request_id IN (
       '00000000-0000-0000-0000-000000000285',
       '00000000-0000-0000-0000-000000000286'
     ));
  SELECT count(*) INTO v_event_count
    FROM baran_club_live_cost_test.coupon_events
   WHERE event_key IN (
     'coupon-reserve:00000000-0000-0000-0000-000000000285',
     'coupon-reserve:00000000-0000-0000-0000-000000000286'
   );
  SELECT status INTO v_coupon_status FROM baran_club_live_cost_test.coupons
   WHERE id='00000000-0000-0000-0000-000000000183';
  SELECT balance_usd INTO v_balance FROM baran_club_live_cost_test.wallets
   WHERE user_id='00000000-0000-0000-0000-000000000083';

  IF v_order_count<>1 OR v_payment_count<>1 OR v_intent_count<>1
     OR v_attempt_count<>1 OR v_event_count<>1
     OR v_coupon_status<>'reserved' OR v_balance<>41.40 THEN
    RAISE EXCEPTION
      'FAIL: concurrent coupon checkout was not single-winner (orders %, payments %, intents %, attempts %, events %, coupon %, balance %)',
      v_order_count,v_payment_count,v_intent_count,v_attempt_count,v_event_count,
      v_coupon_status,v_balance;
  END IF;
END;
$$;
SELECT 'BARAN CLUB concurrent live-cost coupon checkout: exactly one winner — PASS' AS result;
SQL
