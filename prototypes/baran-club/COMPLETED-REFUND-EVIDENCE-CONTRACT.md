# BARAN CLUB — Completed / Partial Refund Evidence Contract

**Status:** isolated design contract only — not approved for production.
**Branch:** `baran-club-refund-evidence-contract`
**Production database:** read-only inspection only; no migration, RPC, grant, ledger, wallet, order, supplier, or points changes.

## 1. Non-negotiable boundaries

- Preserve the existing `wallet_transactions_one_order_refund` unique index and the current supplier-failure refund path unchanged.
- Completed/partial refunds must not insert a second `order_refund` wallet row for the same order. Their event ledger is separate.
- A BARAN wallet refund proves only that the customer was credited. It does not prove that HomsCard or another supplier credited BARAN.
- Supplier recovery is a separate event stream and must be supported by authoritative, order-linked supplier evidence. No such order-linked supplier credit source has been identified in the current production integration.
- No client/admin-entered amount, screenshot, support note, aggregate supplier balance movement, or supplier promise is settlement evidence.
- Events are append-only and idempotent. Corrections are new events, never edits or deletes.
- Do not change the checkout, purchase, fulfillment, supplier dispatch, wallet debit, or failed-supplier refund contracts.

## 2. Three distinct facts

### A. Customer refund settlement

A trusted server-side adapter may record a customer refund only after the actual wallet credit transaction or an authoritative external payment settlement is confirmed.

Required immutable attributes:

- `event_id`, `order_id`, `user_id`
- original payment transaction reference
- confirmed wallet refund transaction reference, where the customer was refunded to BARAN wallet
- authoritative source name and source event/reference ID
- amount and currency as settled
- immutable conversion snapshot to USD (rate, rate source/version, converted amount)
- confirmed-at timestamp and server ingestion timestamp
- deterministic idempotency key and payload hash

The event must link to the same user and order as the original payment. It must reject currency mismatch without an explicit authoritative conversion snapshot, duplicate provider event IDs, zero/negative values, and cumulative customer refunds above the original customer-paid amount.

### B. Supplier recovery settlement

This is independent of the customer refund.

Required immutable attributes:

- `event_id`, `order_id`, `supplier_id`, supplier order/reference ID
- authoritative supplier credit-note / account-ledger event ID
- supplier-confirmed credit amount and currency
- immutable USD conversion snapshot
- evidence source, payload hash, confirmed-at and ingested-at timestamps
- deterministic idempotency key

Accept only a supplier-originated, authenticated, order-linked credit/return ledger event whose final state is confirmed. Aggregate balance changes, a support conversation, a manual note, a pending credit note, or a customer refund record must be rejected.

**Current blocker:** no order-linked HomsCard credit/return event source has been identified. Therefore supplier recovery remains unsupported and must be treated as zero until a trustworthy source exists.

### C. Profit correction

Use the original immutable order settlement snapshot:

`corrected_realized_profit = original_net_sale_revenue - confirmed_customer_refunds - (original_supplier_cost - confirmed_supplier_recovery)`

Equivalently:

`original_realized_profit - R + K`

Where R and K are cumulative independently confirmed USD amounts. Never infer K from R.

The correction ledger records each delta and references the exact customer-refund and supplier-recovery event IDs included in that calculation. Recalculation must be deterministic and safe when customer and supplier events arrive in either order.

## 3. Proposed isolated ledger separation

These are logical contracts, not production DDL:

| Ledger | One row per | Purpose |
|---|---|---|
| `club_customer_refund_events` | confirmed customer settlement event | R only |
| `club_supplier_recovery_events` | confirmed supplier credit event | K only |
| `club_profit_correction_events` | correction version per order | immutable corrected profit delta |
| existing points ledger | original award and correction events | reverse/recover points using original policy snapshot |

The new ledgers must not reuse `wallet_transactions` as a partial-refund event store, and must not weaken its existing uniqueness protection.

## 4. Points and tier correction

- Preserve the original order's policy version, pre-order tier, and earn rate.
- Recompute the corrected order profit from immutable original snapshots and all confirmed R/K events.
- Apply only the incremental difference from the previously posted corrected profit.
- Positive corrections can earn points only under the original order policy snapshot.
- Negative corrections reverse previously awarded points. If some points were already spent, use the separate recovery-due ledger; never make spendable points negative.
- Future positive earnings settle recovery due before adding spendable points.
- Tier snapshots are recalculated from corrected signed realized-profit events over the rolling 365-day window.
- Customer refunds and supplier recoveries arriving late must create new correction events; never rewrite the original order award.

