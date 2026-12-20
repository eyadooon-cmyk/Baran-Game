#!/usr/bin/env bash
set -euo pipefail

# Clone the already bootstrapped disposable CI database so the exact production
# source and candidate bundle can be exercised without BARAN CLUB's test-only
# checkout guard or interfering with the main integration sequence.
DB="baran_homscard_exact_source"

PGDATABASE=postgres dropdb --if-exists --maintenance-db=postgres "$DB" >/dev/null 2>&1 || true
createdb --maintenance-db=postgres --template=baran_club_ci "$DB"

cleanup() {
  PGDATABASE=postgres dropdb --if-exists --maintenance-db=postgres "$DB" >/dev/null 2>&1 || true
}
trap cleanup EXIT

export PGDATABASE="$DB"

actual_db="$(psql -X -Atqc 'SELECT current_database()')"
if [[ "$actual_db" != "$DB" ]]; then
  echo "FAIL: exact-source rehearsal connected to unexpected database '$actual_db'" >&2
  exit 1
fi

# The cloned database already contains the seeded exact-Free-Fire readiness fixture.
# Do not replay its non-idempotent catalog/audit inserts; only replace the four RPC
# definitions with the exact production capture (no additional fixture rows).
psql -X -v ON_ERROR_STOP=1 -f tests/baran-club/sql/homscard-exact-production-checkout-source.integration.sql

# The source database clone may contain a stopped supplier state from earlier
# disposable tests. Re-establish readiness only in this throwaway clone.
psql -X -v ON_ERROR_STOP=1 <<SQL
UPDATE private.baran_supplier_api_configs
   SET integration_enabled=true,execution_enabled=true,connection_status='ready',
       adapter_key='homscard',api_base_url='https://api.homscard.test',
       auth_header_name='api-token',auth_secret_name='HOMSCARD_API_TOKEN',
       create_order_path='/order.php',order_status_path='/check.php',
       last_health_check_at=now(),last_balance_check_at=now(),
       last_balance=100,balance_currency='USD',low_balance_threshold=5
 WHERE supplier_id='31000000-0000-0000-0000-000000000002';
UPDATE private.baran_supplier_balance_snapshots
   SET balance=100,currency='USD',status='ok',checked_at=now(),threshold=5
 WHERE supplier_id='31000000-0000-0000-0000-000000000002';
INSERT INTO private.baran_supplier_events(supplier_id,event_type,severity,message,details,created_at)
VALUES('31000000-0000-0000-0000-000000000002','health_check','info',
  'CI exact-source clone readiness','{"http_status":200}'::jsonb,now());
UPDATE public.wallets
   SET balance_usd=100000,balance_syp=100000000
 WHERE user_id='00000000-0000-0000-0000-000000000021';
DO $wallet_ready$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.wallets
    WHERE user_id='00000000-0000-0000-0000-000000000021'
      AND balance_usd>=100000 AND balance_syp>=100000000) THEN
    RAISE EXCEPTION 'FAIL: disposable clone wallet fixture was not reset';
  END IF;
END;
$wallet_ready$;
SQL

# This helper is a deliberate lock/pause instrument only. The checkout and
# Free Fire RPC bodies above remain byte-for-byte captured production sources.
psql -X -v ON_ERROR_STOP=1 -f tests/baran-club/sql/homscard-purchase-control-locked-helper.integration.sql
REQ_INVERTED=00000000-0000-0000-0000-000000000821 REQ_ORDERED=00000000-0000-0000-0000-000000000822 bash tests/baran-club/sql/concurrent-homscard-captured-checkout-freefire-launch-rpc.sh

# Install the test-only cost-sync trigger model, then apply the candidate bundle.
psql -X -v ON_ERROR_STOP=1 -f tests/baran-club/sql/homscard-cost-sync-trigger-lock-fixture.integration.sql
psql -X --single-transaction -v ON_ERROR_STOP=1 -f supabase/migration-proposals/20261221_homscard_scoped_controls_and_lock_order_bundle.sql

REQ_INVERTED=00000000-0000-0000-0000-000000000823 REQ_ORDERED=00000000-0000-0000-0000-000000000824 bash tests/baran-club/sql/concurrent-homscard-candidate-cost-sync-checkout.sh
psql -X -v ON_ERROR_STOP=1 -f tests/baran-club/sql/homscard-exact-source-game-gate-smoke.integration.sql
REQ_ORDERED=00000000-0000-0000-0000-000000000825 REQ_BLOCKED=00000000-0000-0000-0000-000000000826 bash tests/baran-club/sql/concurrent-homscard-candidate-scoped-freefire-stop.sh

psql -X -v ON_ERROR_STOP=1 -f tests/baran-club/sql/homscard-combined-proposal-acl-verification.integration.sql
psql -X --single-transaction -v ON_ERROR_STOP=1 -f supabase/migration-proposals/20261221_homscard_scoped_controls_and_lock_order_rollback_snapshot.sql
psql -X -v ON_ERROR_STOP=1 -f tests/baran-club/sql/homscard-rollback-snapshot-verification.integration.sql

echo "PASS: exact live production HomsCard functions, candidate lock/game gates, both checkout overloads, and atomic rollback all passed in a separate disposable PostgreSQL clone."
