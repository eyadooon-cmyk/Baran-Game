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


## G. Existing queue pattern review and persistence choice

The repository has an existing baran_auto_support_queue with a pg_cron schedule that invokes an Edge Function through pg_net. Its migration and worker were inspected as an architectural reference only.

That queue is **not reusable as-is** for supplier evidence:
- it is coupled to customer_feedback through a feedback_id foreign key and an enqueue trigger;
- it is a public-schema support workflow with its own RLS/privilege and ticket-state semantics;
- its worker sends customer-facing support replies and creates support notifications;
- its processing recovery is based on an age threshold and does not provide the lease/claim-token contract needed for safe concurrent evidence ingestion.

Do not add HomsCard evidence rows to the support queue, reuse its worker, or broaden its trigger.

### Preferred first implementation: direct append-only evidence insert after dispatch

For the first production-wiring proposal, prefer one direct, awaited insert into the existing private append-only evidence table after the existing dispatch/settlement decision has completed:
1. keep all supplier calls, status checks, and settlement branches unchanged;
2. build the evidence candidate using the exact order-scoped supplier identity and exact captured response;
3. perform the insert only after the dispatcher has produced its existing result;
4. use ON CONFLICT DO NOTHING against the existing (supplier_attempt_id, response_sha256) uniqueness contract;
5. swallow and safely log persistence errors so they cannot replace the dispatch result, cause a second supplier call, or trigger wallet/refund/order mutations;
6. measure the added database round-trip and total Edge Function duration before deciding whether a separate queue is justified.

This is not zero-latency: awaiting the insert can add a database round-trip before the HTTP response returns. It does, however, avoid detached work that may be terminated with the Edge Function and avoids introducing another queue/worker subsystem prematurely. A persistence failure means that evidence event may be missing; it must be reported as an evidence-capture failure, never disguised as successful persistence.

### If a durable queue is later justified

A separate evidence-only outbox would need its own reviewed contract:
- private schema/table, RLS enabled, no anon/authenticated access, narrow service-role RPCs;
- no raw response body, delivery payload, player ID, API token, HMAC secret, or request headers in the queue; enqueue only the already-sanitized immutable persistence candidate and digest;
- unique event key (supplier_attempt_id, response_sha256) and insert-ignore enqueue;
- atomic claim with FOR UPDATE SKIP LOCKED, lease expiry, per-claim token, bounded attempts, retry/backoff, and terminal/dead-letter state;
- worker inserts into the append-only evidence table and marks the outbox row complete in one database transaction;
- concurrent workers, crash-after-claim, crash-after-insert, duplicate delivery, lease expiry, poison rows, and retry exhaustion tested in disposable PostgreSQL;
- scheduler/worker authentication, observability, retention, and operational recovery reviewed separately.

Even with an outbox, the enqueue operation itself must be awaited to guarantee that the event is durably handed off. If enqueue fails, there is no guarantee of later recovery. Do not promise zero added latency or guaranteed evidence capture during a database outage.

### Decision

Do not build the queue yet. The evidence table already provides append-only storage and an idempotency key. First prove a narrowly scoped, post-dispatch direct insert with latency measurement and failure isolation. Only introduce an outbox if measured production constraints justify its extra state machine and operational burden. This remains a design recommendation only; no migration, queue, worker, trigger, or production wiring is included in this PR.
## H. Production migration baseline and live-schema preflight — 2026-12-19

A read-only check of the hosted BARAN project confirmed:

- Production currently records **282** migration versions; latest is `20261214165425`.
- The archived recovery manifest and exact SQL snapshot currently contain **279** migrations, ending at `20261212000312`. Three later production migrations are not yet represented in that snapshot:
  - `20261214163646 homscard_balance_poll_fenced_contract_20261213210000`
  - `20261214163659 homscard_balance_poll_scheduler_inactive_20261213210500`
  - `20261214165425 homscard_live_cost_checkout_contract_20261214`
- The existing migration-reconciliation record says the verified pre-ledger bootstrap schema is still missing. The existing `migration-replay-rehearsal` workflow deliberately skips replay unless that baseline and the exact archived ledger are present.
- A temporary CI experiment that replayed the active `supabase/migrations` directory from an empty local Supabase stack stopped at `20261116125822_baran_automatic_fulfillment_global_switch.sql`: it attempted to rename `public.baran_supplier_prepare_order(uuid)`, which had not been created by the active directory. The corresponding historical production SQL is archived under `supabase/migration-recovery/production/20261109165725_add_idempotent_supplier_order_dispatch_and_finalize_20261109.sql`, not in the active migration directory. This demonstrates that the active directory is not a canonical clean-install baseline.
- The temporary replay job and its fixture were removed from this PR. Do not bypass the existing migration freeze by moving recovery SQL into `supabase/migrations`, replaying the active directory, or synthesizing missing bootstrap objects.

A separate read-only live-schema preflight confirmed:

- `private.baran_supplier_order_attempts` exists; `id`, `order_id`, `supplier_id`, and `supplier_order_uuid` are all UUID columns.
- `public.orders` and `public.suppliers` exist, and the live supplier row is HomsCard.
- `private.baran_owner_supplier_evidence` does not exist in production.
- The proposed executor roles `baran_owner_evidence_exec` and `baran_homscard_evidence_ingest_exec` do not currently exist.
- `service_role` already has table-level SELECT, INSERT, UPDATE, and DELETE on `private.baran_supplier_order_attempts`. Those are pre-existing privileges, not a new boundary supplied by this candidate. Any future full-schema integration rehearsal must compare these privileges before and after the candidate rather than falsely asserting that they are absent.

### Decision

The candidate's base-table and column prerequisites match the live schema, but full clean-room migration compatibility is **not verified**. Keep PR #792 Draft and keep the production migration freeze active. Before any clean-room replay, recover the missing pre-ledger bootstrap schema and refresh the exact production-ledger archive from 279 to the current 282 versions. No hosted database changes, evidence writes, supplier calls, orders, wallet/refund/finance changes, or live gateway wiring were performed.
## I. Adapter-to-RPC contract alignment — 2026-12-19

A static contract review found that the evidence adapter/mapper accepted some values that SQL RPC candidate 010 would reject. The mismatch was fail-closed at the RPC, but it could create avoidable persistence failures:

- The mapper fixture used a generic assurance note that was not in the RPC's fixed allowlist.
- The mapper accepted Bearer/Basic/None auth labels, while the HomsCard RPC intentionally accepts only `unknown` for the custom `api-token` scheme or `hmac-sha256` when an HMAC key is configured.
- The mapper did not require the exact provider UUID and did not fully enforce the SQL classification/note/error-redaction contract before producing a row.

The isolated adapter and mapper now enforce the same narrow contract: exact POST/GET route pairing, `unknown`/`hmac-sha256` with matching HMAC fingerprint presence, exact HomsCard supplier identity, required provider UUID, fixed classification/assurance-note combinations, allow-listed rejection codes and redacted message, USD-only optional provider currency, and the documented signature state. An adapter-to-mapper integration test now proves a cancelled response maps to the candidate persistence shape.

Latest verification on PR head `c3998048b65f521043813a2140ef79b5a5ed485e`: **90 Node tests passed, 0 failed**, and the disposable PostgreSQL schema, identity, RPC allowlist, RLS, idempotency, and append-only tests passed. This is isolated verification only; the adapter, mapper, and writer remain unimported by the live gateway.