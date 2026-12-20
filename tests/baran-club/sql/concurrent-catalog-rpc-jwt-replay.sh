#!/usr/bin/env bash
set -euo pipefail

ACTOR='11111111-1111-4111-8111-111111111111'
REQUEST='ffffffff-ffff-4fff-8fff-ffffffffffff'
PAYLOAD='{"scope":"product","scope_key":"12345","enabled":false,"reason":"concurrent request replay"}'
LOCK_KEY="${ACTOR}:${REQUEST}"

PGAPPNAME=baran-club-idempotency-a psql -X -A -t -v ON_ERROR_STOP=1 > /tmp/baran-club-idempotency-a.log 2>&1 <<SQL &
BEGIN;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','${ACTOR}',false);
SELECT pg_advisory_xact_lock(hashtextextended('${LOCK_KEY}',0));
SELECT pg_sleep(1);
SELECT cm_security.catalog_control_mutation('${REQUEST}','${PAYLOAD}'::jsonb,false);
COMMIT;
SQL
PID_A=$!

READY=false
for _ in $(seq 1 50); do
  ACTIVE="$(psql -X -A -t -v ON_ERROR_STOP=1 -c "
    SELECT count(*) FROM pg_stat_activity
    WHERE datname=current_database()
      AND application_name='baran-club-idempotency-a'
      AND state='active' AND wait_event='PgSleep';
  ")"
  if [[ "$ACTIVE" -ge 1 ]]; then READY=true; break; fi
  sleep 0.1
done
if [[ "$READY" != true ]]; then
  echo "Session A did not reach its request-lock hold window"
  cat /tmp/baran-club-idempotency-a.log
  exit 1
fi

psql -X -A -t -v ON_ERROR_STOP=1 > /tmp/baran-club-idempotency-b.log 2>&1 <<SQL
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','${ACTOR}',false);
SELECT cm_security.catalog_control_mutation('${REQUEST}','${PAYLOAD}'::jsonb,false);
SQL

wait "$PID_A"

RESULT="$(psql -X -A -t -v ON_ERROR_STOP=1 -c "
SELECT
  (SELECT count(*)=1 FROM cm_security.mutation_receipts
   WHERE actor_id='${ACTOR}'::uuid AND request_id='${REQUEST}'::uuid)
  AND (SELECT count(*)=1 FROM cm_security.purchase_control_events
       WHERE scope='product' AND scope_key='12345' AND reason='concurrent request replay')
  AND (SELECT enabled=false FROM cm_security.purchase_controls
       WHERE scope='product' AND scope_key='12345');
")"
if [[ "$RESULT" != "t" ]]; then
  echo "JWT-bound concurrent retry did not produce exactly one event and receipt: $RESULT"
  cat /tmp/baran-club-idempotency-a.log /tmp/baran-club-idempotency-b.log
  exit 1
fi

RESULT_A="$(grep '^{' /tmp/baran-club-idempotency-a.log | tail -n 1)"
RESULT_B="$(grep '^{' /tmp/baran-club-idempotency-b.log | tail -n 1)"
if [[ -z "$RESULT_A" || "$RESULT_A" != "$RESULT_B" ]]; then
  echo "Concurrent retries did not return the same stored result"
  cat /tmp/baran-club-idempotency-a.log /tmp/baran-club-idempotency-b.log
  exit 1
fi

# Reusing the same actor/request key with a different payload must fail closed.
if psql -X -A -t -v ON_ERROR_STOP=1 > /tmp/baran-club-idempotency-conflict.log 2>&1 <<SQL
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','${ACTOR}',false);
SELECT cm_security.catalog_control_mutation('${REQUEST}','{"scope":"product","scope_key":"12345","enabled":true,"reason":"different concurrent payload"}'::jsonb,false);
SQL
then
  echo "Same request key unexpectedly accepted a different payload"
  cat /tmp/baran-club-idempotency-conflict.log
  exit 1
fi
if ! grep -q "request id payload conflict" /tmp/baran-club-idempotency-conflict.log; then
  echo "Different-payload retry failed for an unexpected reason"
  cat /tmp/baran-club-idempotency-conflict.log
  exit 1
fi

RESULT="$(psql -X -A -t -v ON_ERROR_STOP=1 -c "
  SELECT (SELECT count(*)=1 FROM cm_security.mutation_receipts
          WHERE actor_id='${ACTOR}'::uuid AND request_id='${REQUEST}'::uuid)
     AND (SELECT count(*)=1 FROM cm_security.purchase_control_events
          WHERE scope='product' AND scope_key='12345' AND reason='concurrent request replay')
     AND (SELECT enabled=false FROM cm_security.purchase_controls
          WHERE scope='product' AND scope_key='12345');
")"
if [[ "$RESULT" != "t" ]]; then
  echo "Conflicting replay altered the original mutation"
  exit 1
fi

echo "BARAN CLUB JWT-bound concurrent RPC retry: PASS (one event/receipt, identical replay, conflicting payload rejected)"
