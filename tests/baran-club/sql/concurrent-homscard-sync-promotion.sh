#!/usr/bin/env bash
set -euo pipefail
RUN='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
DIGEST='race-digest'
psql -v ON_ERROR_STOP=1 -c "select hc_sync_race.promote('\${RUN}','\${DIGEST}',2.0);" >/tmp/hc-sync-race-a.log 2>&1 &
PID_A=$!
LOCK_HOLDER_READY=false
for _ in $(seq 1 80); do
  ACTIVE="$(psql -Atq -v ON_ERROR_STOP=1 -c "
    select count(*) from pg_stat_activity
    where datname=current_database() and state='active'
      and wait_event='PgSleep' and query like '%hc_sync_race.promote%';
  ")"
  if [[ "$ACTIVE" -ge 1 ]]; then LOCK_HOLDER_READY=true; break; fi
  sleep 0.1
done
if [[ "$LOCK_HOLDER_READY" != true ]]; then
  echo "Session A never entered the lock-holding window"
  cat /tmp/hc-sync-race-a.log
  exit 1
fi
psql -v ON_ERROR_STOP=1 -c "select hc_sync_race.promote('\${RUN}','\${DIGEST}',0);" >/tmp/hc-sync-race-b.log 2>&1 &
PID_B=$!
wait "$PID_A"
wait "$PID_B"
RESULT="$(psql -Atq -v ON_ERROR_STOP=1 -c "
select (select count(*)=2 from hc_sync_race.cache where digest='\${DIGEST}')
 and (select count(*)=2 from hc_sync_race.mappings)
 and (select count(*)=2 from hc_sync_race.events)
 and (select count(*)=2 from hc_sync_race.evidence where run_id='\${RUN}')
 and (select count(*)=1 from hc_sync_race.receipts where run_id='\${RUN}')
 and (select status='success' from hc_sync_race.runs where run_id='\${RUN}');
")"
if [[ "$RESULT" != "t" ]]; then
 echo "Concurrent HomsCard promotion did not produce exactly one complete receipt: $RESULT"
 cat /tmp/hc-sync-race-a.log /tmp/hc-sync-race-b.log
 exit 1
fi
if psql -v ON_ERROR_STOP=1 -c "select hc_sync_race.promote('\${RUN}','different-digest',0);" >/tmp/hc-sync-race-conflict.log 2>&1; then
 echo "Expected digest conflict after receipt, but call succeeded"
 cat /tmp/hc-sync-race-conflict.log
 exit 1
fi
echo "HomsCard sync concurrency: PASS (two sessions contended on the same run lock; one complete cache/mapping/event/evidence set and one receipt)"
