# BARAN CLUB owner evidence gateway — threat model and current test implementation

**Status:** implemented only in the isolated Supabase project Baran-Restore-Test. The Edge Function test slug is baran-owner-evidence-read-test, ACTIVE with verify_jwt=true. No production Edge Function, migration, grant, evidence store, or financial path has been changed.

## 1. Security objective

Permit only the verified BARAN owner to inspect a narrowly scoped failed-supplier evidence envelope. The gateway is read-only. It must never confirm supplier recovery, refund a customer, alter an order, post profit corrections, award/reverse points, redeem a coupon, or change wallet/balance data.

## 2. Trust boundaries and identity

1. Browser input is untrusted except for the bearer token validated by Supabase Auth.
2. Supabase platform JWT verification remains enabled on the test Edge Function.
3. The Edge Function validates the bearer token through auth.getUser(token).
4. It compares the returned immutable user ID to the fixed BARAN owner ID 7c6f69ed-7786-43ce-b340-78c4c1f9a4d7.
5. Only after the exact owner check does it parse the request body and call the RPC.
6. The request accepts exactly case_reference and a required canonical order_id. Actor, role, purpose, request ID, amount, status, and recovery conclusion are never accepted from the browser.
7. The Edge Function generates a fresh UUID server-side and passes the Auth-derived actor ID to one read-only RPC.

The general admin gateway proves administrator membership, not owner status. The owner check follows the established owner wallet gateway pattern: Auth getUser(token), then exact OWNER_ID comparison.

## 3. Database boundary in Baran-Restore-Test

Private tables:
- private.baran_owner_supplier_evidence (foreign keys to public.orders and the exact supplier-attempt ID/order ID/supplier ID tuple)
- private.baran_owner_evidence_access_audit
- private.baran_owner_evidence_rate_state

RPC wrapper:
- public.baran_owner_evidence_read_gateway(uuid,text,uuid,uuid)

The private tables have RLS enabled and forced. The dedicated baran_owner_evidence_exec role is NOLOGIN NOBYPASSRLS, owns the gateway, and has only the required table privileges. It remains subject to forced RLS policies scoped to that role. The managed migration runner (postgres) can assume this role as a trusted database administrator; service_role, authenticated, and anon are not members. service_role can execute the narrow RPC but has no direct evidence, audit, or rate-state table privileges. authenticated and anon cannot execute the RPC or read the private tables. The private schema is not exposed through the Data API.

The public wrapper is SECURITY DEFINER with a fixed empty search_path and fully qualified references. It requires the trusted service_role claim and exact fixed owner actor ID. Evidence and audit rows reject update/delete. The rate-state table is mutable only by the narrow function owner.

## 4. Atomic read and audit behavior

Within one database transaction, the RPC:
1. Validates trusted service role, owner actor, required order scope, case reference, and server-generated request UUID.
2. Locks the per-owner rate-state row and refreshes the clock after the lock is acquired, avoiding stale pre-lock time in queued requests.
3. Applies a test-only limit of 3 allowed read attempts per rolling 60 seconds. This is not a production policy.
4. Reads at most 25 evidence rows for the required order.
5. Appends one audit event with actor, request ID, case reference, order ID, fixed purpose, outcome, event count, and timestamp.
6. Returns evidence only after the audit insert succeeds.

A duplicate actor/request ID is rejected. Zero-row reads and rate-limited requests are audited. If evidence reading fails, the transaction records failed. If the audit insert fails, the RPC aborts; no evidence or rate-state update is returned/persisted.

## 5. Evidence projection and privacy

The test schema stores only allowlisted parsed fields and fingerprints:
- BARAN order ID, supplier ID, supplier-attempt ID, supplier slug.
- Request method/path without query string.
- Response HTTP status and content type.
- Credential key fingerprint only.
- Optional request-body SHA-256 fingerprint, request authentication scheme, and HMAC-key fingerprint only.
- Response-signature status. HomsCard is currently marked not_documented because the provider documentation reviewed does not specify response signing.
- Provider order reference/UUID, provider event reference, documented error code and bounded redacted error message, status, amount/currency/quantity/created-at only when actually present and validated.
- Exact response-byte SHA-256 fingerprint, server receive time, and server record time.
- Bounded evidence classification and assurance note.

