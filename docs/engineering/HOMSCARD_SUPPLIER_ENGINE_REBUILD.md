# BARAN HomsCard Supplier Engine — Phase 1 Architecture Baseline

Status: design baseline only. This document does not change checkout, supplier configuration, wallet balances, product prices, catalog mappings, cron jobs, or production data.

## Why this work exists

HomsCard behavior is split across several independent layers:

1. `baran-order-gateway` authenticates the customer, validates purchase controls, calls the selected checkout RPC, then dispatches to HomsCard `/order.php` and reconciles through `/check.php`.
2. `baran_create_homscard_selected_order` in Postgres validates product, supplier mapping, purchase controls, audit/page evidence, cached supplier price, input schema, sale-price margin, supplier config, wallet debit, and calls the preparation function.
3. `baran_supplier_prepare_order` chooses a supplier mapping, checks integration/execution state and a balance snapshot no older than ten minutes, then creates the prepared attempt and queues dispatch.
4. `baran-homscard-connector` is an admin-authenticated read-only profile/catalog/page-audit connector. A successful profile read records health and balance snapshots; it does not create supplier orders.
5. `baran-homscard-catalog-sync` maintains the cached catalog on its own schedule.
6. Admin UI is split between general supplier management in `admin-operations.js` and HomsCard-specific catalog/audit/account tools in `homscard-admin-workspace.js`.

This separation is not inherently wrong, but the contracts and ownership of each validation are not centralized. The same product is represented by API catalog data, catalog cache, supplier mapping, and historical page-audit evidence. A checkout can therefore reject a product even when current catalog data appears valid.

## Verified production observations at baseline

- The HomsCard catalog sync job is scheduled every 30 minutes and recent sync runs were successful with 606 products.
- The order reconciliation job is scheduled every minute.
- No active cron job matching HomsCard, supplier, or balance was present in `cron.job` at inspection time.
- `baran_supplier_prepare_order` requires a supplier balance snapshot within the previous ten minutes. It accepts snapshot status `ok` or `low`, then separately checks whether the balance covers estimated cost.
- The admin connector's `profile` action writes a balance snapshot after a successful profile response. Thus the ten-minute gate currently depends on an on-demand profile check unless another unlisted caller is introduced.
- `baran_create_homscard_selected_order` checks a successful historical page-audit record and its page text/parameter evidence, then separately validates the mapped unit cost against the recent catalog cache. This is multiple evidence sources in one checkout decision.
- The checkout function raises an exception when preparation returns `queued=false`. Because this occurs inside the same transaction, order/wallet writes roll back; the pre-attempt rejection is not necessarily preserved as a durable supplier-attempt record.
- The gateway's dispatch path is distinct from the read-only admin connector: it creates orders through `/order.php`, checks existing UUIDs through `/check.php`, and treats uncertain responses as pending rather than blindly resending or refunding.
- The HomsCard admin experience currently spans a generic supplier card/list and a separate HomsCard workspace with profile snapshot, catalog, page audits, and controls. This creates a split operator experience.

## Target architecture

### A. One supplier contract

Define a provider-neutral contract consumed by the purchase orchestrator:

- `getHealth()`
- `getBalance()`
- `getCatalogPage(cursor)`
- `validateProduct(sku, quantity, customerInput)`
- `createOrder(idempotencyKey, sku, quantity, customerInput)`
- `getOrder(idempotencyKey/providerReference)`

The HomsCard adapter owns HTTP paths, authentication/signatures, provider response parsing, and provider error-code mapping. The orchestrator owns BARAN policy, wallet/ledger safety, lifecycle, and customer-facing states. Provider-specific details must not leak into general checkout code.

### B. Canonical product evidence

Establish a single versioned normalized catalog record per provider SKU:

- provider SKU and provider product identity
- normalized name/category
- availability with explicit `available | unavailable | unknown`
- unit cost and currency
- product type and quantity bounds
- required customer input schema
- provider catalog fetched-at/version/hash

The current catalog cache becomes the canonical current supplier evidence. Historical page audits remain diagnostic evidence only. They must not block checkout unless a specific required field cannot be obtained from the API contract and has an explicit, reviewed fallback policy. No field may be guessed.

### C. Explicit freshness policies

Separate freshness rules by data type:

- Product catalog freshness
- Account/balance freshness
- Order status freshness

Do not use one arbitrary ten-minute rule for all supplier data. Balance policy must be explicit, observable, and renewed automatically through an authenticated server-side read-only balance poll. If the supplier API is unavailable or the snapshot is stale, fail closed with a precise reason; never assume a cached balance is current. Do not add a schedule until provider rate limits, credentials, deployment, alerting, and failure behavior are verified.

### D. Durable order lifecycle

Use one durable state machine:

`validated -> reserved -> dispatching -> accepted/unknown -> completed/failed`

- Persist a dispatch intent and stable idempotency key before the external call.
- Send only once for a given idempotency key.
- On timeout/connection loss, query the same provider reference/UUID before deciding.
- Never auto-refund an uncertain order.
- Finalize and refund only after authoritative provider evidence and an idempotent ledger operation.
- Keep provider attempts and validation rejections durable, including failures before an attempt is dispatched.