## 5. Atomicity and concurrency

A trusted server function, once authoritative evidence sources exist, must:

1. Validate source authenticity and event finality.
2. Lock the order and its club account in a documented global lock order.
3. Insert the source event with unique provider-event and idempotency keys.
4. Recompute cumulative R/K with exact decimal arithmetic and original FX snapshots.
5. Reject over-refund, over-recovery, cross-order, cross-user, cross-supplier, or currency mismatch.
6. Append a profit correction event only when the corrected value changes.
7. Append the corresponding points reversal/earning and recovery-due events atomically.
8. Return the prior result on an exact replay; reject reuse of an idempotency key with a different payload.
9. Roll back every write if any guard fails.

No network request to a supplier may occur while holding database locks. Evidence ingestion and ledger application must be separate, with verified evidence handed to the transaction.

## 6. Required disposable PostgreSQL tests

- Two or more independent partial customer refunds aggregate correctly.
- Refund total exactly equal to original paid amount succeeds; one cent over fails.
- Duplicate provider event and exact replay are idempotent.
- Same idempotency key with altered amount/currency/order fails.
- Refund linked to wrong user/order/payment fails.
- Supplier recovery event cannot be created from a customer refund reference.
- Pending/unconfirmed supplier credit is ignored.
- Supplier credit in another currency requires its own immutable conversion snapshot.
- Customer refund and supplier recovery arriving in either order yield the same final profit.
- Concurrent partial refunds cannot exceed original payment.
- Concurrent supplier recovery events cannot exceed verified recoverable cost.
- Profit correction and points/recovery-due correction roll back together.
- Existing one-`order_refund`-per-order index remains present and unchanged.
- Existing supplier-failure full-refund contract remains unchanged.
- No production RPC or production database is used by these tests.

## 7. Release blockers

Do not implement or enable the production correction RPC until all are true:

- An authoritative customer refund settlement source is identified and verified.
- An authoritative, authenticated, order-linked supplier recovery source is identified and verified.
- Evidence identity, finality, currency, and reversal/chargeback semantics are documented for both sources.
- The separate event ledgers and atomic correction pass disposable PostgreSQL concurrency and rollback tests.
- Security review confirms only trusted server ingestion can create confirmed evidence.
- A separate explicit production rollout approval is given.

Until then, completed/partial refunds must not alter BARAN CLUB profit, tier, or points. Existing supplier-failure refund behavior remains separate and unchanged.

## HomsCard supplier-recovery source review (2026-12-19)

Repository evidence review found the current dispatch adapter calls the supplier order endpoint `/order.php` and uses `/check.php` to resolve an existing supplier order UUID. Its rejection response reports that BARAN refunded the customer's wallet; it does not carry a supplier-originated credit transaction, returned-cost amount, credit-note identifier, or final settlement proof.

The supplier-engine design documents a read-only `getBalance()` capability and aggregate balance snapshots. Those snapshots are not attributable to a particular order and cannot prove that a specific supplier cost was returned. No order-linked HomsCard refund/credit endpoint or authenticated final credit event is documented in the inspected repository paths.

Consequently, the supplier recovery amount remains zero for reward/profit correction until an authoritative HomsCard source is identified and verified. Do not infer recovery from:
- a customer wallet refund;
- a supplier order rejection or status lookup;
- an aggregate balance increase or balance snapshot;
- a support message, promise, or unfinalized credit note.

Required next evidence: HomsCard's official API documentation or authenticated supplier-side transaction record showing a final credit, exact supplier order reference, amount, currency, and immutable event/reference ID. This is a release blocker, not permission to contact the supplier or change production.

## Official HomsCard API documentation review (2026-12-19)

The current public HomsCard reseller API documentation adds an important distinction:

- Authenticated `GET /reseller/check.php` returns the exact `order_id`, caller `order_uuid`, `price`, and status.
- The documented status `cancelled` means the supplier order failed and the amount was automatically returned to the reseller's HomsCard balance.
- Immediate supplier error `114` is documented as supplier rejection with the amount returned to the reseller balance.
- The documented `price` field is the total amount deducted for the supplier order, expressed in USD with eight decimal places in the order response.