Raw response bytes/JSON, raw headers, player/delivery identifiers, customer contact data, API credentials, HMAC secrets, wallet/balance data, profit, points, and inferred supplier recovery are not stored or returned. The provider amount/status is evidence only; it is not a financial posting. In particular, HomsCard error 114 must not be assigned an invented amount, currency, or provider transaction reference when the response does not supply them.

No HomsCard ingestion function exists yet and no supplier evidence rows have been ingested. The database foreign keys now enforce the exact order and supplier-attempt/order/supplier tuple. A future trusted ingestion adapter must still verify that the provider response belongs to that attempt and sanitize provider error messages before append. It must not infer positive recovery from aggregate supplier balance or undocumented response fields.

## 6. Resource and response limits

The deployed test Edge Function accepts only the exact branch-preview origin `https://baran-club-refund-evidence-v.baran-game.pages.dev` for the temporary manual smoke page. The production storefront origin is rejected. The preview origin is explicitly allowlisted, not wildcarded.

The deployed test Edge Function:
- accepts POST and OPTIONS only;
- rejects any supplied Origin not in the exact allowlist: https://baran-club-refund-evidence-v.baran-game.pages.dev and the temporary branch-preview origin;
- validates preflight method and allowed request headers;
- enforces a 4,096-byte streamed JSON body ceiling;
- accepts only case_reference and order_id;
- requires a bounded case reference and canonical order UUID;
- generates request ID server-side;
- requires audit_persisted=true before returning anything;
- validates every field in a new response projection;
- caps response events at 25 and uses Cache-Control: no-store.

There is no pagination/cursor contract yet. A request returns at most 25 events for one order. Any future need for more results requires an approved stable cursor/pagination design.

## 7. Verification completed

The rollback-only test script is tests/baran-club/sql/owner-evidence-test-environment.smoke.sql. It was executed against the actual Baran-Restore-Test database and passed. It verifies:
- orphan evidence rejection by the order and attempt/supplier foreign keys;
- owner actor and zero-row audit;
- provider error 114 was represented without invented amount/currency in a separate successful-projection transaction before the linkage foreign keys were added;
- zero-row audit, duplicate request rejection, and the test-only rate threshold;
- non-owner actor and wrong role rejection;
- authenticated cannot execute the RPC or read the private table;
- service_role cannot directly read the evidence table;
- append-only evidence and audit behavior;
- audit-insert failure aborts the transaction and rolls back rate state.

All synthetic rows, audit events, rate-state rows, and temporary failure-injection DDL were rolled back. After the smoke test, orders, supplier attempts, evidence rows, audit rows, and rate-state rows remained at zero.

The Edge Function is ACTIVE in Baran-Restore-Test with verify_jwt=true; the request logs for the successful manual smoke test identify deployed function version 5. The manual browser page completed a real owner-session HTTP request: HTTP 200 with an empty event list for a newly generated nonexistent order ID. The Supabase logs independently identify the authenticated subject as the fixed owner ID. A separate invalid-JWT request returned HTTP 401 with UNAUTHORIZED_INVALID_JWT_FORMAT at the Supabase platform JWT gate; it was rejected before Edge Function execution (no execution ID for that request). The test database was then checked: one expected owner-read audit row, one owner rate-state row, and zero evidence rows. The page keeps the access token in memory only, uses no cookies or localStorage, and sends requests with credentials omitted. Admin/customer/expired-token rejection through the deployed endpoint remains to be exercised.

GitHub CI additionally runs isolated Node tests and disposable PostgreSQL integration/concurrency tests. Those are not substitutes for the remaining live JWT and deployed-database concurrency tests.

## 8. Remaining release gates

- Admin/customer/expired-token rejection through the deployed endpoint, plus concurrent rate-limit testing against the deployed Supabase database.
- Trusted HomsCard ingestion adapter and linkage validation against existing supplier attempts and orders.
- Concurrent rate-limit testing against deployed Supabase, not only disposable PostgreSQL.
- Approved production rate thresholds, alerting, and operational monitoring.
- Approved pagination/cursor behavior if more than 25 events are needed.
- Approved retention, legal-hold, privacy-erasure, and dual-approved disposal policy.
- Two-person financial correction path. Evidence ingest/read alone must never post supplier recovery or adjust profit/points.
- Separate owner authorization and review before any production migration, function, grant, or deployment.

Until all release gates are complete, this is a tested test-environment implementation, not a production feature.