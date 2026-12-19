# Owner evidence gateway prototype — test-only

**Status:** isolated handler prototype; not deployed and not connected to Supabase or HomsCard.

## Purpose

Exercise the security boundary that a future owner-only evidence read Edge Function must enforce before it can call a private, read-only database function.

The handler in `prototypes/baran-club/owner-evidence-gateway/handler.js` is dependency-injected. Tests supply a fake Supabase Auth `getUser(token)` implementation and one fake atomic database transaction adapter. No environment variables, API keys, service-role credentials, database, network call, or customer data are used.

## Required order of operations

1. Require POST and a Bearer token.
2. Validate the token through Supabase Auth `getUser(token)`.
3. Compare the returned immutable user ID to the fixed BARAN owner ID.
4. Reject every other authenticated user, including admins and customers; reject any supplied Origin except the exact production storefront origin.
5. Accept only the allowlisted case reference and required canonical order UUID; enforce the request byte ceiling and exact JSON media type.
6. Build the RPC actor ID from the Auth-verified user; reject caller-supplied actor/role fields.
7. Invoke one injected transaction adapter that atomically checks the per-owner rate limit, reads evidence, and appends the access audit.
8. Accept only transaction outcomes whose audit commit is confirmed; return no evidence for rate-limited or failed outcomes.
9. Build an allowlisted response projection from the transaction result. No write, wallet, order, points, supplier, or settlement action exists.

## Test coverage

The Node test suite covers missing bearer, invalid session, Auth exception, non-owner rejection, exact owner read through one transaction call, caller-supplied actor/role injection, invalid scope, body size and media type, exact CORS origin/preflight rules, rate-limit denial, failed/zero-row outcomes, missing audit-commit confirmation, generic transaction failure, and response projection.

## Explicit limitations

- This does not prove a deployed Supabase Edge Function validates real JWTs.
- It does not create an RPC, evidence table, RLS policy, grant, or durable audit stream. The injected audit adapter is only a test seam.
- It does not authenticate HomsCard responses or read provider evidence.
- The injected read adapter is a test seam, not a service-role implementation. The handler generates a fresh Web Crypto UUID after owner authentication and supplies it to the adapter; caller-provided request IDs are rejected.
- The prototype verifies the Edge Function calls one fake transaction adapter and refuses evidence unless that adapter confirms the audit commit. It has no real database transaction, durable audit store, or real rate limiter. Production must implement the per-owner limit, read, and audit atomically inside one trusted database transaction; the injected test adapter is not proof of that implementation. Numeric rate thresholds, pagination/cursor behavior, and operational monitoring remain design/review gates. Correlation IDs are generated server-side in the prototype, but production persistence and audit integration remain unimplemented.
- Do not copy this prototype into `supabase/functions`, deploy it, or connect it to production without a separate implementation review, runtime tests against Supabase Auth, private-RPC/ACL verification, and explicit production authorization.

This prototype is solely a branch-isolated security contract exercise.