### E. Unified observability

Every rejection/failure must have a durable event with:

- order/request correlation ID
- lifecycle stage
- stable internal reason code
- safe provider HTTP status/error code
- SKU and mapping identity
- catalog version/fetched-at
- balance snapshot ID/age/status (never credentials)
- retryability and operator action
- timestamps

The admin panel should show the exact blocking stage, not a generic supplier error.

## Phase gates and implementation order

### Phase 1 — Contract and regression baseline (this PR)
- Document current call graph and invariants.
- Add tests that pin the no-regression boundaries before implementation.
- No production schema, cron, price, wallet, checkout, or supplier setting changes.

### Phase 2 — Evidence and validation consolidation
- [Initial implementation in review] Add one pure shared catalog normalizer used by scheduled sync and the read-only admin connector.
- Preserve unknown availability and product type; reject malformed identities, invalid prices, empty catalogs, and duplicate SKUs.
- Regression tests cover the canonical contract and both consumers. This is catalog normalization only; product-type, quantity-bound, and customer-input validation remain separate follow-up work.
- The current implementation is not accepted until the full regression and all Edge Function type-checks pass.
- Remove historical page-audit data from purchase authorization only after parity tests prove every currently approved SKU retains the same required input semantics.
- Keep the existing checkout implementation as the production path until a separately reviewed cutover.

### Phase 3 — Balance health service

**Implementation in this PR (pending protected checks and production migration/deployment):**

- HomsCard's official reseller API documentation specifies `GET /reseller/profile.php`, returns balance and currency, documents a limit of 120 requests/minute/key, and provides `Retry-After` on HTTP 429. A five-minute poll is one request per five minutes, far below that limit.
- The worker is server-only and accepts only a Vault-HMAC-signed cron payload. It uses a dedicated verifier bound to the exact `/functions/v1/baran-homscard-balance-poll` path; the existing catalog/reconciliation signature verifiers are not reused.
- Supplier credentials remain in Supabase secrets. The worker reads only the HomsCard profile endpoint over HTTPS; the endpoint builder rejects any host/path other than the configured HomsCard reseller profile route.
- Successful responses are normalized and stored through the existing balance/health RPCs. Failed responses create a durable `balance_check_failed` event without advancing `last_balance_check_at`; 429 pauses future polling until the bounded `Retry-After` deadline.
- The scheduler runs every five minutes. It continues to monitor when execution is disabled, but skips when the supplier integration itself is disabled.
- The checkout ten-minute balance freshness and sufficiency gates are unchanged. If polling fails long enough for the snapshot to become stale, checkout remains fail-closed.
- No supplier order, order status settlement, wallet, price, margin, mapping, or purchase-control mutation is part of this worker.

The code and migration are not production-active until the PR's protected checks pass and the separate production migration/function deployment is verified.

- Implement a server-only read-only balance poll using the existing secret store and provider API.
- Verify provider rate limits and error semantics.
- Add a schedule with bounded retries, stale/failed alerts, and a manual fallback.
- Do not weaken the balance sufficiency check.

### Phase 4 — Durable order orchestration
- Separate validation rejection logging from the wallet/order transaction.
- Make dispatch intent, provider idempotency, status reconciliation, and ledger finalization explicit.
- Prove timeout-after-acceptance and duplicate-request cases in tests.
- Cut over only after regression, staging, and protected mobile smoke tests.

### Phase 5 — HomsCard admin workspace
- Make one dedicated HomsCard supplier card the entry point.
- Put connection/health, balance freshness, catalog sync, mapping health, purchase controls, and audit history into clearly separated sections/tabs.
- Keep generic supplier directory read-only and free of HomsCard operational buttons.
- Lazy-load catalog and audit data; profile/health summary must not trigger full catalog or page-audit work.
- Clearly label read-only actions versus actions that change purchase eligibility.
- Do not expose supplier details to customers.

### Phase 6 — Release and future-provider contract
- Run all supplier, checkout, wallet, duplicate-order, refund, and mobile regression suites.
- Verify Free Fire/PUBG/telecom/wallet paths unchanged.
- A future provider must pass the same contract tests before activation; it must not copy the HomsCard checkout logic.

## Non-negotiable invariants

- No price, markup, exchange-rate, or product visibility changes in this refactor.
- No wallet balance or ledger mutation except the already-approved checkout/refund lifecycle.
- No real supplier order in automated tests.
- No automatic resend after an ambiguous external response.
- No bypass of balance sufficiency, product availability, input validation, or purchase-control gates.
- Do not merge a phase that fails any protected required check.
- Production changes are separate, reviewable migrations/deployments with rollback plans.

## Acceptance criteria

The redesign is complete only when:
1. Each product's purchase decision is reproducible from one normalized catalog version and one explicit policy version.
2. Balance freshness is maintained automatically and visible to operators.
3. Every blocked purchase has a durable reason record.
4. Every external dispatch has one durable idempotency identity and cannot double-charge/double-ship on retries.
5. A timeout is resolved by provider lookup before any retry/refund.
6. HomsCard operations are managed from one clear admin workspace.
7. Existing customer purchase paths pass all protected regression and real-mobile checks without price or wallet changes.
