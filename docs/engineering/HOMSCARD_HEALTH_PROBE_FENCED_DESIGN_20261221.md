# HomsCard independent fenced health-probe design

**Status:** design proposal only — not implemented, not deployed, not approved for production  
**Related:** PR #797 (Draft; keep open and unmerged)  
**Scope:** read-only supplier profile health probe; no catalog, order, checkout, wallet, refund, settlement, or pricing work

## 1. Decision

Keep the balance poll and checkout health signal independent.

- The balance poll owns balance snapshots, its own claim token, Retry-After, and poll audit events. It must never update `connection_status` or `last_health_check_at`.
- The health probe owns checkout connectivity evidence, its own claim token and lease, and the health event/state transition.
- The two workers must never share claim tokens or call each other's result RPCs.
- The existing checkout gate remains unchanged: `connection_status='ready'`, a successful health event and health timestamp within the existing ten-minute window, plus the existing fresh-balance and per-order sufficiency rules.
- No readiness shortcut may use a balance snapshot as a substitute for health evidence.

## 2. Why a separate fenced workflow is required

The existing `baran_supplier_record_health_check(uuid,boolean,integer,text)` locks and updates the supplier config row, health timestamp, connection status, error text, health event, and transition notifications. It has no poll claim-token argument. Calling it from a worker after its lease expires would allow an old request to overwrite a newer health result.

The scheduled balance poll's atomic success/failure contract is separately fenced and intentionally does not call the shared health RPC. That boundary must remain intact.

The existing interactive connector's health-then-balance sequence is not a safe template for a scheduled worker: it invokes the unfenced health RPC, and its rate-limit handling treats HTTP 429 as healthy. The new workflow must define explicit outcomes rather than copy this behavior.

## 3. Proposed state and RPC contract (names illustrative)

Do not author production migrations or select final column names/types until the complete production bootstrap schema and dependent objects have been reconciled.

Add dedicated health-probe state, separate from every `balance_poll_*` field:
- `health_probe_enabled` — explicit opt-in, default false;
- `health_probe_last_attempt_at`;
- `health_probe_lease_expires_at`;
- `health_probe_claim_token` — cryptographically random, one-use fencing token;
- `health_probe_retry_after_until` — bounded upstream backoff.

Prefer adding these fields to the existing private supplier config row only after schema review. Do not expose private schema through PostgREST. The effective latest HomsCard config row must be selected consistently with the existing supplier configuration contract.

Candidate service-role-only RPCs:
1. `baran_homscard_health_probe_claim()` — atomically check supplier active, integration enabled, explicit probe-enabled flag, retry window, and active lease; issue a new token and bounded lease. It must not depend on `execution_enabled` and must not modify health state merely by claiming.
2. `baran_homscard_health_probe_commit(p_supplier_id, p_claim_token, p_outcome, p_http_status, p_error_code, p_retry_after_seconds)` — lock the config row, verify exact current token and unexpired lease, validate the outcome, then atomically record only the allowed health result/event and release the lease. A stale/missing/expired token must raise/reject without changing any state.
3. No RPC may accept arbitrary free-form error text from the worker. Use bounded enumerated error codes and server-generated/sanitized messages/details.

All functions must be SECURITY DEFINER with an empty/strict search_path and EXECUTE revoked from PUBLIC, anon, and authenticated; only service_role may execute. Verify owner, grants, function signatures, and RLS in disposable PostgreSQL before any staging proposal.

## 4. Probe request

- The worker may issue only an authenticated HTTPS GET to the configured HomsCard profile/health path. It must validate host, port, path, redirect policy, timeout, response byte limit, and secret-header construction before network access.
- It must never call `order.php`, `check.php`, catalog mutation endpoints, or any purchase/dispatch interface.
- Do not log credentials, authorization headers, raw response bodies, or secret values.
- Validate a bounded JSON response and the supplier's explicit success status. Do not record a health success merely because the HTTP status is 2xx if the body says the profile/API operation failed.
- The worker must not read or persist a balance snapshot. Balance polling remains the sole owner of balance snapshot writes.

## 5. Outcome classification

Use a closed set of outcomes; do not infer them from arbitrary strings.

