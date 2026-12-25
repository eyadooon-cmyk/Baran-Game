#!/usr/bin/env bash
set -euo pipefail

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

psql -X -v ON_ERROR_STOP=1 -f tests/baran-club/sql/membership-profit-ledger-concurrency.fixture.sql

# Session A owns the per-order lock, then writes the initial realization.
psql -X -v ON_ERROR_STOP=1 >"$tmp/a.log" 2>&1 <<'SQL' &
BEGIN;
SELECT order_id FROM baran_club_membership_race.order_guard
 WHERE order_id='same-order' FOR UPDATE;
SELECT pg_sleep(1);
SELECT baran_club_membership_race.append_event(
 'same-order','policy-v1','initial-a','payload-a');
COMMIT;
SQL
pid_a=$!

# Session B races with a different idempotency key for the same order/policy.
sleep 0.2
if psql -X -v ON_ERROR_STOP=1 >"$tmp/b.log" 2>&1 <<'SQL'
SELECT baran_club_membership_race.append_event(
 'same-order','policy-v1','initial-b','payload-b');
SQL
then
  echo "FAIL: concurrent duplicate initial event was accepted"
  cat "$tmp/a.log" "$tmp/b.log"
  exit 1
fi

wait "$pid_a"
if ! grep -q "duplicate initial event for order and policy" "$tmp/b.log"; then
  echo "FAIL: concurrent duplicate rejected for an unexpected reason"
  cat "$tmp/a.log" "$tmp/b.log"
  exit 1
fi

result="$(psql -X -Atq -v ON_ERROR_STOP=1 -c \
 "SELECT count(*)::text FROM baran_club_membership_race.events WHERE order_id='same-order' AND policy_version='policy-v1';")"
if [[ "$result" != "1" ]]; then
  echo "FAIL: expected exactly one initial event, found $result"
  cat "$tmp/a.log" "$tmp/b.log"
  exit 1
fi

echo "BARAN CLUB concurrent initial-event idempotency: PASS"
