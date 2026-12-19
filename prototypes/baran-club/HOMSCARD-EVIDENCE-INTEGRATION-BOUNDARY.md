# HomsCard Evidence Integration Boundary Audit

Status: isolated design/audit only. This document does not authorize or implement production wiring.

## Scope reviewed

Reviewed the stacked isolated evidence work through PR #785 against the current HomsCard dispatch contract:

- `supabase/functions/_shared/homscard-dispatch.mjs`
- `supabase/functions/baran-order-gateway/index.ts`
- transport response capture, exact attempt identity, evidence pipeline, credential fingerprinting, and idempotency tests.

## Verified dispatch behavior

1. A non-duplicate request sends exactly one `POST /order.php`.
2. On confirmed supplier success, the parsed payload is normalized and passed to `settleOrder`.
3. On uncertain transport outcomes, the dispatcher checks the same supplier UUID using `GET /check.php`; it does not resend `/order.php`.
4. A duplicate create result skips `/order.php` and checks the existing supplier UUID only.
5. The dispatcher currently consumes only `http_status` and parsed `payload`. Any optional `response_bytes` fields returned by the gateway are ignored by this orchestration.
6. The evidence pipeline remains unimported by the live dispatcher/gateway. No evidence persistence occurs.

## Integration blockers

### A. Attempt identity must be available before evidence binding

- New selected-order RPC responses include an `attempt_id`; the duplicate response path historically omits it.
- The isolated exact resolver can resolve by the full tuple `(order_id, supplier_id, supplier_order_uuid)`, and rejects zero or multiple matches.
- A fresh live read confirmed that the candidate function `baran_resolve_homscard_attempt_identity` is absent; the existing `baran_get_homscard_reconcile_attempt(uuid)` is SECURITY DEFINER and is not a substitute for the exact resolver contract.
- The live `service_role` already has table-level SELECT, INSERT, UPDATE, and DELETE on `private.baran_supplier_order_attempts`; it also has USAGE on `auth` and `private`, plus SELECT on the exact `order_fulfillment` fields needed for identity. Authenticated and anon do not have the relevant attempt-table access. Consequently, the candidate's four-column SELECT grant is redundant in this project and must not be described as a new least-privilege boundary. The candidate RPC's service_role-only EXECUTE restriction still needs review, but deploying it is not approved.
- Never substitute "latest attempt", `MAX(created_at)`, or a guessed attempt ID.

### B. Supplier ID must be read from the exact order fulfillment relation

A read-only live-schema inspection confirmed:
- `public.order_fulfillment` has primary key `order_id`;
- `order_fulfillment.supplier_id` is nullable but has a foreign key to `public.suppliers(id)`;
- `order_fulfillment.supplier_order_uuid` is nullable;
- the exact order-scoped row is therefore the correct source for supplier ID and supplier UUID.

The dispatcher signature does not itself carry a verified `supplierId`. A future integration must read `order_fulfillment` by the exact `order_id`, require both `supplier_id` and `supplier_order_uuid`, and compare the UUID with the dispatch UUID before resolving the attempt. Missing or inconsistent values must fail closed. Do not infer identity from supplier name, SKU, or a global current supplier setting.

### C. Capture must remain observational

The transport reader currently preserves the parsed `http_status` and `payload` contract while optionally attaching raw bytes for allow-listed order/check routes. The dispatcher ignores those extra fields today.

A new isolated helper, `homscard-evidence-observation-seam.mjs`, now tests a synchronous, best-effort observation wrapper: it returns the exact supplier response object to dispatch while giving the observer a defensive copy of the parsed payload and raw byte buffer, keeps POST and GET as separate events, swallows observer exceptions, and still propagates supplier transport failures unchanged. It is not imported by the live gateway or dispatcher. The observer contract deliberately forbids database/network work; it is only a seam test, not a persistence implementation.

A follow-up hardening consumes a rejected Promise if a callback accidentally returns a thenable, without awaiting it or changing the supplier response. Tests also mutate the observer's copied status, nested payload, and byte buffer and verify that the original dispatch response remains unchanged. This only prevents an unhandled rejection from the observer callback; it does **not** make detached asynchronous work durable, guarantee that it finishes before the Edge Function exits, or authorize database/network work. The observer must remain synchronous. Any future persistence must be explicitly awaited in a separately reviewed post-dispatch stage (with its latency and failure isolation tested), or be handed to a separately proven durable queue/outbox.

A future change must prove all of the following before any live wiring:
- no second supplier request is introduced;
- no additional `/order.php` retry is introduced;
- parsed payload and dispatch branch decisions are byte-for-byte/behaviorally unchanged;
- the evidence observer cannot throw into or replace a dispatch result;
- no raw bytes, delivery content, player IDs, request headers, tokens, or HMAC signatures are logged or returned;
- observation failure cannot change settlement, refund, wallet, order, or customer response behavior.

Do not await database identity lookup, hashing, or persistence before a supplier dispatch/settlement decision. If evidence processing is ever added after dispatch, its latency, failure isolation, and Edge Function lifecycle must be explicitly tested; detached background promises must not be assumed to complete.

### D. Request/response pairing and multiple observations

A single dispatch may produce:
- one `POST /order.php` response;
- followed by one `GET /check.php` response after an uncertain result.

These are distinct evidence events and must retain their own method, normalized path, response bytes, HTTP status, content type, and receipt timestamp. The check request's query string must not be stored in `request_path`; the supplier UUID belongs in its dedicated identity field.

Duplicate dispatches may produce only a check response. Do not fabricate a missing create response or associate a check response with a different attempt.

### E. Credential fingerprint lifecycle

The isolated helper fingerprints the exact API token and optional HMAC secret, and correctly labels the custom `api-token` scheme as `unknown` unless HMAC is configured. Before production use, define how credential rotation is represented: a changed fingerprint is a new credential version, not evidence that a previous request was signed with the current secret. Never retain or log raw credentials.

### F. Persistence semantics

The isolated SQL test validates append-only and idempotency behavior in disposable PostgreSQL only. A future writer must:
- prove the exact composite FK tuple for the attempt/order/supplier;
- use insert-ignore semantics (`ON CONFLICT DO NOTHING`) for duplicate event delivery;
- never use an upsert that attempts UPDATE against the append-only evidence table;
- treat a new response digest for the same attempt as a distinct immutable event;
- keep evidence persistence separate from financial decisions.

## Safe next sequence

1. Complete a separate, read-only review of the exact supplier-ID lookup and resolver candidate grants against the live schema; no deployment.
2. Extend isolated dispatcher/observation contract tests to assert exact supplier call sequences, unchanged dispatch outputs, distinct POST/GET event capture, and observer-failure isolation.
3. Add a request-local observation collector test for multiple responses (POST then GET, duplicate GET only) without database or supplier access.
4. Review whether the Edge Function lifecycle can safely finish post-dispatch evidence work without delaying or affecting the shipping result.
5. Only after these gates pass, present a narrowly scoped production-wiring proposal for explicit approval. Do not merge this stack or deploy SQL as part of this audit.

## Explicit non-actions

No production gateway or dispatcher changes, no database DDL/DML, no migrations deployed, no supplier calls, no orders, no wallet/refund/finance/loyalty changes, and no PR merges.
