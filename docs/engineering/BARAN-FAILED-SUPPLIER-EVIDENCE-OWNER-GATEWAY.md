# BARAN failed-supplier evidence — owner read gateway

**Status:** implemented and tested only in Baran-Restore-Test. The Edge Function test slug is baran-owner-evidence-read-test (ACTIVE, verify_jwt=true). No production Edge Function, RPC, migration, grant, or evidence storage has been deployed.

## Owner authentication boundary

The initial isolated ACL test treated request.jwt.claim.app_role = owner as an owner credential. That was incorrect because the test set the claim manually.

The implemented test Edge Function now follows the established BARAN owner pattern:

1. Supabase platform JWT verification remains enabled.
2. Extract the bearer token.
3. Validate it through Supabase Auth auth.getUser(token).
4. Compare the returned immutable user ID to the fixed BARAN OWNER_ID: 7c6f69ed-7786-43ce-b340-78c4c1f9a4d7.
5. Only after that comparison, parse the request and call the narrow read RPC with the same verified owner user JWT; the Edge Function does not use a service-role key.
6. Never accept actor ID, role, app_role, sub, purpose, or request ID from the request body or caller-controlled user metadata.

The existing production implementation in supabase/functions/baran-owner-wallet/index.ts establishes the bearer-token getUser(token) plus exact OWNER_ID comparison pattern. The general admin gateway establishes administrator membership, not owner status.

## Database boundary

The test database uses private evidence, audit, and rate-state tables with RLS enabled and forced. A dedicated NOLOGIN NOBYPASSRLS executor role owns the read function and has only the required table privileges. service_role cannot execute the narrow public RPC wrapper and cannot directly select evidence, audit, or rate-state tables. authenticated can execute the RPC only with the exact owner JWT subject; anon cannot execute the RPC or read the private tables. The private schema is not exposed through the Data API.

The RPC requires role=authenticated, the exact owner JWT subject, and the matching fixed owner actor ID, then performs rate limiting, a bounded evidence read, and append-only audit in one transaction. The earlier service_role execute grant is explicitly revoked. The function uses a fixed empty search path and fully qualified references. Evidence and audit rows reject update/delete. The test-only limit is 3 allowed reads per 60 seconds; it is not approved for production.

The Edge Function derives the RPC actor ID only from the user returned by Supabase Auth. The request accepts only case_reference and a required order_id. The request UUID is generated server-side. The returned evidence projection is allowlisted and bounded to 25 rows.

## What has been tested

- Disposable PostgreSQL integration and concurrency tests pass in GitHub CI.
- The rollback-only manual SQL smoke script now follows the hardened ACL: exact owner JWT claims with authenticated EXECUTE, non-owner authenticated rejection, service_role/anon denial, private-table denial, zero-row audit, duplicate request rejection, rate limiting, and audit-insert failure rollback.
- The smoke script is tests/baran-club/sql/owner-evidence-test-environment.smoke.sql. All synthetic rows and DDL are rolled back.
- The hardened Edge Function is deployed to Baran-Restore-Test as version 7 with verify_jwt=true; Supabase logs confirm a real owner-session HTTP 200 on version 7.
- Isolated Node tests verify Auth-before-owner-before-RPC ordering, request allowlisting, server-generated request ID, response masking, and fail-closed behavior.

Earlier customer/admin/invalid/expired-token rejection checks were against version 6 and do not validate version 7. The version 7 owner-session HTTP 200 is confirmed in Supabase logs. Negative-path checks must be repeated against version 7 before any release decision.

## Evidence integrity limitations

No HomsCard ingestion function exists yet and no supplier evidence rows have been ingested. The test schema stores only allowlisted parsed fields, request/response fingerprints, credential/HMAC-key fingerprints, provider status/error codes, and server timestamps. Free-form provider error messages are returned as null until a reviewed sanitizer exists. It does not store raw response bytes/JSON, player/delivery identifiers, API credentials, HMAC secrets, customer contact data, wallet/balance, profit, points, or inferred recovery.

HomsCard's documented cancelled status and price are a provider return signal, not a financial posting. For immediate error 114, do not invent an amount, currency, or provider transaction reference when the response does not supply them. No evidence read or ingest operation may post supplier recovery, change profit, adjust points, or modify customer balances.

## Release blockers

- Repeat admin, customer, expired-token, and invalid-token rejection checks against deployed version 7.
- Build a trusted HomsCard ingestion adapter that validates the exact supplier attempt/order/supplier linkage and sanitizes provider error messages before storage.
- Test concurrent rate limiting against the deployed Supabase database.
- Approve production rate thresholds, pagination/cursor behavior, monitoring, retention, legal hold, privacy erasure, and dual-approved disposal.
- Implement a two-person financial correction path. Evidence ingestion or reading alone must never post supplier recovery or adjust profit/points.
- Require separate owner authorization and review before any production migration, function, grant, or deployment.

No production rollout is authorized by this document.