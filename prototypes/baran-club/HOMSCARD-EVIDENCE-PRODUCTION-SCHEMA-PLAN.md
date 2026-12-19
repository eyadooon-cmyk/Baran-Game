# HomsCard evidence — production schema installation plan

**Status: design only. Not a migration. Not approved for application.**

This document records the read-only production schema preflight performed while reviewing PR #790. It defines the missing prerequisites for a later, separately approved migration. It does not authorize or perform any database change.

## Production schema facts verified read-only

- `private.baran_owner_supplier_evidence` does **not** currently exist in the production project.
- `private.baran_supplier_order_attempts` exists and currently has 11 rows.
- The attempts table already has `supplier_order_uuid uuid NOT NULL DEFAULT gen_random_uuid()`.
- Attempts table constraints currently include its primary key on `id`, unique `(order_id, attempt_number)`, and foreign keys to `public.orders` and `public.suppliers`.
- There is no unique constraint on `(id, order_id, supplier_id)`. The disposable PR #790 fixture has this constraint because its evidence table uses a three-column exact-attempt foreign key.
- Attempts table RLS is enabled, but FORCE ROW LEVEL SECURITY is currently false. Its existing client-deny policy targets `anon` and `authenticated`.
- `public.order_fulfillment` exists, has RLS enabled, and has a client-deny policy. The isolated resolver reads only `supplier_id,supplier_order_uuid` for one exact `order_id`.
- No evidence table, evidence RPC, evidence-ingestion role, or evidence insert policy was installed by this audit.

## Required design decisions before migration

### 1. Exact attempt referential integrity

The evidence table in the isolated SQL fixture references the attempt with:

`(supplier_attempt_id, order_id, supplier_id) → attempts(id, order_id, supplier_id)`

Production does not yet have a matching unique key. Before using that composite foreign key, a migration must add a unique constraint or unique index on `(id, order_id, supplier_id)` after a duplicate preflight. Since `id` is already the primary key, this is logically redundant but required by PostgreSQL for the composite FK.

Alternative: use a single-column FK to `attempts(id)` and retain independent exact order/supplier/UUID validation inside the RPC. Do not silently switch between these designs; select one and test it explicitly. The composite FK is the stronger database-level contract.

### 2. Evidence table

Create the evidence table only in the non-exposed `private` schema. Preserve the PR #790 envelope contract:
- exact order, supplier, attempt and supplier UUID identity;
- response SHA-256 as 32-byte `bytea`;
- append-only event rows;
- unique idempotency key `(supplier_attempt_id, response_sha256)`;
- strict status/classification and metadata constraints;
- FK deletion behavior that prevents deleting referenced attempts/orders;
- no customer/player/delivery payload, raw provider message, token, or HMAC secret.

The table's final column list and constraints must be checked against the production DDL proposal and mapper before approval.

### 3. RLS and role boundary

- Keep the evidence table in `private`, outside the Data API exposed schemas.
- Enable and FORCE RLS on the evidence table.
- Create a dedicated `NOLOGIN NOBYPASSRLS` executor role, separate from the owner-read gateway role.
- Grant only the exact attempt identity columns needed for the final lookup, the two idempotency-key columns needed for conflict handling, and the sanitized evidence INSERT columns.
- Do not grant the executor evidence payload SELECT, UPDATE, DELETE, table ownership, or RLS bypass.
- Keep direct evidence-table access unavailable to `service_role`; use only the narrow RPC boundary.
- The RPC must re-check exact attempt/order/supplier/supplier UUID identity independently of the caller's candidate.
- Public execution must be revoked from `PUBLIC`, `anon`, and `authenticated`. Only the trusted server role may invoke the approved entry point.
- Review whether the private function needs direct EXECUTE/USAGE grants to `service_role`; minimize the exposed grant surface while retaining the public SECURITY INVOKER wrapper contract. Do not make the public wrapper SECURITY DEFINER as a shortcut.

### 4. RPC and adapter compatibility

Before approving installation:
- Align provider-reference case handling: the JS adapter currently accepts `HC-` references case-insensitively, while the candidate SQL regex is case-sensitive.
- Keep the custom HomsCard `api-token` header classified as `unknown` unless HMAC signing is actually present; never label it Bearer.
- Keep route/method pairing strict: POST `/order.php`, GET `/check.php`; query strings must never be persisted as paths.
- Keep error text fixed/redacted and classification allow-listed.
- Keep idempotent replay behavior exactly `inserted` or `duplicate`; no order, wallet, refund, settlement, loyalty, or finance action may be triggered.

## Proposed migration sequence (not executed)

1. Read-only preflight: verify production constraints, duplicate checks, RLS policies, grants, table ownership, schema exposure, and the exact migration head.
2. Add the composite attempt unique key if the composite-FK design is selected.
3. Create the private append-only evidence table and its constraints/indexes.
4. Create the dedicated executor role and narrowly scoped grants/policies.
5. Install the private SECURITY DEFINER implementation with empty search_path and the public SECURITY INVOKER entry point, with exact execution grants.
6. Run SQL ACL/RLS/identity/idempotency/append-only tests against a disposable schema matching production.
7. Run Supabase security advisors and inspect grants/policies/function ownership.
8. Only after separate explicit approval: apply the migration to the intended project, verify catalog state read-only, then separately consider gateway wiring in another PR.

## Explicit non-actions

- No production or test-project DDL/DML was run.
- No migration was created or applied.
- No gateway import, Edge Function deployment, supplier request, order, wallet, refund, settlement, loyalty, or finance change was made.
- PR #790 remains a Draft and unmerged. This plan is also intended to remain a Draft and unmerged.
