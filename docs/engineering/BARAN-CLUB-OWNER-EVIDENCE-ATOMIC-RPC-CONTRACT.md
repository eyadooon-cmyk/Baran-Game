# BARAN CLUB owner evidence — atomic RPC and test implementation

**Status:** implemented and exercised only in the isolated Supabase project Baran-Restore-Test. The Edge Function prototype is deployed there as baran-owner-evidence-read-test with verify_jwt=true. No production migration, endpoint, grant, or data change is authorized or implied.

## 1. Trusted request path

1. Supabase platform JWT verification remains enabled.
2. The Edge Function extracts the bearer token and validates it through Supabase Auth auth.getUser(token).
3. It compares the returned immutable user ID to the fixed BARAN owner ID 7c6f69ed-7786-43ce-b340-78c4c1f9a4d7.
4. Only after the exact owner check does it parse the bounded request body.
5. The browser may supply only case_reference and a required canonical order_id. It cannot supply actor, role, purpose, request ID, amount, status, or a recovery conclusion.
6. The Edge Function generates crypto.randomUUID() server-side and makes exactly one read-only RPC call using the verified owner user JWT; it does not use a service-role key.
7. Evidence is returned only when the RPC confirms the audit insert committed and returns a bounded allowlisted projection.

The request is not a supplier action. It cannot call HomsCard, dispatch or finalize an order, change a wallet, post supplier recovery, change realized profit, award/reverse points, or redeem a coupon.

## 2. Database implementation in Baran-Restore-Test

The test project contains:

- private.baran_owner_supplier_evidence: append-only evidence rows.
- private.baran_owner_evidence_access_audit: append-only access events with actor, server request ID, case reference, order scope, fixed purpose, outcome, event count, and timestamp.
- private.baran_owner_evidence_rate_state: serialized per-owner rate state.
- public.baran_owner_evidence_read_gateway(uuid,text,uuid,uuid): the narrow RPC wrapper. It is executable only by authenticated, and the function itself verifies both the JWT role and JWT subject against the fixed owner ID.

The evidence table has foreign keys to public.orders and to the exact supplier-attempt tuple (attempt ID, order ID, supplier ID). The private tables have RLS enabled and forced. A dedicated baran_owner_evidence_exec role is NOLOGIN NOBYPASSRLS, owns the read gateway and has only the required table privileges. It remains subject to forced RLS policies scoped to that role. The managed test migration runner (postgres) can assume this role as a trusted database administrator; service_role, authenticated, and anon are not members and have no direct evidence, audit, or rate-state table privileges. The authenticated role can execute the RPC, but the function rejects every JWT except the exact owner subject. The private schema is not exposed through the Data API. The public wrapper has a fixed empty search path and fully qualified references.

Evidence and audit rows have update/delete rejection triggers. The rate-state row is mutable only by the narrow function owner.

## 3. Atomic transaction behavior

The RPC, in one transaction:

1. Requires the authenticated JWT role, the exact fixed owner JWT subject, and the matching fixed owner actor ID. A service-role JWT cannot invoke the function.
2. Locks the owner's rate-state row, then refreshes the clock after acquiring the lock so queued requests do not evaluate the window using stale time.
3. Applies a test-only limit of 3 allowed read attempts per 60 seconds. This is not a production policy.
4. Reads at most 25 evidence rows for the required order scope.
5. Appends one audit result: success, zero_rows, rate_limited, or failed.
6. Returns evidence only after the audit insert succeeds.

A duplicate (actor_id, request_id) is rejected by a unique constraint. A failed evidence read is caught and audited as failed. An audit insert failure aborts the whole RPC transaction, so it cannot return evidence or leave a rate-state increment behind.

## 4. Stored evidence envelope and masking

The test schema stores only allowlisted parsed fields and fingerprints:

