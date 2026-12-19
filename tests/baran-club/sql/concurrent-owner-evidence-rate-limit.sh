#!/usr/bin/env bash
set -euo pipefail

OWNER_ID="7c6f69ed-7786-43ce-b340-78c4c1f9a4d7"
ORDER_ID="d1000000-0000-4000-8000-000000000001"
OUT_DIR="$(mktemp -d)"
trap 'rm -rf "$OUT_DIR"' EXIT

# Reset only the disposable fixture's per-owner test window.
psql -v ON_ERROR_STOP=1 -c "UPDATE baran_atomic_evidence.rate_state SET window_started_at=clock_timestamp(), request_count=0 WHERE actor_id='7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid;"

# Eight independent sessions race for a test-only limit of three reads per window.
for i in $(seq 1 8); do
  request_id=$(printf 'e2000000-0000-4000-8000-%012d' "$i")
  (
    psql -X -A -t -v ON_ERROR_STOP=1 -c "
      SET ROLE service_role;
      SELECT set_config('request.jwt.claim.role','service_role',false);
      SELECT outcome
      FROM baran_atomic_evidence.read_owner_evidence(
        '${OWNER_ID}'::uuid,
        'CASE-CONCURRENT-${i}',
        '${ORDER_ID}'::uuid,
        '${request_id}'::uuid
      );
    " | grep -E '^(success|rate_limited)$' > "${OUT_DIR}/${i}.out"
  ) &
done
wait

success_count=0
limited_count=0
for f in "${OUT_DIR}"/*.out; do
  success_count=$((success_count + $(grep -c '^success$' "$f" || true)))
  limited_count=$((limited_count + $(grep -c '^rate_limited$' "$f" || true)))
done

if [[ "$success_count" -ne 3 || "$limited_count" -ne 5 ]]; then
  echo "FAIL concurrent rate limit: success=${success_count}, limited=${limited_count}, expected 3/5" >&2
  exit 1
fi

audit_count=$(psql -X -A -t -v ON_ERROR_STOP=1 -c "
  SELECT count(*) FROM baran_atomic_evidence.audit
  WHERE case_reference LIKE 'CASE-CONCURRENT-%';
")
if [[ "$audit_count" -ne 8 ]]; then
  echo "FAIL concurrent audit count: ${audit_count}, expected 8" >&2
  exit 1
fi

echo "PASS concurrent owner-evidence rate limit: 3 allowed, 5 limited, 8 audited"
