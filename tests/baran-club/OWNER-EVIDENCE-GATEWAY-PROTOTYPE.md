# Owner evidence gateway prototype — test-only

**Status:** isolated handler prototype; not deployed and not connected to Supabase or HomsCard.

## Purpose

Exercise the security boundary that a future owner-only evidence read Edge Function must enforce before it can call a private, read-only database function.

The handler in `prototypes/baran-club/owner-evidence-gateway/handler.js` is dependency-injected. Tests supply a fake Supabase Auth `getUser(token)` implementation and a fake server-side evidence reader. No environment variables, API keys, service-role credentials, database, network call, or customer data are used.

## Required order of operations

1. Require POST and a Bearer token.
2. Validate the token through Supabase Auth `getUser(token)`.
3. Compare the returned immutable user ID to the fixed BARAN owner ID.
4. Reject every other authenticated user, including admins and customers.
5. Accept only the allowlisted case reference and optional order UUID.
6. Build the RPC actor ID from the Auth-verified user; reject caller-supplied actor/role fields.
7. Invoke only an injected read adapter. No write, wallet, order, points, supplier, or settlement action exists.
8. Return generic errors without leaking database details.

## Test coverage

The Node test suite covers missing bearer, invalid session, Auth exception, non-owner rejection, exact owner read, caller-supplied actor/role injection, invalid scope, generic adapter failure, and method/preflight behavior.

## Explicit limitations

- This does not prove a deployed Supabase Edge Function validates real JWTs.
- It does not create an RPC, evidence table, RLS policy, grant, or audit stream.
- It does not authenticate HomsCard responses or read provider evidence.
- The injected read adapter is a test seam, not a service-role implementation.
- Response projection, audited read persistence, request rate limiting, and operational monitoring remain design/review gates.
- Do not copy this prototype into `supabase/functions`, deploy it, or connect it to production without a separate implementation review, runtime tests against Supabase Auth, private-RPC/ACL verification, and explicit production authorization.

This prototype is solely a branch-isolated security contract exercise.