- BARAN order ID, supplier ID, immutable supplier-attempt ID, supplier slug.
- Request method and path only; query string is forbidden.
- Response HTTP status and content type.
- Credential key fingerprint only; never the credential.
- Optional outbound request-body SHA-256 fingerprint.
- Request authentication scheme and optional HMAC-key fingerprint only; never the HMAC secret or signature secret.
- Response-signature status. HomsCard is currently marked not_documented because the provider documentation does not specify response signing.
- Provider order reference and UUID, provider event reference, documented error code, status, amount/currency/quantity/created-at when actually present and validated. Free-form provider error messages are deliberately omitted (returned as null) until a reviewed sanitizer exists. For HomsCard code 114, do not invent amount, currency, or provider transaction reference when the response does not supply them.
- SHA-256 fingerprint of the exact response bytes, server-observed receive time, and server record time.
- A bounded classification and assurance note. A cancelled status is recorded as a provider return signal, not as a posted supplier recovery.

Raw response bytes/JSON, player or delivery identifiers, customer contact data, API credentials, wallet/balance data, profit, points, and inferred recovery outcomes are not stored or returned.

The evidence table currently has no ingestion function. No HomsCard response has been ingested by this prototype. The database now enforces the evidence-to-order and evidence-to-attempt/supplier linkage. A future trusted ingestion adapter must still verify that the provider response belongs to that exact attempt, sanitize provider error messages, and append through one narrow server-only path. It must not infer positive recovery from aggregate supplier balance or undocumented response fields.

## 5. Verification completed

On the actual Baran-Restore-Test database, synthetic evidence and audit operations were run inside rollback-only transactions. Verified:

- Owner actor can read a synthetic allowlisted evidence row.
- Raw payload/player/API-token fields are not in the projection.
- Zero-row reads are audited.
- Third allowed request succeeds and the next request is rate-limited with no evidence.
- Duplicate request ID is rejected.
- Non-owner actor and wrong JWT role are rejected.
- authenticated can execute the RPC only with the exact owner JWT subject; non-owner authenticated users are rejected by the function. Direct private-table reads remain denied.
- service_role cannot directly read the evidence table.
- Evidence update and audit delete are rejected.
- Forced audit-insert failure aborts the RPC and rolls back the rate-state update.

The reproducible rollback-only smoke script is tests/baran-club/sql/owner-evidence-test-environment.smoke.sql. It now verifies orphan evidence rejection by the new foreign keys, zero-row reads, audit, ACL, rate limiting, and audit-failure rollback. A successful synthetic evidence projection and evidence append-only behavior were separately verified in earlier rollback-only transactions before the linkage foreign keys were added. The rollback-only smoke script left no synthetic test order, evidence, audit event, or rate-state row behind. After the subsequent real browser smoke test, the test database was independently verified to contain exactly one expected owner-read audit row and one owner rate-state row, with zero evidence rows; the audit/rate rows correspond to the single successful live owner read and are not synthetic fixtures.

The Edge Function is ACTIVE in Baran-Restore-Test with verify_jwt=true; request logs identify deployed version 5. The manual browser page completed a real owner-session HTTP request and received HTTP 200 with an empty event list for a generated nonexistent order ID. Supabase request logs identify the authenticated subject as the fixed owner ID. A separate invalid-JWT request received HTTP 401 with UNAUTHORIZED_INVALID_JWT_FORMAT at the platform JWT gate, before Edge Function execution (no execution ID). The page holds the token in memory only, does not use cookies or localStorage, and sends requests with credentials omitted. The test database contains one expected owner-read audit row, one rate-state row, and zero evidence rows. Earlier live smoke checks proved owner HTTP 200, customer HTTP 403, admin HTTP 403, malformed/invalid JWT HTTP 401, and expired JWT HTTP 401 in the isolated project. The current hardened JWT-bound RPC implementation has not yet been deployed or smoke-tested; those earlier results do not validate this new version.

## 6. Remaining release gates

- Admin/customer/expired-token rejection through the deployed endpoint.
- Trusted HomsCard ingestion adapter and linkage validation against existing supplier attempts and orders.
- Concurrent rate-limit testing against the deployed Supabase database, not only disposable PostgreSQL.
- Approved production rate thresholds and alerting.
- Approved pagination/cursor contract if more than 25 events must be read.
- Approved evidence retention, legal-hold, privacy-erasure, and dual-approved disposal policy.
- Two-person financial review path. Evidence ingestion or reading alone must never post supplier recovery or adjust profit/points.
- Separate owner authorization and review before any production migration, function, or deployment.

Until those gates are complete, this is a tested test-environment implementation, not a production feature.