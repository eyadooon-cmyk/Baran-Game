#!/usr/bin/env bash
set -euo pipefail

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# Fixture is disposable and created only in the CI PostgreSQL service.
psql -X -v ON_ERROR_STOP=1 -f tests/baran-club/sql/realized-profit-correction-concurrency.fixture.sql

# Session A locks the order before applying one partial refund.
psql -X -v ON_ERROR_STOP=1 >"$tmp/a.log" 2>&1 <<'SQL' &
BEGIN;
SELECT order_id FROM baran_club_correction_race.orders
 WHERE order_id='order-race' FOR UPDATE;
SELECT pg_sleep(1);
SELECT baran_club_correction_race.apply('correction-race-a','refund-race-a');
COMMIT;
SQL
pid_a=$!

# Session B attempts the other partial refund while A owns the same order lock.
sleep 0.2
psql -X -v ON_ERROR_STOP=1 >"$tmp/b.log" 2>&1 <<'SQL'
SELECT baran_club_correction_race.apply('correction-race-b','refund-race-b');
SQL

wait "$pid_a"

result="$(psql -X -Atq -v ON_ERROR_STOP=1 -c "
SELECT available_points::text || '|' || recovery_due_points::text || '|' ||
 (SELECT coalesce(sum(points_reversed),0)::text FROM baran_club_correction_race.corrections) || '|' ||
 (SELECT count(*)::text FROM baran_club_correction_race.corrections)
FROM baran_club_correction_race.members WHERE user_id='member-race';
")"

if [[ "$result" != "0|90|100|2" ]]; then
  echo "FAIL: concurrent partial corrections were not serialized/capped: $result"
  cat "$tmp/a.log" "$tmp/b.log"
  exit 1
fi

echo "BARAN CLUB concurrent partial correction cap: PASS"