This provides a documented provider-side recovery signal for a **failed/cancelled supplier order**, provided BARAN verifies the response came from the authenticated HomsCard API and binds it to the exact persisted `supplier_order_uuid`, supplier `order_id`, original order, and amount. A read of aggregate `profile.php` balance alone remains insufficient.

Crucial boundary: this documentation does **not** describe a refund/credit endpoint for an already-completed supplier order, nor does it say that a completed order can later be cancelled/refunded. Therefore it does not establish supplier recovery for a BARAN customer refund on an already-completed order. For completed-order/partial customer refunds, supplier recovery remains `K=0` unless HomsCard supplies a separate authoritative post-completion credit record or endpoint.

Do not retrofit this failed-order evidence into the completed-order refund flow. Preserve the existing supplier-failure refund path and its wallet idempotency contract. A future adapter may separately record provider-confirmed cancelled-order balance recovery, but only after its own isolated tests and explicit review; this documentation finding alone does not authorize production changes.

Official source: HomsCard reseller API documentation, sections for order response, check response, and order lifecycle: https://homscard.com/api-docs.php

## Immediate rejection financial semantics — code-level cross-check (2026-12-19)

The production gateway currently classifies error codes `100, 103, 109, 110, 112, 113, 114` as confirmed supplier rejections and calls the existing `baran_supplier_finalize_order(p_result='failed')` path. That customer-refund behavior is intentionally left unchanged.

The official HomsCard API documentation gives a stronger financial statement for **code 114 only**: the supplier rejected the request and the amount was returned to the reseller balance. It separately says a later `cancelled` order has its amount automatically returned. The documentation describes codes 100, 103, 109, 110, 112, and 113 as validation/availability/quantity/balance errors, but does not explicitly state that an amount had first been debited and then credited back for each of those codes.

Therefore the evidence classification for any future supplier-recovery ledger must be:

| Provider result | What is proven | What must not be inferred |
|---|---|---|
| `check.php` status `cancelled` for the exact saved UUID/order ID, with matching provider price | HomsCard says the failed order amount was automatically returned | No proof for a different order or an already-completed order |
| Immediate error `114` | HomsCard explicitly says the amount was returned to reseller balance | Do not infer the returned amount from a customer refund; bind it to the attempted supplier order and its authoritative price |
| Immediate errors `100, 103, 109, 110, 112, 113` | Supplier rejected the request for the documented reason | No explicit evidence in the docs of a debit-then-credit event or returned amount; do not manufacture a positive recovery event |
| Timeout, HTTP 5xx, code `102`, missing/malformed check result, or `pending` | Outcome is unresolved | Never refund/credit supplier cost based on uncertainty |

For cancelled orders and code 114, the evidence adapter still needs to bind the authenticated provider response to the persisted BARAN order, exact `order_uuid`, HomsCard `order_id` where supplied, and provider `price` (USD, eight decimal places). Reject missing/mismatched identifiers, unexpected currency, malformed/non-positive price, stale or non-final status, and duplicate provider events. Keep exact supplier cost and the supplier's returned amount as separate facts.

The current production gateway's grouped rejection predicate and finalizer were inspected but **not modified**. This document does not assert that a supplier-recovery ledger already exists. The existing customer refund flow remains as-is; the future CLUB completed-order refund correction remains blocked until a distinct completed-order supplier-credit source exists.

Source: official HomsCard API docs, order response, check response, lifecycle and error-code sections: https://homscard.com/api-docs.php

## Failed-order finalizer implementation cross-check (2026-12-19)

The current repository migration for `baran_supplier_finalize_order` confirms the production failure path:

- It locks the BARAN order and `order_fulfillment`, then verifies the latest supplier attempt UUID matches the saved `supplier_order_uuid`.
- For `p_result='failed'`, it marks the attempt and fulfillment failed, sets customer `refund_status='pending'`, and calls `baran_refund_failed_supplier_order(order_id, reason)`.
- The failure branch does not persist the HomsCard `order_id`, provider `price`, cancelled-state response, or a supplier-balance credit event. For immediate rejection the gateway passes the reason string, not a supplier credit receipt.
- For `p_result='unknown'`, it leaves the order awaiting supplier and explicitly returns `refunded=false`; this behavior must remain unchanged.
- For successful settlement, the finalizer stores supplier reference, actual supplier cost, currency, and exchange-rate snapshot. Those success fields are not evidence of a later supplier credit.

