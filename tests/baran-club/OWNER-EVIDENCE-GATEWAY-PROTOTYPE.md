# Owner evidence gateway prototype — isolated test environment

**Status:** test-only implementation deployed to Baran-Restore-Test. The separate Edge Function slug is baran-owner-evidence-read-test and verify_jwt is enabled. No production function, migration, grant, or data was changed.

## Purpose

This prototype exercises an owner-only, read-only supplier-evidence gateway without connecting to production order, wallet, supplier-dispatch, settlement, or loyalty paths.

The dependency-injected handler in prototypes/baran-club/owner-evidence-gateway/handler.js remains the fast Node runtime contract test. The separately deployed Edge Function source is prototypes/baran-club/owner-evidence-gateway/edge-function/index.ts. The actual test-project RPC and private tables are described in docs/engineering/BARAN-CLUB-OWNER-EVIDENCE-ATOMIC-RPC-CONTRACT.md.

## Required order of operations

1. Supabase platform JWT verification remains enabled.
2. Require POST and a Bearer token.
3. Validate the token through Supabase Auth getUser(token).
4. Compare the returned immutable user ID to the fixed BARAN owner ID.
5. Reject every other authenticated user, including admins and customers; reject any supplied Origin except the exact isolated branch-preview origin.
6. Only after owner verification, parse bounded JSON and accept exactly case_reference and required canonical order_id.
7. Generate the request UUID server-side; never accept actor, role, purpose, or request ID from the browser.
8. Call one RPC with the verified owner user JWT; the database function independently checks JWT role and subject, atomically rate-limits, reads at most 25 allowlisted rows, and appends the audit event. The Edge Function does not use a service-role key.
9. Return evidence only after the RPC confirms the audit commit. Rate-limited and failed outcomes return no evidence.
10. Validate and project only the allowlisted evidence envelope.

## Evidence envelope

The test RPC returns request method/path without query strings, HTTP status/content type, credential and request fingerprints only, authentication scheme, response-signature status, provider order/event references, validated provider status/amount/currency/quantity/timestamps, exact response SHA-256, server receive/record timestamps, classification, and assurance note.

Raw response data, player/delivery identifiers, API credentials, HMAC secrets, customer contact data, wallet/balance, profit, points, and inferred supplier recovery are excluded.

## Test coverage

The Node runtime tests cover missing bearer, invalid session, Auth exception, non-owner rejection, exact owner read through one atomic adapter, caller-supplied actor/role/request-ID injection, invalid order/case scope, body size and media type, exact CORS/preflight rules, rate-limit denial, failed/zero-row outcomes, missing audit-commit confirmation, generic transaction failure, response masking, invalid provider metadata, and the 25-event bound.

The disposable PostgreSQL fixture covers atomic read/audit, duplicate request IDs, private projection masking, audit failure rollback, role ACL, and concurrent rate limiting.

The actual Baran-Restore-Test database was also exercised using rollback-only transactions. It verified the successful allowlisted projection before linkage FKs were added, then verified orphan evidence rejection by the order and exact attempt/order/supplier foreign keys, zero-row reads, the test-only 3-per-60-second limit, duplicate request rejection, authenticated-role denial, no direct service_role table access, append-only audit, and audit-failure rollback. The test project's admin_users membership was then assigned to the existing test identity for الجارح (test Auth user a6178669-26c0-42cb-a475-2369649d880e); production membership was not changed.

## Free mobile smoke test page

A temporary manual page is available at `prototypes/baran-club/owner-evidence-gateway/manual-smoke.html` for the Cloudflare branch preview only. It uses the test project's public publishable key (not a secret key), sends credentials directly to Supabase Auth over HTTPS, keeps the access token in page memory only, does not use localStorage/cookies, and clears the password field immediately after sign-in. The page can invoke the deployed test Edge Function with a random nonexistent order UUID, expecting an audited `zero_rows` result for the exact owner. It also offers a deliberately invalid-token check.

The test project's fixed owner Auth user was confirmed to have a confirmed email and a password credential configured; no email address or credential material is included in this repository. A successful owner HTTP invocation was confirmed in the isolated test project using the owner account. Do not enter a production password unless it is also intentionally valid for the isolated test project. Only the isolated branch-preview origin is allowlisted by the test Edge Function and local handler. The production storefront origin is explicitly rejected.

## Explicit limitations

- The test Edge Function is ACTIVE in Baran-Restore-Test with verify_jwt=true. The free Chrome smoke page is available on the branch preview.
- Live test-project checks: owner session HTTP 200; customer session HTTP 403; invalid JWT HTTP 401 at the Supabase platform gate. For the expiry check, the test project's Access token expiry was temporarily set to 60 seconds; the same customer session first returned HTTP 403 and, after waiting beyond the configured lifetime, returned HTTP 401 with UNAUTHORIZED_ASYMMETRIC_JWT. The setting was then restored to 3600 seconds. This is strong runtime evidence that the expired session is rejected at the platform gate; the response message is generic and does not explicitly identify expiration.
- Live admin isolation check: the existing الجارح test identity was added to public.admin_users in Baran-Restore-Test only, signed in, and invoked the owner gateway; it returned HTTP 403 Owner access required. This confirms admin membership alone does not grant the fixed owner-only evidence access. Production admin membership was not changed.
- No trusted HomsCard evidence-ingestion function exists yet. The evidence table is not populated by this prototype.
- The test-only rate threshold is not approved for production. Pagination/cursor behavior, operational monitoring, retention, legal hold, privacy erasure, and dual-approved disposal remain open.
- No HomsCard response signature is documented in the provider material reviewed so far; a provider status/amount is recorded as evidence, not proof of supplier recovery or a financial posting.
- Do not copy this prototype into production functions, deploy it to Baran-Game, or apply its SQL to production without a separate implementation review and explicit production authorization.

This work is a branch-isolated, test-project implementation only. The live checks above are manually observed smoke-test evidence; they do not replace CI coverage or constitute production authorization. The owner-JWT-bound RPC hardening and strict omission of free-form provider error text are source changes only until redeployed and re-tested in Baran-Restore-Test.