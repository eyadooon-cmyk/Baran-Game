# Isolated HomsCard Evidence Adapter

**Status:** prototype only; not connected to production.

## Why this exists

The current HomsCard transport in `supabase/functions/baran-order-gateway/index.ts` reads `response.text()`, parses JSON, and returns only `http_status` plus `payload`. The current parser in `supabase/functions/_shared/homscard-validation.mjs` deliberately returns a narrow settlement result. The existing BARAN CLUB owner-evidence gateway is read-only and has no HomsCard ingestion path.

Existing work is intentionally reused:
- PR #779: owner-only read gateway.
- PR #777: completed/partial refund evidence contract.
- PR #778: evidence gateway and parser-boundary tests.
- PR #748: production dispatch orchestration fault-injection tests.
- PR #747: separate draft dispatch fault-injection test; not an ingestion adapter.

## Prototype boundary

`buildHomsCardEvidenceEnvelope()` is a pure transformation:
- accepts exact response bytes, bounded request metadata, validated order/supplier/attempt identifiers, and a one-way credential fingerprint (never the credential);
- computes SHA-256 over the exact supplied response bytes and optional request-body bytes;
- extracts only allow-listed provider metadata;
- maps provider states to the existing evidence enum: `cancelled`, `rejected`, `pending`, or `unclassified`;
- returns an envelope only; it performs no insert or RPC.

`mapHomsCardEvidenceToPersistence()` is a second pure transformation:
- maps only the existing `private.baran_owner_supplier_evidence` columns;
- converts the 64-character SHA-256 hex digests to PostgreSQL bytea hex input (`\\x` plus 32 bytes);
- leaves generated `id` and `ingested_at` to database defaults;
- does not verify foreign-key existence, perform network calls, or write data.

The table's columns and CHECK/FK/UNIQUE constraints were inspected read-only in the isolated `Baran-Restore-Test` project. No rows were inserted or changed. In particular, the composite foreign key requires a real matching order, supplier, and supplier-attempt tuple; the test project currently has no such fixtures. No fake order or attempt was created.

It does not:
- call HomsCard or Supabase;
- alter `baran-order-gateway`, `homscardRequest`, `homscardSettleOrder`, or reconciliation;
- store delivery payloads, player IDs, credentials, signatures, or arbitrary provider messages;
- change order state, refunds, customer wallet, finance ledger, profit, points, or VIP tier.

## Important schema constraint

The existing isolated table's `provider_status` check permits only `cancelled`, `rejected`, `pending`, and `unclassified`. Therefore a HomsCard `completed` response is deliberately mapped to `unclassified` by this recovery-evidence adapter; successful delivery belongs to the existing fulfillment path, not failed-supplier recovery evidence.

## Required tests before any integration proposal

- Exact-byte response fingerprint changes when one byte changes.
- Exact UUID matching; missing, mismatched, or duplicate rows fail closed.
- Only documented rejection codes become `rejected`.
- Pending stays pending.
- Completed is not misrepresented as refund evidence.
- Delivery/player values and arbitrary error text never enter the returned envelope.
- Invalid IDs, request paths, HTTP status, and malformed JSON fail closed.
- Persistence mapper emits only the table's column names and encodes both digests as 32-byte bytea values.
- No database or network imports exist in either pure module.

## Future integration gates (not authorized or implemented)

1. Decide how to capture exact response bytes in the transport without reading a response stream twice.
2. Establish authoritative `supplier_attempt_id` linkage from the existing dispatch attempt record; never synthesize one.
3. Validate that the order and supplier IDs belong to that attempt before any insert.
4. Decide how authenticated request metadata/fingerprints are obtained without exposing credentials.
5. Create isolated, non-production fixtures only after explicit approval, then test FK, unique/idempotency, and concurrency behavior without invoking production triggers or external effects.
6. Review data retention, redaction, and owner-gateway exposure.
7. Only after separate approval, consider any production integration. This prototype does not authorize migration, deployment, or changes to shipping/refund behavior.

## Read-only live transport feasibility audit (2026-12-19)

The current production gateway was inspected without modification:

- `homscardRequest()` in `supabase/functions/baran-order-gateway/index.ts` reads `response.text()`, parses it, and returns only `{ http_status, payload }`. The original response bytes are not returned, so the adapter cannot yet be wired without a carefully reviewed transport-boundary change.
- The dispatch status check is sent as `/check.php?uuid=1&orders=<supplier UUID>`. The evidence table's `request_path` constraint forbids query strings. Any future evidence record must store the normalized path `/check.php` and keep the exact supplier UUID in its dedicated field; it must not copy query data into the path column.
- New-order checkout returns the authoritative `attempt_id` from `baran_create_homscard_selected_order`. The duplicate-request branch verifies a prior attempt but its JSON response currently omits `attempt_id`. A future evidence writer must resolve the existing attempt by exact order + supplier UUID under trusted server-side access; it must never invent an attempt ID or attach evidence to the wrong retry.
- The production dispatcher currently passes the parsed payload into settlement and the settlement path can update fulfillment/finalize financial state. Evidence capture must remain observational and must not intercept, replace, delay, or alter those existing decisions.

