#!/usr/bin/env bash
set -euo pipefail
ACTOR='catalog-ci-admin'
REQUEST='7c5e1f2a-0d14-4f12-8d7a-0c1a8b7e5d91'
PRODUCT='catalog-concurrent-product'
psql -v ON_ERROR_STOP=1 -c "select cm_concurrency.mutate('${ACTOR}','${REQUEST}','${PRODUCT}','Concurrent Name',1.0);" > /tmp/baran-catalog-mutation-a.log 2>&1 &
PID_A=$!

# Do not rely on a fixed startup sleep: wait until session A is inside pg_sleep
# while holding the transaction advisory lock, then start session B.
LOCK_HOLDER_READY=false
for _ in $(seq 1 50); do
  ACTIVE="$(psql -Atq -v ON_ERROR_STOP=1 -c "
    select count(*) from pg_stat_activity
    where datname=current_database() and state='active'
      and wait_event='PgSleep' and query like '%cm_concurrency.mutate%';
  ")"
  if [[ "$ACTIVE" -ge 1 ]]; then
    LOCK_HOLDER_READY=true
    break
  fi
  sleep 0.1
done
if [[ "$LOCK_HOLDER_READY" != true ]]; then
  echo "Session A never reached the deliberate lock-holding window"
  cat /tmp/baran-catalog-mutation-a.log
  exit 1
fi

psql -v ON_ERROR_STOP=1 -c "select cm_concurrency.mutate('${ACTOR}','${REQUEST}','${PRODUCT}','Concurrent Name',0);" > /tmp/baran-catalog-mutation-b.log 2>&1 &
PID_B=$!
wait "$PID_A"
wait "$PID_B"

RESULT="$(psql -Atq -v ON_ERROR_STOP=1 -c "
select (select count(*)=1 from cm_concurrency.products where id='${PRODUCT}' and name='Concurrent Name')
 and (select count(*)=1 from cm_concurrency.receipts where actor='${ACTOR}' and request_id='${REQUEST}')
 and (select count(*)=1 from cm_concurrency.audit where actor='${ACTOR}' and request_id='${REQUEST}');
")"
if [[ "$RESULT" != "t" ]]; then
 echo "Concurrent catalog mutation idempotency failed: $RESULT"
 cat /tmp/baran-catalog-mutation-a.log /tmp/baran-catalog-mutation-b.log
 exit 1
fi
if psql -v ON_ERROR_STOP=1 -c "select cm_concurrency.mutate('${ACTOR}','${REQUEST}','${PRODUCT}','Different Name',0);" >/tmp/baran-catalog-mutation-conflict.log 2>&1; then
 echo "Expected idempotency payload conflict, but call succeeded"
 cat /tmp/baran-catalog-mutation-conflict.log
 exit 1
fi
echo "BARAN catalog mutation concurrency: PASS (session B started while session A held the request lock; one product, one audit, one receipt)"