This confirms the existing finalizer is a **customer refund/failure finalizer**, not a supplier-recovery ledger. Do not overload `supplier_reference` or `failure_reason` as proof of returned supplier funds. Any future evidence adapter must store the authenticated HomsCard response as a separate immutable supplier event, linked to the exact BARAN order/attempt UUID and the provider order/price when available.

The source was reviewed in `supabase/migrations/20261128010000_homscard_supplier_cost_precision.sql`; no migration or production function was changed.

## Isolated failed-supplier recovery evidence contract (2026-12-19)

Added `tests/baran-club/sql/failed-supplier-recovery-evidence.contract.integration.sql` and wired it into the disposable PostgreSQL workflow. This is a synthetic contract model only; it is not a production schema, adapter, RPC, or evidence-ingestion implementation.

The model accepts only two narrowly scoped cases:
- A final `check.php` `cancelled` result tied to the exact persisted BARAN supplier UUID, exact HomsCard order ID, authenticated source, and provider price matching the recorded attempted debit.
- Immediate error `114`, only when an authenticated response provides a verifiable positive USD amount matching the recorded attempted debit and the attempt itself is recorded as `rejected_114`.

It rejects mismatched UUID/order/price, missing or non-positive amount, unexpected/null currency, unauthenticated evidence, non-final/pending status, unrelated rejection codes, altered replay payloads, and event-history mutation. Exact replay returns the original event. The model uses a boolean authentication fixture; real HMAC/API-token verification, raw response retention, provider event identity derivation, immutable FX provenance, and integration with the existing failed-customer-refund transaction are deliberately **not implemented**.

Important safety boundary: this model does not itself post supplier recovery into BARAN profit, CLUB points, wallet, or balances. It only specifies what a trusted adapter would need to prove before such a separate transaction could be designed. The existing failed-supplier customer refund path remains unchanged. No production changes were made.


## Production adapter gap — authoritative fields are currently discarded (2026-12-19)

A focused read-only code trace of the current production gateway and shared parser found an additional concrete blocker between the HomsCard API contract and any future recovery ledger:

1. The function parseHomsCardCheck() recognizes cancelled, but its returned object contains only kind, supplierOrderId, and a reason. It does **not** carry the provider's price, raw status row, or a provider-event identity into the caller.
2. The function homscardSettleOrder() handles parsed.kind === "failed" by calling baran_supplier_finalize_order(p_result='failed') with p_supplier_reference and a human-readable reason. It does not persist the cancelled response's provider price or a distinct immutable supplier-credit event.
3. For immediate rejection, dispatchHomsCardOrder() passes only the numeric error code and a display reason to finalizeRejected(). The gateway callback then calls the same failed finalizer with a text reason. It does not pass the authenticated response body, a provider price, or a provider event key.
4. The current finalizer's failed branch is the customer-wallet refund path, not supplier recovery. A supplier_reference or reason string cannot be upgraded into proof of returned supplier funds.
5. The shared `normalizeHomsCardCreate()` cancelled branch constructs a normalized row using the exact outbound UUID, but deliberately retains only status and a bounded supplier order ID; it drops any response `price`. This is sufficient to route the existing failed-order handling, but it is not a supplier-credit receipt. An adapter-level regression test now locks this distinction down.

Consequently, even the two provider cases whose documentation describes an automatic return (cancelled and immediate 114) are **not currently captured with sufficient structured evidence by the production adapter**. The isolated test's boolean authenticated_source and supplied provider_price_usd are test inputs, not values presently proven and persisted by production code.

### Minimum safe adapter work — not authorized or implemented

Before any supplier-recovery posting is considered, a separately reviewed implementation would need to:

- Preserve the exact authenticated HomsCard response envelope and relevant headers/response metadata in a restricted immutable evidence record, with secrets redacted and bounded retention.
- For cancelled, bind exact BARAN order ID, persisted supplier UUID, HomsCard order ID, status, and provider price from the same /check.php response.
- For immediate 114, retain the exact error code and provider response fields that establish the returned amount; if the API response does not provide an independently verifiable amount, record the rejection but do not create a positive recovery amount.
- Derive a stable event identity from documented provider identifiers plus the exact attempt, and enforce idempotency under concurrent delivery.
- Keep provider-returned amount separate from original supplier cost and customer refund. Reconcile currency and immutable FX provenance before profit correction.
- Ensure the existing failed-customer-refund transaction remains behaviorally unchanged, and do not infer supplier recovery from its wallet row or aggregate balance changes.
- Add contract tests against captured, redacted official response fixtures and an adapter-level test using the real parser/dispatcher code before any production migration/RPC is proposed.