These are integration blockers, not permission to change the live gateway. No production transport, checkout RPC, reconciliation, or settlement code was changed by this audit.

## Read-only trigger and fixture-safety audit (Baran-Restore-Test, 2026-12-19)

A second read-only inspection retrieved trigger definitions and enabled states for the relevant tables:

- `private.baran_owner_supplier_evidence` has one enabled append-only trigger. It rejects UPDATE and DELETE; it does not run on INSERT.
- `private.baran_supplier_order_attempts` has no user-defined triggers in this project.
- `public.orders` has multiple enabled triggers. Their functions write order-channel guard state, notifications, initial timeline events, finance ledger/audit records, and (when completion conditions match) loyalty records. The price-snapshot trigger also depends on existing active products and store settings.
- The trigger inventory is scoped to these tables. It is not a proof that every transitive helper or database-side effect in the project has been exhaustively audited.

**Fixture decision:** do not create parent order rows or attempt a rollback-based fixture test in this project. The order triggers are active and the project has no existing order/attempt fixtures; creating synthetic parents would exercise live trigger logic and require additional product, settings, and guard dependencies. A transaction rollback is not accepted as a substitute for proving the full side-effect boundary.

The evidence table's append-only trigger alone does not make an INSERT harmless: foreign keys still require a matching parent tuple, and those parents must not be manufactured here. The next safe database-validation environment must be a disposable isolated database/schema with deliberately controlled trigger-free fixture tables (or a reviewed clone where all side-effecting triggers and helper paths are proven inert), while preserving the exact evidence-table constraints being tested.

No INSERT, UPDATE, DELETE, DDL, trigger disablement, migration, or deployment was performed during this audit.

## Proposed two-phase integration architecture (design only; no runtime changes)

This section defines a safe future sequence. It is not an implementation request, approval to write evidence, or permission to change the live order path.

### Phase A — transport observation, no persistence

1. Keep the existing HomsCard request, response parsing, dispatch decisions, and settlement result authoritative and behaviorally unchanged.
2. At the single response-consumption boundary, read the response body once as bytes. Derive the parser input from those same bytes using an explicitly tested text decoder; do not clone/read the stream a second time and do not reserialize parsed JSON to calculate the digest.
3. Produce an immutable, bounded observation snapshot containing the exact response bytes (only in memory), HTTP status, content type, normalized path, method, and allow-listed correlation metadata. Do not include credentials, player identifiers, delivery payloads, or raw arbitrary provider messages.
4. Bind the observation to an attempt only when an authoritative attempt record is available and the exact `order_id + supplier_id + supplier_attempt_id` relationship is verified. For a duplicate checkout response that omits `attempt_id`, treat correlation as unresolved until a trusted server-side lookup proves one unique matching attempt. Zero or multiple matches means no evidence record.
5. Keep this phase side-effect free: no Supabase insert, RPC, queue write, migration, or new network call. The observation must not become an input to settlement and must not change its timing, retry rules, or response contract.

**Phase A exit criteria:** byte-for-byte digest tests; parser-equivalence tests against existing fixtures; proof that the original dispatch/settlement output and call order are unchanged; and explicit tests for missing, duplicate, stale, and mismatched attempt correlation. Any failure discards the observation and leaves the existing shipping path untouched.

### Phase B — isolated persistence experiment, separately approved

1. Use a disposable database/schema with deliberately inert fixture behavior, or a reviewed clone where every relevant trigger and transitive helper is proven safe. Do not use the current `Baran-Restore-Test` project to manufacture `public.orders` parents while its order triggers are enabled.
2. Preserve the real evidence-table constraints, including the composite attempt/order/supplier foreign key, digest length checks, status allowlist, and unique `(supplier_attempt_id, response_sha256)` key.
3. Test duplicate delivery of the same observation, concurrent inserts, unique-conflict handling, FK mismatch, and idempotent retry behavior. A unique conflict must be classified as already-recorded only after reading back the exact matching row; it must never cause a different attempt to be selected.
4. Keep evidence-write failure isolated from fulfillment: no rollback of an order, no wallet adjustment, no refund, no settlement retry, and no customer-visible state change. Define operational handling for failed evidence persistence before any production proposal.
5. Recheck owner-only read access, redaction, retention, and auditability against the actual stored fields.

**Phase B exit criteria:** reproducible isolated tests and a reviewed side-effect inventory. Only then may a separate proposal describe production integration for explicit approval.

### Non-negotiable invariants

- HomsCard fulfillment and existing settlement remain the source of truth for shipping.
- Evidence is observational recovery context only; it cannot authorize a refund, wallet credit, order completion, or financial correction.
- Unknown, incomplete, ambiguous, or contradictory data fails closed to `unclassified` or is not persisted.
- Never guess or synthesize an attempt ID.
- No evidence operation may block, delay, replace, or roll back the customer purchase/shipping flow.
- No production write, migration, deployment, or supplier API change is part of this design.
