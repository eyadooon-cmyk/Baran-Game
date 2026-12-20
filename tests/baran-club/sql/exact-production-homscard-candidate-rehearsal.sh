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

# The cloned database already contains the seeded exact-Free-Fire readiness fixture.
# Do not replay its non-idempotent catalog/audit inserts; only replace the four RPC
# definitions with the exact production capture (no additional fixture rows).
psql -X -v ON_ERROR_STOP=1 -f tests/baran-club/sql/homscard-exact-production-checkout-source.integration.sql

# This helper is a deliberate lock/pause instrument only. The checkout and
# Free Fire RPC bodies above remain byte-for-byte captured production sources.
psql -X -v ON_ERROR_STOP=1 -f tests/baran-club/sql/homscard-purchase-control-locked-helper.integration.sql
bash tests/baran-club/sql/concurrent-homscard-captured-checkout-freefire-launch-rpc.sh

# Install the test-only cost-sync trigger model, then apply the candidate bundle.
psql -X -v ON_ERROR_STOP=1 -f tests/baran-club/sql/homscard-cost-sync-trigger-lock-fixture.integration.sql
psql -X --single-transaction -v ON_ERROR_STOP=1 -f supabase/migration-proposals/20261221_homscard_scoped_controls_and_lock_order_bundle.sql

bash tests/baran-club/sql/concurrent-homscard-candidate-cost-sync-checkout.sh
psql -X -v ON_ERROR_STOP=1 -f tests/baran-club/sql/homscard-game-scoped-controls-candidate.integration.sql
bash tests/baran-club/sql/concurrent-homscard-candidate-scoped-freefire-stop.sh

psql -X -v ON_ERROR_STOP=1 -f tests/baran-club/sql/homscard-combined-proposal-acl-verification.integration.sql
psql -X --single-transaction -v ON_ERROR_STOP=1 -f supabase/migration-proposals/20261221_homscard_scoped_controls_and_lock_order_rollback_snapshot.sql
psql -X -v ON_ERROR_STOP=1 -f tests/baran-club/sql/homscard-rollback-snapshot-verification.integration.sql

echo "PASS: exact live production HomsCard functions, candidate lock/game gates, both checkout overloads, and atomic rollback all passed in a separate disposable PostgreSQL clone."
