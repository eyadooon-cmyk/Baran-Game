# BARAN CLUB owner evidence — atomic RPC contract

**Status:** design contract only. This file does not create a migration, SQL function, table, grant, Edge Function, or production rate limiter.

**Scope:** branch-isolated BARAN CLUB work. No production authorization is implied.

## 1. Required single-transaction boundary

The future Edge Function must make one server-only RPC call after validating the bearer token through Supabase Auth and comparing the returned immutable user ID to the fixed BARAN owner ID.

That RPC must perform these operations in one PostgreSQL transaction:

1. Verify the supplied actor ID equals the fixed owner ID. The actor ID is supplied only by the trusted Edge Function after Auth getUser(token); it is never accepted from browser JSON.
2. Acquire/lock the owner's rate-limit state using a concurrency-safe database row or equivalent atomic primitive.
3. Evaluate the approved per-owner rate policy. Numeric window, burst, and sustained limits remain undecided and must not be guessed.
4. If rate-limited, append a minimal rate_limited access event and return no evidence.
5. Otherwise select only the bounded, allowlisted evidence projection for the supplied case/order scope. This prototype contract requires both a valid `case_reference` and a valid `order_id`; broad case-only reads are not supported.
6. Append exactly one access event for the attempt: success, zero_rows, or failed.
7. Return evidence only after the access-event insert succeeds and the transaction can commit.

No separate Edge Function calls for rate-limit check, evidence read, or audit append are allowed. Sequential calls cannot guarantee atomicity.

## 2. Suggested RPC contract

Illustrative interface, not deployed SQL:

```text
private.read_owner_supplier_evidence(
  p_actor_id uuid,
  p_case_reference text,
  p_order_id uuid,
  p_request_id uuid
) -> {
  outcome: success | zero_rows | rate_limited | failed,
  events: bounded allowlisted event array,
  audit_persisted: true
}
```

The `p_request_id` must be generated once per invocation by the Edge Function using `crypto.randomUUID()` (Web Crypto) after owner authentication. It is a correlation key, not an authorization credential. Never accept it from the caller. The audit table must enforce uniqueness on `(actor_id, request_id)`; a duplicate request ID must fail closed without returning evidence. A retry is a new access attempt and must receive a newly generated UUID and a separate audit event.

The database function must never return raw provider payloads, player/delivery values, customer contact details, credentials, wallet/balance data, profit, points, or inferred recovery conclusions.

**Disposable SQL fixture boundary:** `owner-evidence-atomic-rpc.contract.integration.sql` now verifies the atomic read/audit boundary and a synthetic SQL JSON projection built from an explicit allowlist. Its fixture deliberately includes private `raw_response` and `player_id` values and asserts they are absent from returned JSON. This validates the prototype projection shape only; it is not the final production schema/RPC, does not prove live Supabase ACL/JWT behavior, and must be repeated against the actual deployed SQL implementation before release.

## 3. Transaction and exception handling

The database function should isolate the evidence SELECT in a PL/pgSQL exception sub-block:

- On successful SELECT, determine success or zero_rows.
- On a query/projection exception, roll back only the sub-block's work, set the outcome to failed, and continue to append the failed access event.
- Append the audit event outside the exception sub-block but still inside the outer transaction.
- If the audit insert fails, allow the outer transaction to abort. Do not return evidence.
- If the audit insert succeeds, return the outcome and bounded rows. The caller must not interpret a returned row as a financial approval or supplier recovery confirmation.

The same outer transaction must serialize/update the rate-limit counter and append the rate_limited audit event when the limit is exceeded. A concurrent burst must not allow multiple requests to pass by racing on an unlocked counter.

If the RPC itself errors or the network response is uncertain, the Edge Function returns a generic error and no evidence. The database may have committed an audit event even if the caller did not receive the response; a retry must be treated as a new access attempt and logged separately.

## 4. Security and database boundary

- Keep the evidence and audit tables in a non-exposed private schema.
- Force RLS where applicable; no direct browser access.
- Revoke function EXECUTE from PUBLIC, anon, and authenticated.
- Grant EXECUTE only to the trusted server role used by the Edge Function.
- Do not grant the Edge Function direct table SELECT/INSERT/UPDATE/DELETE if a narrow function-only boundary is sufficient.
- Use SECURITY DEFINER only where necessary, owned by a non-login migration owner, with a fixed safe search_path and fully qualified object references.
- The RPC must re-check the exact fixed owner ID; the Edge Function must independently derive that ID from Supabase Auth.
- Append-only audit: no update/delete function exposed to the normal gateway.
- The function must not invoke supplier APIs or modify orders, customer wallets, supplier balances, realized profit, points, tiers, or coupons.

The database cannot independently validate the end-user JWT when invoked with service_role. Therefore the Edge Function's real Supabase Auth check and the private RPC's fixed owner-ID check are both mandatory; a test-only injected adapter does not prove either production boundary.

## 5. Required integration tests before production

1. Owner session succeeds; admin/customer/invalid/expired sessions never reach the RPC.
2. Browser-supplied actor ID, role, request ID, amount, or status cannot override trusted values.
3. Two or more concurrent requests at the rate boundary cannot exceed the configured atomic limit.
4. A denied request appends one rate_limited audit event and returns no evidence.
5. A successful read and its audit commit together.
6. A zero-row read and its audit commit together.
7. A SELECT/projection failure is caught, audited as failed, and returns no evidence.
8. An audit insert failure aborts the transaction and returns no evidence.
9. A transaction/network error returns a generic response and never leaks raw rows.
10. Duplicate `(actor_id, request_id)` values are rejected by a database unique constraint; retries generate a new server-side UUID and create a distinct audit attempt.
11. RPC grants, function owner, search_path, private schema exposure, RLS/force-RLS, and direct table privileges are verified against the deployed Supabase project.

## 6. Decisions still required

- Numeric rate window, burst, sustained threshold, and alert threshold.
- Approved case-reference format and bounded pagination/cursor contract.
- Production request IDs use Web Crypto `crypto.randomUUID()` per invocation; duplicate `(actor_id, request_id)` is rejected, and retries get a new ID.
- Final event masking and retention schedule.
- Legal-hold and dual-approved disposal procedure.
- Real Edge Function implementation and production Auth/ACL tests.
- Explicit owner authorization for any production change.

Until these decisions and tests are complete, this remains a design-only contract. Do not deploy it or apply production SQL.