### Evidence-store access-control contract — design only

The evidence record is a restricted security/audit object, not a general admin data source.

| Principal | Allowed | Explicitly denied |
|---|---|---|
| Trusted server ingestion | Invoke one narrow validation/append function after matching the persisted supplier attempt and provider response | Direct table writes, updates/deletes, arbitrary amount input, profit/points posting |
| BARAN owner/admin | Read a narrow, audited projection needed for investigation | Raw response bodies, API credentials, player IDs, delivery values, editing/deleting evidence, manually confirming supplier recovery |
| Customer/authenticated non-admin | No access | Any evidence read/write |
| anon/public | No access | Any evidence read/write |
| Browser/client bundle | No endpoint, table, or service-role key | All evidence ingestion and evidence queries |

Implementation constraints for a future production design:
- Put the evidence table in a private schema, enable and force RLS, and revoke default PUBLIC/anon/authenticated privileges. Do not expose it through PostgREST.
- Prefer no direct table privileges even for the application service role. Expose a narrowly scoped `SECURITY DEFINER` ingestion function owned by a non-login migration owner; fix its `search_path`, fully qualify objects, validate caller context, and grant EXECUTE only to the trusted server role.
- The ingestion function may append evidence only. It must not write wallet transactions, supplier balances, realized-profit events, points, tiers, or recovery-due rows.
- Expose admin investigation through a separate read-only function that checks the authenticated server-verified owner/admin claim. Return only allowlisted metadata and masked references; never raw body, API token, HMAC secret, player ID, or delivery result.
- Record every admin read request through a separate append-only access-audit stream (actor, timestamp, purpose/case reference, requested order scope, and number of evidence rows returned). Record the request even when it returns zero rows; do not make audit coverage depend on finding an evidence row. Do not let the reader function change evidence.
- Keep retention and deletion policy explicit. Financial audit evidence must not be silently edited or deleted; any legally required purge must be a separately authorized, audited retention operation, not a normal admin control.
- Require two-person review for any future transition from evidence to financial correction. Evidence ingestion alone never posts K, corrects profit, or changes points.
- The ACL integration test is a disposable PostgreSQL role simulation. It proves intended grants/function boundaries only; it does not prove production Supabase JWT claims, RLS configuration, or deployment correctness.

### Retention, privacy, and legal-hold policy — open gate

No fixed retention duration is approved in this project. The applicable business/legal jurisdiction and accounting-record schedule have not been established here, so do not hardcode a number of years or assume that a general supplier API log is itself the statutory accounting record.

Conservative design requirements:
- Retain only the allowlisted evidence fields needed to connect one supplier attempt to one final provider event and support an audit. Do not retain full response bodies, player IDs, delivery results, API credentials, signatures/secrets, or unrelated headers.
- Keep the evidence event and access-audit event append-only during the approved retention period. Normal admin controls must not edit, delete, or shorten retention.
- Before implementation, the owner/accounting and privacy/legal reviewer must approve a written retention schedule covering evidence events, access-audit events, backups, legal holds, and dispute windows for the actual operating jurisdiction(s).
- A legal hold suspends scheduled disposal for the affected records and must itself be recorded as an append-only event with actor, reason/case reference, scope, and timestamp.
- When an approved retention period expires and no legal hold applies, disposal must be a separate privileged, dual-approved, audited maintenance process. It must not be callable by the normal admin UI or evidence-ingestion function.
- If a privacy/erasure request applies, evaluate the exact legal basis and accounting-retention obligations first. Prefer minimization or redaction of unnecessary personal data while preserving the minimum legally required financial evidence; do not promise blanket deletion or indefinite retention without that review.
- Record the assurance level accurately: a SHA-256 digest proves later byte equality against a retained digest, not who authored the response. The current HomsCard API docs do not specify response signing.

**Release gate:** do not implement production storage, retention jobs, purge functions, or admin evidence screens until the jurisdiction-specific schedule, legal-hold workflow, and two-person disposal approval are signed off. This section is a proposal, not legal advice or an approved retention period.

### Proposed minimal evidence envelope — design only

