#!/usr/bin/env bash
set -euo pipefail

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

psql -X -v ON_ERROR_STOP=1 -f tests/baran-club/sql/membership-profit-correction-concurrency.fixture.sql

# Session A locks the order and applies one partial refund.
psql -X -v ON_ERROR_STOP=1 >"$tmp/a.log" 2>&1 <<'SQL' &
BEGIN;
SELECT order_id FROM baran_club_membership_correction_race.orders
 WHERE order_id='race-order' FOR UPDATE;
SELECT pg_sleep(1);
SELECT baran_club_membership_correction_race.apply_refund('race-refund-a','correction-a');
COMMIT;
SQL
pid_a=$!

# Session B races with another partial refund; cumulative refunds exceed the sale.
sleep 0.2
if psql -X -v ON_ERROR_STOP=1 >"$tmp/b.log" 2>&1 <<'SQL'
SELECT baran_club_membership_correction_race.apply_refund('race-refund-b','correction-b');
SQL
then
  echo "FAIL: concurrent cumulative over-refund was accepted"
  cat "$tmp/a.log" "$tmp/b.log"
  exit 1
fi

wait "$pid_a"
if ! grep -q "verified customer refunds exceed original SYP sale" "$tmp/b.log"; then
  echo "FAIL: concurrent over-refund rejected for an unexpected reason"
  cat "$tmp/a.log" "$tmp/b.log"
  exit 1
fi

result="$(psql -X -Atq -v ON_ERROR_STOP=1 -c "
SELECT count(*)::text || '|' || coalesce(sum(signed_profit_syp),0)::text || '|' ||
 (SELECT count(*)::text FROM baran_club_membership_correction_race.events WHERE event_kind='verified_correction')
FROM baran_club_membership_correction_race.events WHERE order_id='race-order';
")"
if [[ "$result" != "2|3000.000000|1" ]]; then
  echo "FAIL: concurrent correction was not atomic/capped: $result"
  cat "$tmp/a.log" "$tmp/b.log"
  exit 1
fi

echo "BARAN CLUB concurrent cumulative refund cap: PASS"
