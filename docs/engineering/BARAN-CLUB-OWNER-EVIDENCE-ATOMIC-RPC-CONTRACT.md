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

The current hardened implementation was deployed only to Baran-Restore-Test:

- Migration `baran_owner_evidence_owner_jwt_hardening_test_only` is applied.
- The RPC owner is `baran_owner_evidence_exec`, NOLOGIN and NOBYPASSRLS.
- Final ACL: authenticated can EXECUTE the RPC; service_role and anon cannot. The function independently requires the exact owner JWT subject and matching actor ID. Direct private-table reads remain denied.
- Edge Function `baran-owner-evidence-read-test` is ACTIVE as version 7 with `verify_jwt=true`.
- The real owner-session HTTP smoke reached version 7 and returned HTTP 200 with an empty event list for a generated nonexistent order UUID. Supabase logs recorded the fixed owner subject and version 7 deployment.
- Previous customer/admin/invalid/expired-token HTTP rejection checks were run against version 6. They are historical evidence only and do not establish those rejection cases for version 7.
- Current-head GitHub Actions passed: isolated Node and disposable PostgreSQL checks, Master Engineering Control, Full regression and syntax, real mobile browser smoke, and CodeQL.
- The manual SQL smoke script was aligned with the current owner-JWT ACL. It is rollback-only and must be run only against Baran-Restore-Test by its trusted database role.

No supplier evidence ingestion adapter exists, and the live version 7 smoke returned zero evidence rows. No production system was changed.

## 6. Remaining release gates

- Re-run customer, administrator, invalid-token, and expired-token rejection against deployed version 7 (the historical HTTP denials were against version 6).
- Trusted HomsCard ingestion adapter and linkage validation against existing supplier attempts and orders.
- Concurrent rate-limit testing against the deployed Supabase database, not only disposable PostgreSQL.
- Approved production rate thresholds and alerting.
- Approved pagination/cursor contract if more than 25 events must be read.
- Approved evidence retention, legal-hold, privacy-erasure, and dual-approved disposal policy.
- Two-person financial review path. Evidence ingestion or reading alone must never post supplier recovery or adjust profit/points.
- Separate owner authorization and review before any production migration, function, or deployment.

Until those gates are complete, this is a tested test-environment implementation, not a production feature.