For a future server-side adapter, retain an allowlisted evidence envelope rather than logging the full supplier response:

- BARAN order ID, immutable supplier-attempt ID, exact persisted supplier UUID, supplier ID.
- HTTP method and exact endpoint path/query (with secrets and sensitive query values removed), response HTTP status, content type, and server-received timestamp.
- HomsCard API credential key identifier/fingerprint only; never API token, HMAC secret, or signature secret.
- Outbound request-body hash and request HMAC timestamp/signature metadata only if useful for audit; never persist player IDs or raw request bodies in the evidence record.
- For a final `check.php cancelled` row: exact provider `order_id`, `order_uuid`, `status`, `price`, `quantity`, and `created_at`, after strict schema/type validation.
- For immediate `114`: code and message classification, plus amount/currency/provider transaction reference only if HomsCard actually returns them in a documented, verifiable response. With the currently documented generic error shape, this means **no positive K amount**.
- SHA-256 hash of the exact raw response bytes as received, plus a separately stored redacted/allowlisted parsed projection. Do not retain `delivery` values, player identifiers, full raw payloads, or unrelated response headers.
- A stable internal event key derived from the exact supplier-attempt ID and the raw-response fingerprint; provider event ID remains null unless the provider supplies one. Exact replay is idempotent; a different fingerprint for the same attempt is an anomaly requiring review, not a second credit.

Assurance statement: this would be a server-observed response over HTTPS from an API call authenticated with the HomsCard credential. Since the current documentation does not describe a HomsCard response signature, it is **not cryptographic provider non-repudiation**. The audit record must say so explicitly. Request-side HMAC metadata cannot upgrade the response into a signed provider statement.

This envelope is a proposed design contract only. It is not implemented, does not call HomsCard, and does not change logging or data retention in production.

This is a read-only implementation finding and a release blocker, not a request to change the gateway. No production code, database, grants, supplier calls, wallet, order, or refund path was changed.

### Transport-layer evidence limitation

The same trace also checked the outbound request wrapper:

- It sends the HomsCard API token over HTTPS and optionally signs the outbound request with HMAC-SHA256 using timestamp, method, path, and request body.
- That HMAC is a signature on BARAN's **request**; it is not a HomsCard signature on the response and must not be described as response authentication.
- The wrapper reads response.text(), parses JSON, then returns only http_status and payload. The raw response bytes and response headers (including any provider request/correlation ID) are discarded for order calls.
- Existing diagnostic logging is intentionally limited to invalid product-catalog responses and excludes raw payloads and secrets. Do not broaden that logging to order responses, player IDs, or customer data.

### Official API documentation precision — cancelled versus immediate 114

The current official HomsCard API documentation was rechecked on 2026-12-19:

- The `check.php` example for a final order row explicitly includes `order_id`, `order_uuid`, `price`, and `status`. Its lifecycle section says `cancelled` means the amount was automatically returned to reseller balance. This gives a documented amount-bearing, order-linked candidate evidence shape, subject to capturing the exact authenticated response and retaining its transport context.
- The error-code table says immediate error `114` means the supplier rejected the order and the amount returned to balance. However, the documented generic error response contains only `status` and `error.code/message`; it does not specify a returned `price`, provider `order_id`, currency, or provider transaction ID for this error.
- Consequently, documentation supports the fact of an automatic return for error 114, but does **not** document a machine-readable exact credited amount in that error response. The attempted local quote or a later aggregate balance delta is not a substitute for an order-linked provider credit amount. Until HomsCard exposes a verifiable amount/transaction reference for 114, record the rejection as a failed-order event only and do not post a positive supplier-recovery amount (K) from it.
- The isolated evidence contract's 114 positive-amount case is a future contract possibility, not a claim about the current documented production response shape. Its current test fixture must not be interpreted as proof that the real 114 response contains that field.

Source rechecked: https://homscard.com/api-docs.php (order response, check response, lifecycle, HMAC, and error-code sections).

Therefore, the current adapter has a TLS/API-token transport context but no persisted response envelope or provider correlation metadata for later financial audit. A future restricted evidence store should capture only the minimum redacted response material needed to prove the provider event, with token/signature/request secrets excluded. If HomsCard does not provide a response signature or stable event ID, the design must explicitly document the assurance level and derive replay protection from the exact persisted attempt plus immutable response fingerprint; it must not pretend that request-side HMAC authenticates provider-side content.
