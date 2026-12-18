#!/usr/bin/env bash
set -euo pipefail

USER_ID="00000000-0000-0000-0000-000000000002"
EARNING_ID="10000000-0000-0000-0000-000000000002"

psql -v ON_ERROR_STOP=1 -c "
insert into baran_club_recovery_contract.accounts(user_id,available_points)
values('\${USER_ID}',100)
on conflict(user_id) do update set available_points=100,recovery_due_points=0;
insert into baran_club_recovery_contract.earnings(id,user_id,points)
values('\${EARNING_ID}','\${USER_ID}',100)
on conflict(id) do nothing;
"

# Session A owns the member lock while Session B races the same idempotency key.
psql -v ON_ERROR_STOP=1 -c "
begin;
select user_id from baran_club_recovery_contract.accounts where user_id='\${USER_ID}' for update;
select pg_sleep(1);
select baran_club_recovery_contract.reverse_earning(
 '\${USER_ID}','\${EARNING_ID}','refund:concurrent-same-key',100);
commit;
" >/tmp/baran-club-recovery-a.log 2>&1 &
PID_A=$!

sleep 0.2
psql -v ON_ERROR_STOP=1 -c "
select baran_club_recovery_contract.reverse_earning(
 '\${USER_ID}','\${EARNING_ID}','refund:concurrent-same-key',100);
" >/tmp/baran-club-recovery-b.log 2>&1

wait "$PID_A"

RESULT="$(psql -Atq -v ON_ERROR_STOP=1 -c "
select available_points::text || '|' || recovery_due_points::text || '|' ||
       (select count(*) from baran_club_recovery_contract.events
         where event_key='refund:concurrent-same-key')::text
from baran_club_recovery_contract.accounts where user_id='\${USER_ID}';
")"

if [[ "$RESULT" != "0.000000|0.000000|1" ]]; then
  echo "FAIL: concurrent duplicate reversal projection: $RESULT"
  cat /tmp/baran-club-recovery-a.log /tmp/baran-club-recovery-b.log
  exit 1
fi

echo "BARAN CLUB concurrent recovery-due idempotency: PASS"