| Outcome | Meaning | Health-state effect |
|---|---|---|
| `healthy` | Current claim; HTTP 2xx; valid JSON; explicit supplier profile success | Set ready, update successful health timestamp, clear transport error, write successful health event |
| `upstream_unavailable` | Current claim; timeout/DNS/TLS/connect failure or upstream 5xx | Set offline, update health-attempt evidence, write failed health event |
| `upstream_rejected` | Current claim; supplier returns authentication/authorization rejection or invalid profile status/payload | Set offline (API unusable for checkout), write failed health event |
| `rate_limited` | Current claim; HTTP 429 | Do not mark offline and do not refresh successful-health timestamp; set bounded Retry-After and write a warning/error diagnostic event that does not count as successful health |
| `local_error` | Missing local secret/config, invalid local URL/path, request-construction failure | Do not change connection status or successful-health timestamp; record a separately classified diagnostic only if the schema/event contract safely supports it |
| `persistence_error` | Database/RPC unavailable or transaction failed | No health-state write is claimed; log a persistence failure outside the health result transaction |
| `stale_claim` | Token missing, mismatched, or lease expired | Reject with zero state changes |

The exact status/event mapping must be checked against the live event constraint and current low-balance behavior before SQL is authored. In particular:
- HTTP 429 is not proof of a healthy checkout API response; it must not refresh the ten-minute success window.
- Local configuration failures, persistence failures, and stale claims must never mark the supplier offline.
- Do not let a successful health result erase a low-balance warning. The existing balance RPC owns low-balance warning precedence; health success must clear only a health-specific error field or use a reviewed conditional rule that preserves the low-balance warning.
- Do not change the low-balance-alert-not-block policy. An affordable order may remain eligible when balance status is low, subject to existing per-order sufficiency checks.

## 6. Locking and stale-worker protection

Every claim and result transaction must use one documented lock order:
1. lock the effective HomsCard supplier config row;
2. validate/update only the health-probe claim fields on that row;
3. write the health event and transition notification in the same transaction.

The result RPC must re-check token equality and `lease_expires_at > clock_timestamp()` under the row lock immediately before any health/event/notification write. A worker that finishes after lease expiry must not write, even if no replacement worker has yet claimed. If a replacement claim exists, the old token must also fail equality.

Balance-poll claim/success/failure functions retain their existing token checks. No health-probe function may clear or overwrite balance-poll claim state, and vice versa.

## 7. Required disposable tests before staging

1. Claim issues unique unpredictable token and bounded lease; second concurrent claim is skipped.
2. Expired lease can be reclaimed with a different token.
3. Old worker success after lease expiry is rejected with no health/event/notification write.
4. Old worker failure after a newer claim is rejected with no state changes.
5. Current healthy result updates readiness and writes exactly one successful health event.
6. 5xx/timeout and supplier auth/payload rejection follow their documented failure outcomes.
7. HTTP 429 preserves current ready/offline state, does not refresh successful health timestamp, and applies bounded Retry-After.
8. Local config/secret errors do not mark offline.
9. Database persistence failure does not get reclassified as upstream failure.
10. Health success does not erase a low-balance warning or alter balance snapshots.
11. Health probe does not alter execution_enabled, purchase controls, product mappings, catalog, orders, wallets, refunds, settlement, prices, or margins.
12. Service-role-only ACL, SECURITY DEFINER/search_path, RLS, event constraint, and notification behavior pass exact-source PostgreSQL verification.
13. Parallel balance-poll and health-probe claims/results do not deadlock and cannot clear each other's claim state.

## 8. Activation sequence and current blockers

- Keep the proposed probe disabled by default; no cron job is created or activated as part of this design.
- First reconcile the full production schema and migration ledger. The existing `Baran-Restore-Test` is not a matching baseline and must not be used.
- Rehearse SQL and worker tests in disposable GitHub Actions PostgreSQL first. This does not substitute for matching Supabase staging.
- If matching Supabase staging incurs any cost, obtain explicit owner approval before provisioning.
- Deploy/activate nothing until the matching staging rehearsal, ACL review, real mobile admin smoke, and explicit owner approval are complete.
- Do not manually edit health timestamps, invoke the unfenced shared health RPC from the scheduled worker, weaken the ten-minute gate, or send a supplier request merely to refresh evidence.

## 9. Safety boundary

This document is design-only. It changes no production code, SQL, database record, Edge Function, cron schedule, supplier configuration, health state, balance snapshot, checkout path, wallet, order, refund, settlement, product price, or margin. No supplier request was sent.
