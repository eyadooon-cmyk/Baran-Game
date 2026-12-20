#!/usr/bin/env bash
set -euo pipefail

REQ_FIRST="00000000-0000-0000-0000-000000000431"
REQ_SECOND="00000000-0000-0000-0000-000000000432"
USER_ID="00000000-0000-0000-0000-000000000021"
PRODUCT="HOMSCARD_TEST_ORDER"
SUPPLIER_ID="31000000-0000-0000-0000-000000000002"

wait_for_app_wait() {
  local app="$1" wait_event="$2" query_fragment="$3"
  for _ in $(seq 1 120); do
    if psql -X -Atqc "SELECT 1 FROM pg_stat_activity
      WHERE application_name='$app' AND state='active'
        AND wait_event='$wait_event' AND query LIKE '%$query_fragment%' LIMIT 1" | grep -qx 1; then
      return 0
    fi
    sleep 0.1
  done
  echo "Timed out waiting for $app / $wait_event" >&2
  return 1
}

before_usd="$(psql -X -Atqc "SELECT balance_usd FROM public.wallets WHERE user_id='$USER_ID'")"
before_syp="$(psql -X -Atqc "SELECT balance_syp FROM public.wallets WHERE user_id='$USER_ID'")"

# Case 1: the captured production checkout RPC obtains shared control locks first.
# Supplier balance is intentionally insufficient, so the isolated checkout rolls
# back before any lasting order or wallet mutation; the admin-style UPDATE must wait.
PGAPPNAME=hc-checkout-first psql -X -v ON_ERROR_STOP=1 > /tmp/hc-checkout-first.log 2>&1 <<SQL &
DO \$case1\$
DECLARE v_rejected boolean := false;
BEGIN
  PERFORM set_config('baran.test_purchase_control_pause_seconds','2',true);
  BEGIN
    PERFORM public.baran_create_homscard_selected_order(
      '$USER_ID','$PRODUCT',2,'USD','PLAYER-LOCK-FIRST','$REQ_FIRST',4.00
    );
  EXCEPTION WHEN OTHERS THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'Checkout unexpectedly succeeded with deliberately insufficient supplier balance';
  END IF;
END;
\$case1\$;
SQL
checkout_pid=$!
wait_for_app_wait "hc-checkout-first" "PgSleep" "baran_create_homscard_selected_order"

PGAPPNAME=hc-disable-after-checkout psql -X -v ON_ERROR_STOP=1 -c "
  UPDATE private.baran_purchase_controls SET enabled=false, note='isolated race test'
   WHERE scope='supplier' AND scope_key='homscard';
" > /tmp/hc-disable-after-checkout.log 2>&1 &
disable_pid=$!
wait_for_app_wait "hc-disable-after-checkout" "Lock" "UPDATE private.baran_purchase_controls"

wait "$checkout_pid"
wait "$disable_pid"

if [[ "$(psql -X -Atqc "SELECT enabled FROM private.baran_purchase_controls WHERE scope='supplier' AND scope_key='homscard'")" != "f" ]]; then
  echo "Case 1 failed: disable did not commit after checkout released its lock" >&2
  exit 1
fi
if psql -X -Atqc "SELECT 1 FROM public.orders WHERE client_request_id='$REQ_FIRST'
  UNION ALL SELECT 1 FROM public.wallet_transactions wt JOIN public.orders o ON o.id=wt.order_id
  WHERE o.client_request_id='$REQ_FIRST' LIMIT 1" | grep -qx 1; then
  echo "Case 1 failed: rejected isolated checkout left order/payment residue" >&2
  exit 1
fi
if [[ "$(psql -X -Atqc "SELECT balance_usd FROM public.wallets WHERE user_id='$USER_ID'")" != "$before_usd" ]] ||
   [[ "$(psql -X -Atqc "SELECT balance_syp FROM public.wallets WHERE user_id='$USER_ID'")" != "$before_syp" ]]; then
  echo "Case 1 failed: rejected checkout changed wallet balance" >&2
  exit 1
fi

# Case 2: admin-style disable obtains the exclusive row lock first. The exact
# captured checkout RPC must wait, then see the committed disabled value and reject.
psql -X -v ON_ERROR_STOP=1 -c "
  UPDATE private.baran_supplier_balance_snapshots SET balance=100, checked_at=now()
   WHERE supplier_id='$SUPPLIER_ID';
  UPDATE private.baran_purchase_controls SET enabled=true, note='isolated race test reset'
   WHERE scope='supplier' AND scope_key='homscard';
" >/dev/null

PGAPPNAME=hc-disable-first psql -X -v ON_ERROR_STOP=1 > /tmp/hc-disable-first.log 2>&1 <<SQL &
BEGIN;
UPDATE private.baran_purchase_controls SET enabled=false, note='isolated race test'
 WHERE scope='supplier' AND scope_key='homscard';
SELECT pg_sleep(2);
COMMIT;
SQL
disable_first_pid=$!
wait_for_app_wait "hc-disable-first" "PgSleep" "UPDATE private.baran_purchase_controls"

PGAPPNAME=hc-checkout-after-disable psql -X -v ON_ERROR_STOP=1 > /tmp/hc-checkout-after-disable.log 2>&1 <<SQL &
DO \$case2\$
DECLARE v_rejected boolean := false;
BEGIN
  BEGIN
    PERFORM public.baran_create_homscard_selected_order(
      '$USER_ID','$PRODUCT',2,'USD','PLAYER-LOCK-AFTER-DISABLE','$REQ_SECOND',4.00
    );
  EXCEPTION WHEN OTHERS THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'Checkout unexpectedly succeeded after supplier control was disabled';
  END IF;
END;
\$case2\$;
SQL
checkout_after_pid=$!
wait_for_app_wait "hc-checkout-after-disable" "Lock" "baran_create_homscard_selected_order"

wait "$disable_first_pid"
wait "$checkout_after_pid"

if [[ "$(psql -X -Atqc "SELECT enabled FROM private.baran_purchase_controls WHERE scope='supplier' AND scope_key='homscard'")" != "f" ]]; then
  echo "Case 2 failed: supplier control is not disabled" >&2
  exit 1
fi
if psql -X -Atqc "SELECT 1 FROM public.orders WHERE client_request_id IN ('$REQ_FIRST','$REQ_SECOND')
  UNION ALL SELECT 1 FROM public.wallet_transactions wt JOIN public.orders o ON o.id=wt.order_id
  WHERE o.client_request_id IN ('$REQ_FIRST','$REQ_SECOND') LIMIT 1" | grep -qx 1; then
  echo "Checkout rejection left order/payment residue" >&2
  exit 1
fi
if [[ "$(psql -X -Atqc "SELECT balance_usd FROM public.wallets WHERE user_id='$USER_ID'")" != "$before_usd" ]] ||
   [[ "$(psql -X -Atqc "SELECT balance_syp FROM public.wallets WHERE user_id='$USER_ID'")" != "$before_syp" ]]; then
  echo "Checkout rejection changed wallet balance" >&2
  exit 1
fi

echo "PASS: captured production HomsCard checkout RPC serializes with supplier-control disable; rejected requests leave no order or wallet residue."
