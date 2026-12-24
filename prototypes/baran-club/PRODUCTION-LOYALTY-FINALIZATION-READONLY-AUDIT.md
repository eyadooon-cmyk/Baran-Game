# BARAN CLUB production finalization and legacy loyalty trigger audit

Date: 2026-12-20  
Scope: read-only inspection of the live Supabase production schema and deployed function definitions.  
Project: `Baran-Game` (`yabpmdzsiuyxxkcqakfs`).  
Boundary: no production DDL/DML, migration, function deployment, trigger change, order mutation, purchase, supplier request, or wallet action was performed.

## Executive finding

The live order-completion path is **not yet wired to the new BARAN CLUB engine**.

The deployed `public.baran_supplier_finalize_order(uuid,text,text,numeric,text,text)` function records supplier outcome and, on success, updates `order_fulfillment` then `orders.status='completed'`. The BEFORE UPDATE trigger `baran_sync_completed_order_finance` is enabled and validates the fulfillment cost and posts the existing USD/SYP finance entries. The AFTER UPDATE trigger `baran_award_order_loyalty_points` is installed but its live `tgenabled='D'` state is **disabled**; it does not currently run for order completion.

There is no call from the deployed supplier finalizer or finance trigger to the new draft `baran_club_private.award_completed_order(uuid)`. A separate read-only catalog check confirmed the `baran_club_private` schema, `baran_club_get_my_membership()`, and `baran_club_private.award_completed_order(uuid)` do not exist in production. The new BARAN CLUB SQL in this PR remains isolated draft code.

## Exact live trigger map

On `public.orders`:

- `baran_sync_completed_order_finance`: BEFORE UPDATE OF status; runs `public.baran_sync_completed_order_finance()`.
- `baran_award_order_loyalty_points`: AFTER UPDATE OF status, when status becomes `completed`; trigger is installed but **disabled** (`tgenabled='D'`), so it currently does not run.
- Other status triggers observed: `baran_notify_order_update`, `trg_notify_admin_order_failed`, and `trg_qualify_customer_referral`.

On `public.order_fulfillment`:

- `baran_require_paid_order_before_fulfillment`: BEFORE INSERT OR UPDATE OF dispatch_state; runs `private.baran_require_paid_order_before_fulfillment()`.

## Existing legacy points award behavior

The installed legacy `public.baran_award_order_loyalty_points()` function (its trigger is disabled in production):

1. Runs when an order first changes to `completed`.
2. Has a hard-coded product-category allowlist: `game`, `ai`, `vpn`, `app`. Other categories return without points.
3. Requires completed supplier fulfillment and a recorded supplier cost; SYP costs are converted using the fulfillment FX snapshot.
4. Computes points using sale value and realized profit with legacy lifetime-earned multipliers and legacy caps.
5. Writes to `public.loyalty_transactions` and `public.customer_loyalty`, with one earn transaction per order.

This is not the new BARAN CLUB policy. It is not the new all-automatic-categories rule, does not use the new rolling-365-day realized-profit tier ladder, and uses a separate legacy points ledger. The function remains installed, but its associated production trigger is disabled at the time of this audit.

## Critical double-award / migration hazard

Do **not** re-enable the legacy trigger or add `baran_club_private.award_completed_order(uuid)` as an `orders.status='completed'` trigger without a reviewed cutover. The legacy trigger is currently disabled, but its function and trigger object remain installed. Re-enabling it alongside a new award path could cause duplicate awards in separate ledgers.

Before any production integration, a separately reviewed cutover must define:

- the exact permanent retirement/replacement strategy for the already-disabled legacy award trigger/function;
- preservation and read-only treatment of historical `loyalty_transactions` / `customer_loyalty` balances;
- how old points are reconciled, migrated, or explicitly kept separate;
- one authoritative award event per order across the old and new systems;
- rollback behavior that cannot re-award or duplicate points;
- an audited deployment order that preserves the existing checkout, supplier finalization, finance, and refund paths.

No legacy trigger was disabled or modified during this audit.

## Existing finance posting behavior

The live `public.baran_sync_completed_order_finance()` trigger:

- rejects changing a completed order back to a non-completed status;
- requires a fulfillment row with supplier total cost, USD/SYP cost currency, and positive supplier FX;
- converts supplier cost to USD and SYP using the stored fulfillment FX;
- posts one USD and one SYP `admin_finance_entries` row, protected by the existing unique order/currency conflict target;
- writes an admin audit record.

This finance trigger does not award BARAN CLUB points and must not be casually replaced or bypassed.

## Existing supplier finalizer behavior

The live `public.baran_supplier_finalize_order(...)` function:

- locks the order, fulfillment row, and latest supplier-attempt row;
- validates supplier UUID mapping against the stored fulfillment row;
- treats `unknown` as awaiting reconciliation without refund or resend;
- routes confirmed supplier failure through the existing `baran_refund_failed_supplier_order` path;
- on success validates supplier reference, unit cost, currency, and order FX;
- records supplier cost and fulfillment success, then updates order status to completed.

The order status update fires the enabled finance trigger and other enabled status triggers. The legacy-loyalty trigger object is present but disabled, so it does not fire. The finalizer itself contains no BARAN CLUB award call.

## Existing isolated release gate and remaining verification

The PR already contains `tests/baran-club/sql/legacy-loyalty-exclusivity.integration.sql`, wired into `.github/workflows/baran-club-postgres-integration.yml` as **Verify legacy loyalty trigger exclusivity release gate**. It creates a disposable trigger with the exact legacy trigger name, proves the guard rejects an enabled trigger, disables the simulated trigger, proves the guard then passes, and removes the fixture. This is a useful CI guard, but it does not connect to or alter production and does not by itself prove a production cutover.

The exact supplier-finalizer, finance-trigger, and failed-supplier-refund reproduction already exists in `tests/baran-club/sql/production-finalizer-contract.integration.sql` and runs in the same disposable PostgreSQL workflow as the separate legacy-loyalty exclusivity gate. The latest code-head PostgreSQL workflow completed successfully for both steps. These are isolated contract tests, not production execution.

The remaining implementation stage must stay branch/CI-only and must:

1. Keep the existing legacy-exclusivity release gate and make its requirement explicit in release documentation: the live legacy trigger must remain disabled or be formally retired in a separately approved cutover before any new award path is enabled.
2. Assert that the proposed cutover cannot award both legacy and new points for the same order, ideally by combining the finalizer reproduction with the legacy-trigger gate in one end-to-end disposable scenario.
3. Assert that automatic products from current and future categories can earn under the new policy after the cutover, while the retired BARO/manual catalog remains excluded.
4. Preserve supplier failure, unknown result, duplicate finalization, finance idempotency, and existing one-refund-per-order behavior.
5. Verify old customer loyalty data remains untouched until a separately approved reconciliation plan exists.
6. Keep production grants, functions, triggers, migrations, orders, wallets, prices, and supplier paths unchanged.

## Current decision boundary

This audit is evidence and design documentation only. It does not authorize a migration, trigger disablement, new production RPC, checkout change, points award, coupon redemption, or customer-facing launch. PR #775 remains draft until the remaining production-parity and legacy-cutover work is completed and reviewed.


## Combined supplier-finalization + CLUB award + legacy-exclusivity integration — 2026-12-20

- Extended `tests/baran-club/sql/production-finalizer-contract.integration.sql` so the same disposable PostgreSQL scenario now installs a probe trigger using the exact legacy trigger name, proves the release guard blocks while it is enabled, disables it, and installs a test-only AFTER status-transition trigger that calls the isolated `baran_club_private.award_completed_order(uuid)`.
- The captured `public.baran_supplier_finalize_order` success path updates fulfillment with `supplier_status='completed'`, `dispatch_state='succeeded'`, verified supplier cost/currency/FX, then changes the order to `completed`. The test CLUB trigger runs after that transition.
- The combined assertions require exactly one CLUB earn ledger row and one realized-profit event, zero legacy-trigger probe rows, future/unknown product category inclusion (category is analytics only), and idempotent repeated award invocation.
- A BARO/manual fixture without verified supplier fulfillment is rejected by the earning function and produces no CLUB ledger/profit event. **This only proves the missing-fulfillment guard**: current order schema/function does not expose a reliable automatic-vs-manual provenance field. Therefore this test does not prove a general BARO/manual exclusion rule if such an item were ever given a valid supplier fulfillment. BARO/manual remains retired and must not be reintroduced; a future production cutover must establish a trustworthy server-side automatic-catalog eligibility marker before enabling an award trigger.
- Existing finalizer finance posting, unknown-result hold, confirmed supplier-failure refund, refund idempotency, and supplier UUID mismatch assertions remain in the same SQL test.
- The legacy and CLUB triggers/probe objects are test-only and dropped at the end of the fixture. No production schema, trigger, function, migration, order, wallet, supplier, or points data was changed.
- Commit `ff42c5eaa2f6bdeb7bbc42e8d1d96cc2d2afd214` adds the combined scenario. PostgreSQL CI must pass on this commit before treating the combined test as verified.


## Combined end-to-end verification result — 2026-12-20

- Final tested code commit: `42a0f06c1df4419ee387170c83184cb46d5c95b9`.
- PostgreSQL integration passed, including the combined production-shaped finalizer → isolated CLUB award → legacy-trigger exclusivity scenario, the separate coupon-extended finalizer harness, full-refund replacement, and all concurrency guards.
- The combined scenario proves: active legacy trigger blocks the CLUB release guard; after disabling it, the captured supplier finalizer writes verified fulfillment and completes the order; the test-only CLUB completion trigger records exactly one earn and one realized-profit event; the legacy probe records zero awards; the future/unknown automatic category remains eligible; repeated award invocation is idempotent; and completed-order finance postings remain exactly two and unchanged.
- The BARO/manual fixture without verified supplier fulfillment is rejected and creates no CLUB ledger/profit event. This is specifically a missing-fulfillment test, not proof of a universal automatic-vs-manual provenance discriminator. The production-shaped order contract currently lacks a reliable automatic/manual source marker; that remains a required cutover design gate before any production award trigger.
- All seven workflows completed successfully on the tested code commit: BARAN CLUB PostgreSQL integration, isolated unit tests, admin prototype browser tests, HomsCard live-cost PostgreSQL integration, master engineering control, CodeQL, and release safety gates (including full regression/Deno checks and public mobile/responsive/accessibility checks).
- Mobile coverage caveats remain explicit: all 24 admin panels were inspected in isolated Chromium, but authenticated protected live-admin acceptance was skipped because no protected session was configured; pixel comparison against main was skipped because no valid main baseline was available.
- Follow-up fixture isolation: the finalizer integration uses dedicated synthetic users for its successful award cases so its points do not contaminate the separate coupon-finalizer balance assertions.
- The subsequent documentation-only commit does not alter the tested SQL/code. PR #775 remains Draft/open/unmerged. No production migration, trigger, RPC, points award, coupon, order, wallet, or supplier action was performed.


## Live catalog/order provenance marker audit — 2026-12-20

A fresh read-only inspection of the production `information_schema.columns` and the deployed checkout/preparation RPCs confirmed the remaining eligibility blocker:

- `public.products` has `catalog_group`, `catalog_visible`, category, active state, pricing, and markup, but no explicit immutable automatic-vs-manual fulfillment provenance or BARAN CLUB eligibility marker.
- `public.orders` stores product code, user, quantity, status, prices, FX, payment currency, and client request ID, but no catalog-origin/fulfillment-mode snapshot.
- `public.order_fulfillment` stores supplier ID, supplier reference/UUID, status, cost, dispatch state, and refund fields. These prove supplier execution evidence when populated, but are not an immutable declaration of how the catalog item was authorized at order creation.
- The deployed HomsCard selected-order RPC checks active/visible product, allowed category, `catalog_group` in `homscard_fixed`/`homscard_variable`, preferred HomsCard supplier mapping, supplier SKU, audit availability, cost, and purchase gates. It inserts the order without recording a dedicated catalog-origin or fulfillment-mode field. The supplier preparation function later assigns `order_fulfillment.supplier_id` and creates a supplier attempt.
- Therefore neither category, catalog group, supplier ID, nor presence of a later fulfillment row alone is a safe universal BARO/manual exclusion marker. Category must remain non-gating for all eligible automatic categories.

### Required design before any production award trigger

Introduce a server-owned catalog fulfillment classification (for example `automatic_supplier` vs `manual_only`) on the authoritative catalog record, and copy its value into an immutable order-time snapshot inside the trusted checkout RPC. The client must not submit or override this value. The award function must require the order snapshot to be `automatic_supplier` in addition to completed verified supplier fulfillment, trusted cost/FX, and positive realized profit. This preserves manually created catalog products that are deliberately configured for automatic supplier fulfillment, while excluding manual-only legacy items such as the retired BARO flow. It also remains supplier-agnostic for future automatic suppliers.

This is a design recommendation only. No column, constraint, trigger, RPC, grant, migration, catalog row, or order was changed in production. The prototype's current BARO/manual test only proves rejection when verified fulfillment is absent; it must not be presented as a complete provenance test. Add isolated tests for forged client input, immutable order snapshot, automatic product across unknown category/future supplier, manual-only item with accidental supplier evidence, and missing/unknown classification fail-closed before proposing a production cutover.


## Isolated catalog-provenance contract tests — 2026-12-20

Extended `tests/baran-club/sql/production-finalizer-contract.integration.sql` on the PR branch only:

- Disposable `products` and `orders` fixtures now have a constrained server-owned classification: `automatic_supplier` or `manual_only`. The order fixture stores the classification as an order-time snapshot.
- The test-only CLUB completion trigger checks the order snapshot and fails closed unless it is exactly `automatic_supplier`. Product category remains analytics-only.
- An automatic order retains its `automatic_supplier` snapshot after the catalog product is subsequently edited to `manual_only`; this demonstrates that later catalog edits do not rewrite order-time provenance.
- The future/unknown category remains eligible when the order snapshot says `automatic_supplier`.
- A BARO/manual-only order is given deliberately seeded, otherwise-valid supplier fulfillment and cost evidence. The classification guard rejects it, and assertions confirm no CLUB earn or realized-profit row exists.
- The existing legacy-trigger exclusivity gate, finalizer success/idempotency, unknown-result hold, failed-supplier refund, finance posting, and coupon/refund tests remain in the same disposable CI workflow.

Important limitation: this is a contract test for the required trusted snapshot, not an implementation of the production catalog column or checkout RPC. Production still lacks that marker. No client-forgery/checkout ACL claim is made by this fixture. A production design must set the marker from server-side catalog state during checkout, make the order snapshot immutable to clients, reject null/unknown values, and test that clients cannot submit or update it. Until that is designed and independently reviewed, no production CLUB award trigger can be enabled.

The test is covered by the existing PostgreSQL integration workflow path. The current code changes require a fresh CI run before they can be considered passed.


## Core award-engine provenance guard — 2026-12-20

A follow-up code review found that the earlier isolated finalizer test enforced `catalog_fulfillment_class` in a server-owned wrapper, but the private award engine itself did not independently enforce that classification. A privileged server caller could therefore have bypassed the wrapper if it retained direct EXECUTE access.

The isolated SQL draft now checks the order-time snapshot inside `baran_club_private.award_completed_order(uuid)` itself, before its idempotent replay return:
- Only exact `automatic_supplier` is eligible.
- Missing, NULL, unknown, and `manual_only` values fail closed.
- The check reads the order snapshot, not the current product row/category, so later catalog edits cannot change an existing order's eligibility.
- Category remains analytics only; new automatic categories remain eligible.
- The use of `to_jsonb(v_order)->>'catalog_fulfillment_class'` keeps the draft function parseable against older isolated fixtures; absent field is ineligible.

The disposable PostgreSQL fixture adds a constrained order snapshot with an automatic default solely to model the trusted checkout's server-side assignment. The production design must not accept a client-supplied classification or silently default an order to automatic; the trusted checkout must derive it from a server-owned catalog field and persist it at order creation. Production currently lacks both fields, so no production integration is possible yet.

The finalizer contract test now invokes the core award engine through a test-only SECURITY DEFINER probe that bypasses the wrapper, using a manual-only order that otherwise has valid completed supplier evidence. It expects the core engine itself to reject the order and confirms no CLUB earn or realized-profit row is created. The ordinary checked entrypoint and service-role ACL boundary are tested separately.

Code changes are on the PR branch only. PostgreSQL and other CI runs for the new core-level guard are pending at the time this note was authored. No production schema, checkout, supplier finalizer, trigger, function, grant, wallet, order, or loyalty balance was changed.


## Trusted checkout catalog snapshot — isolated verification result — 2026-12-20

The disposable production-shaped checkout contract in `tests/baran-club/sql/production-checkout-rpc-contract.integration.sql` now models the required provenance boundary:

- Both the captured seven-argument HomsCard checkout clone and the coupon-extended test-only overload read `catalog_fulfillment_class` from the authoritative product row. Neither function accepts this classification as a client argument.
- The checkout copies the trusted product classification into the order-time snapshot when creating the order.
- A later catalog edit to `manual_only` does not rewrite the already-created order snapshot; an idempotent retry still resolves to that same original order.
- A new manual-only checkout is rejected before order creation or wallet debit, with no payment/checkout residue.
- The same disposable scenario retains USD and SYP checkout/payment reconciliation, coupon allocation/reservation, duplicate-request idempotency, supplier-balance rollback, and sale-floor checks.

**CI result:** code commit `c53796d1cb64bec26fb6e51f00fb653d7c55ab12` passed the PostgreSQL integration workflow, including all 29 steps through the captured checkout/provenance and coupon/finalizer/concurrency cases. Unit tests, admin prototype browser tests, HomsCard live-cost PostgreSQL tests, Master Engineering Control, CodeQL, full regression/Deno checks, and the mobile smoke/reponsive/accessibility workflow also completed successfully.

**Remaining production gap:** this is a disposable contract reproduction, not a deployed catalog column or production checkout change. Production still lacks the classification and order snapshot. The test does not claim client-forgery ACL verification against production. A future implementation must add the server-owned catalog field, derive and snapshot it inside the trusted checkout RPC, prevent client insert/update of the classification and order snapshot, and retain fail-closed behavior for missing/unknown values. The protected live-admin authenticated mobile check remains skipped because no protected session was configured.

PR #775 remains Draft/open/unmerged. No production migration, schema change, RPC, grant, trigger, order, wallet, price, supplier call, point award, or coupon activation was performed.


## Production client write-privilege baseline — read-only ACL check — 2026-12-20

A fresh read-only query of production `information_schema.role_table_grants` and `has_table_privilege` returned:

- `anon`: SELECT on `public.products`; no INSERT/UPDATE on products or orders.
- `authenticated`: SELECT on `public.products` and `public.orders`; no INSERT/UPDATE on either table.
- `service_role`: INSERT/UPDATE/DELETE on `public.products`; no INSERT/UPDATE on `public.orders` (it has SELECT plus non-row-write privileges shown in the grant listing).

This is useful evidence that ordinary anon/authenticated clients currently cannot directly write catalog or order rows through table grants. The trusted checkout/finalization operations therefore rely on server-owned SECURITY DEFINER functions rather than client table INSERT/UPDATE.

Limit: production still has no `catalog_fulfillment_class` column, so this query cannot prove column-level grants or immutability for a field that does not exist. It also does not constrain privileged service-role product writes. A future migration must explicitly preserve client write denial for the new classification and order snapshot, ensure only trusted server paths set them, and protect the order snapshot against later mutation. This was an ACL read only; no grants or policies were changed.


## Trusted checkout provenance ACL and immutable snapshot — CI passed — 2026-12-20

The disposable checkout contract in `tests/baran-club/sql/production-checkout-rpc-contract.integration.sql` was extended to cover the client/server boundary:

- `anon` and `authenticated` have no direct INSERT/UPDATE privileges on the disposable `products` and `orders` tables; the test explicitly attempts client-role writes and expects privilege denial.
- The captured seven-argument checkout clone and coupon-extended test-only checkout overload are executable by `service_role`, not by `PUBLIC`, `anon`, or `authenticated`.
- Neither checkout RPC exposes `catalog_fulfillment_class` as an input argument. The value is read from the trusted product row and copied into the order snapshot.
- A test-only BEFORE UPDATE guard rejects any attempt to change the order-time classification, including an attempted update by `service_role`; the original snapshot remains unchanged.
- The catalog product may later be changed to `manual_only` without rewriting an existing order snapshot. A new manual-only checkout is rejected before order creation or wallet debit.

**CI result on code commit** `050ab3b2e687b57f60a8ee67db273da79190deac`:
- BARAN CLUB PostgreSQL integration PR Run #797: SUCCESS; all 29 steps completed, including the trusted checkout ACL/snapshot assertions, core award classification guard, refund/coupon lifecycle, concurrency, and legacy-trigger exclusivity.
- BARAN CLUB isolated unit tests PR Run #808: SUCCESS.
- BARAN Master Engineering Control PR Run #1286: SUCCESS.
- HomsCard live-cost PostgreSQL integration PR Run #345: SUCCESS.
- BARAN CLUB admin prototype browser tests PR Run #256: SUCCESS.
- CodeQL security analysis PR Run #1352: SUCCESS.
- Release safety gates PR Run #1592: SUCCESS.

These are isolated test fixtures and CI results, not production schema or checkout implementation. Production still lacks the catalog classification and order snapshot. The production read-only ACL baseline confirms ordinary client roles currently cannot directly write products/orders, but does not prove protection for a column that does not yet exist or restrict privileged server-side product writes. A production implementation must add the server-owned classification, derive it only from authoritative catalog state, persist an immutable order-time snapshot in trusted checkout, and fail closed for missing/unknown values. No production migration, DDL/DML, RPC, grant, trigger, order, wallet, price, supplier call, point award, or coupon activation was performed.

PR #775 remains Draft/open/unmerged.


## Latest PR-head verification — trusted catalog provenance and release gates — 2026-12-20

The latest PR head inspected for this update is `eb727f6e271138fdc683299428f22f99fc340d76`. GitHub reports PR #775 remains open, Draft, and unmerged.

All seven workflows attached to this exact head completed successfully:

- BARAN CLUB isolated unit tests — Run #809: SUCCESS.
- BARAN Master Engineering Control — Run #1287: SUCCESS.
- HomsCard live-cost PostgreSQL integration — Run #346: SUCCESS.
- BARAN CLUB admin prototype browser tests — Run #257: SUCCESS.
- BARAN CLUB PostgreSQL integration — Run #798: SUCCESS.
- CodeQL security analysis — Run #1353: SUCCESS.
- Release safety gates — Run #1593: SUCCESS.

The PostgreSQL suite includes the isolated checkout provenance tests, immutable order-time snapshot guard, client-role write denial, service-role-only checkout RPC grants, core award-engine fail-closed classification check, manual-only rejection, future-category eligibility, coupon/refund lifecycle, concurrency, and legacy-trigger exclusivity. These are CI/disposable-database results only.

Mobile/release coverage: public storefront responsive/accessibility checks and isolated Chromium inspection of all 24 admin panels completed. Authenticated protected-live-admin acceptance remains skipped because no protected admin session was configured. No claim is made that the production admin session was tested.

Production remains unchanged and is not release-ready for BARAN CLUB integration: production still lacks the server-owned catalog fulfillment classification and immutable order-time snapshot; no BARAN CLUB schema/RPC is deployed; the legacy loyalty trigger remains disabled; the completed-order refund evidence source and supplier-credit evidence source are not established. The existing HomsCard checkout, supplier finalizer, finance trigger, wallet, and refund paths have not been modified.

No production DDL/DML, migration, grants, trigger/function deployment, cron activation, order, wallet, supplier request, point award, or coupon issuance occurred. PR #775 remains Draft and must not be merged as a production release.


## Latest PR-head regression — legacy UI isolation — 2026-12-20

The latest code commit checked was `7c6d5b706060254d7a9e3e16cab41302a5c5a73b`.

All seven workflows attached to that exact commit completed successfully:
- BARAN CLUB isolated unit tests — Run #814: SUCCESS.
- BARAN Master Engineering Control — Run #1290: SUCCESS.
- HomsCard live-cost PostgreSQL integration — Run #349: SUCCESS.
- BARAN CLUB admin prototype browser tests — Run #261: SUCCESS.
- BARAN CLUB PostgreSQL integration — Run #802: SUCCESS.
- Release safety gates — Run #1596: SUCCESS.
- CodeQL security analysis — Run #1356: SUCCESS.

The browser suite includes a regression assertion that the new CLUB customer/admin prototype files do not reference the retired legacy loyalty and generic store-coupon tables/functions/scripts. This is source-level isolation evidence for the prototype only; it does not remove legacy production database objects or UI flows elsewhere in the main application.

The PostgreSQL and checkout tests remain disposable CI contract reproductions. Production still lacks the server-owned catalog fulfillment classification and immutable order-time snapshot, the new BARAN CLUB schema/RPCs are not deployed, and no trusted completed-order refund settlement ingestion or supplier-credit evidence source has been established. The legacy loyalty award trigger remains disabled in production. Existing HomsCard checkout, supplier finalizer, finance, wallet and refund paths remain untouched.

Mobile/release caveat: public storefront responsive/accessibility checks and isolated inspection of all 24 admin panels passed in the relevant release-gate workflow. Authenticated protected-live-admin acceptance was skipped because no protected admin session was configured. No claim is made that the protected live-admin session was tested.

PR #775 remains Draft/open/unmerged. No production DDL/DML, migration, grants, trigger/function deployment, order, wallet, supplier request, points award, coupon issuance or customer-facing activation occurred.


## Payment-provider and supplier-credit evidence audit — read-only — 2026-12-20

A further read-only inspection was performed against production project `yabpmdzsiuyxxkcqakfs`. No database writes, provider requests, webhook deliveries, or supplier calls were made.

### Order payment evidence actually present

- Production has `private.baran_payment_intents` and `private.baran_payment_events`.
- The current order-payment trigger `private.baran_record_wallet_order_payment()` creates a `provider_key='wallet'`, `status='paid'` intent from an actual `wallet_transactions` row where `transaction_type='order_payment'` and `order_id` is present. It stores the wallet transaction ID as `provider_transaction_id` and uses `wallet-order:<order_id>` as idempotency key.
- Read-only grouped counts showed 11 payment intents, all `wallet/paid`, all linked to orders. No provider-originated order payment intent was found.
- The payment event ledger had no rows at the time of this query. This does not invalidate the original wallet debit record; it means no external payment-provider settlement events were available in that ledger.

### ShamCash webhook is not a completed-order refund evidence source

- The deployed `baran-shamcash-webhook` Edge Function (version 13) verifies HMAC signature and records sanitized incoming transaction/invoice events through `baran_receive_shamcash_webhook`.
- The database RPC inserts events with `processing_status='review_required'`, deduplicates by provider/event ID, and explicitly returns `automatic_credit=false`.
- The provider control row currently reports `integration_enabled=true`; this only permits webhook event intake. It does not mean automatic wallet credit, completed-order refund settlement, or a customer-order payment integration is active.
- The webhook payload maps ShamCash account transactions/invoices and deposit-oriented identifiers. It does not reconcile a completed store order against its original wallet order-payment intent and settled refund amount. Do not repurpose this deposit/manual-review webhook as completed-order refund proof.

### Supplier credit evidence actually present

- Read-only grouped counts in `private.baran_supplier_events` showed only `balance_check`, `configuration`, `health_check`, and `order_submit` event types. There were 11 `order_submit` events linked to orders; no supplier credit-note, supplier refund, cancellation-credit, or order-linked recovery event type was present.
- Existing supplier profile/balance telemetry and the current order cost snapshots are not evidence of a supplier credit for a specific order.

### Consequence for BARAN CLUB

- The original wallet payment can be reconciled to its order and wallet transaction for accounting, but there is currently no authoritative completed-order refund settlement event to support coupon replacement or point reversal.
- No HomsCard supplier credit evidence source was found. Supplier-side recovery remains unknown and must not be inferred from aggregate balance movement or customer refunds.
- The refund-replacement SQL tests remain synthetic evidence-ledger contract tests; they do not prove a live provider ingestion path exists.
- The safe next implementation task is a provider-neutral evidence-ingestion design and contract suite only after the actual order-refund provider/source is identified. Until then, completed-order refund replacement and supplier recovery remain disabled. Preserve the existing failed-supplier refund flow and its one-refund-per-order guard unchanged.

This was read-only inspection and documentation only. No provider controls, webhooks, payment intents/events, supplier events, wallet transactions, orders, balances, or production functions were changed.


### ShamCash evidence-boundary regression test added — CI pending — 2026-12-20

Added `tests/baran-club/sql/payment-refund-evidence-boundary.integration.sql` and wired it into `.github/workflows/baran-club-postgres-integration.yml`. The disposable PostgreSQL test reproduces the captured webhook persistence contract and asserts:
- only service_role can execute the persistence RPC;
- accepted events remain `review_required`, with no order/payment-intent/deposit-request settlement linkage;
- the RPC response explicitly returns `automatic_credit=false`;
- duplicate provider event replay is idempotent and reports one duplicate;
- disabled provider intake rejects without writing;
- webhook intake creates no wallet transaction and exposes no settled amount/timestamp fields.

This test is deliberately not a completed-order refund implementation. It guards against treating ShamCash deposit/manual-review events as proof of a store-order refund. CI for code head `90036bf7942c19965679ab6b43d5c5e853d5701c` was started; unit tests passed, while PostgreSQL integration, HomsCard live-cost integration, CodeQL, release safety and browser checks were still running at the time of this note. Do not mark the new SQL test passed until the PostgreSQL workflow finishes successfully.


### ShamCash evidence test — syntax correction and rerun — 2026-12-20

The first CI attempt of the new review-only webhook test failed at the test script itself: the anonymous PL/pgSQL block delimiter had been written as a single-dollar `DO $` block, so PostgreSQL stopped with a syntax error before executing the webhook assertions. The test did not expose a production function defect. The delimiter was corrected to the explicit `$webhook_test$` tag for both role-scoped response assertions.

The corrected code head is `0c3d3b87532d266fd16f56d6b24d5754a2f519e7`. Its isolated unit-test workflow completed successfully. The new PostgreSQL integration run #813 was still in progress at the last status check (13:18:46 UTC); therefore the corrected webhook contract test is **pending verification**, not yet passed. Other relevant workflows for that head were also still running/queued. Do not treat the first failed attempt as a production failure or claim the corrected test passed until run #813 completes.


### ShamCash evidence test — shared-suite fixture isolation correction — 2026-12-20

After correcting the PL/pgSQL delimiter, the next PostgreSQL run reached the new test and failed because it asserted that the shared disposable `public.wallet_transactions` table was empty. Earlier tests in the same PostgreSQL job legitimately seed wallet transactions, so this was an invalid global-zero assumption, not a webhook side effect. The test now captures the wallet-transaction count after the isolated test ledger is created and compares it before/after webhook intake; payment-event count is likewise compared against the test's own baseline. This preserves existing suite fixtures while proving the webhook itself adds no wallet transaction and exactly one review-only event.

Corrected code head: `f8cf48cb6910a880019026089f1aee672bfe22b9`. The isolated unit-test workflow was queued at the last status check; PostgreSQL integration run #817 was still queued/in progress initializing its container. The corrected contract has **not yet passed CI**. The previous failure was a test-fixture assumption only; production webhook and database were not modified.


### Final ShamCash webhook-boundary CI result — 2026-12-20

The fixture-baseline correction was verified on code commit `f8cf48cb6910a880019026089f1aee672bfe22b9`:

- BARAN CLUB PostgreSQL integration run #817 (`50630514802`): **success**. The full job completed, including the ShamCash review-only boundary test, checkout/finalizer reproductions, refund replacement, concurrency guards, and legacy-loyalty exclusivity gate.
- BARAN CLUB isolated unit tests run #828 (`50630514724`): **success**.
- HomsCard live-cost PostgreSQL integration on the same code head family: success.

The first failed ShamCash assertion was caused by checking for zero total wallet rows in a shared database after earlier fixtures had legitimately inserted rows. The corrected test captures a baseline and proves the webhook itself adds no wallet transaction while inserting one review-only event and deduplicating replays.

Other workflows on the parallel commit attempt were cancelled before their test steps ran; they are not counted as passes. The later documentation-only commit `d47785d86cfccfb374ff744bfdab14806075f59e` records this result without changing tested code. PR #775 remains Draft/open/unmerged. Production is unchanged. The production blockers listed above remain: server-owned catalog provenance plus immutable order snapshot, deployment/review of the new CLUB schema and RPCs, trusted completed-order refund settlement ingestion, and authoritative supplier-credit evidence. No customer-facing activation is authorized by these CI results.


### Unreviewed provenance fixture check correction — 2026-12-20

The new `review_required` finalizer fixture initially failed in disposable PostgreSQL because the bootstrap schema already carried a narrower named check constraint on `orders.catalog_fulfillment_class`. Widening the column declaration with `ADD COLUMN IF NOT EXISTS` does not replace a constraint that already exists. The isolated test now explicitly drops and recreates the disposable orders/products classification checks to allow the three intended states (`automatic_supplier`, `manual_only`, `review_required`). This change is test-fixture schema only; it is not a production migration. Code commit: `37175fb87bd593ab931d359489b40b75e51d592e`. Unit tests passed on the preceding code head; PostgreSQL rerun for this correction has not yet been observed, so the new review-required case remains unverified until CI completes.


## Production legacy loyalty and BARO retirement verification — 2026-12-24

A new live production verification was performed after the separate BARO manual retirement request. This section supersedes earlier statements in this document that no production trigger change had ever been made; the change below was explicitly authorized by the owner.

### Verified production state

- `public.baran_manual_settings.id='main'`: `enabled=false`.
- `public.leo_manual_orders`: 0 rows.
- `baro_manual_award_loyalty_points` on `public.leo_manual_orders`: explicitly disabled with `ALTER TABLE ... DISABLE TRIGGER`; post-change `pg_trigger.tgenabled='D'`.
- `baran_award_order_loyalty_points` on `public.orders`: remains disabled (`tgenabled='D'`); it was not changed in this operation.
- Existing legacy `public.customer_loyalty`: 11 rows, but all 11 have `points_balance=0` and `lifetime_earned=0`; aggregate totals are both zero.
- `public.loyalty_transactions`: 0 rows.
- `public.loyalty_coupons`: 0 rows.
- `public.coupon_redemptions`: 0 rows.
- `public.store_coupons`: 0 rows.

### Scope and preservation

Only the BARO manual points-award trigger was disabled. The historical award function, customer_loyalty rows, finance/settlement triggers, coupon guard/release triggers, and all other manual-order triggers were preserved. No rows were deleted and no customer balances were edited.

The deployed `baran-baro-manual` Edge Function was also updated to reject any attempt to set BARO manual intake back to enabled; production reports version 26 active. The GitHub follow-up is PR #865.

### BARAN CLUB consequence

The old points and coupon ledgers currently contain no balances, transactions, or coupon records requiring migration. The 11 zero-valued `customer_loyalty` rows are retained as inert historical/compatibility records, not deleted. The old order-completion award trigger and BARO manual award trigger are both disabled.

This does **not** make BARAN CLUB production-ready. The remaining production blockers stay unchanged: server-owned automatic/manual catalog classification and immutable order snapshot, production CLUB schema/RPC deployment and trusted finalizer integration, and authoritative completed-order refund plus supplier-credit evidence. No new CLUB points or coupons were issued, and the existing checkout, supplier finalizer, finance, wallet, and refund paths were not modified.


## Live catalog mutation-route cross-check — read-only — 2026-12-24

A second production read-only check focused on the catalog write paths needed for future automatic/manual eligibility refresh. No production writes, deployments, supplier requests, checkout calls, or order mutations were performed.

### Live schema and trigger findings

- `public.products` currently has product identity, category, active/visible flags, catalog group, prices, and markup, but no `catalog_fulfillment_class` or equivalent CLUB eligibility field.
- `public.orders` has no immutable catalog-origin/fulfillment-class snapshot.
- `public.supplier_products` stores supplier/product mapping, SKU, cost, currency, preferred state, and input schema; it has no authoritative CLUB eligibility state.
- Live non-internal triggers on `public.products` are pricing-only: HomsCard margin repricing, initial HomsCard price, and SYP price synchronization.
- Live non-internal trigger on `public.supplier_products` is the existing HomsCard USD-price synchronization trigger.
- No live eligibility-refresh trigger was found on `products`, `supplier_products`, or `suppliers`.
- `public.orders` retains the disabled legacy loyalty trigger and existing finance, notification, timeline, banned-customer, and referral triggers. Do not replace or bypass these.

### Deployed writer-path findings

- `baran-admin-safe-actions` is active at version 40. Its product creation path inserts new products inactive; its supplier-product creation path inserts a mapping directly. Its product field allowlist does not include a CLUB classification, and the deployed product/mapping write paths do not call a CLUB eligibility refresh RPC.
- `baran-homscard-catalog-sync` is active at version 15 and is the deployed supplier catalog synchronization worker. It remains a separate writer that a future eligibility design must account for; do not modify or redeploy it as part of this read-only audit.
- `baran-order-gateway` is active at version 87 and contains the existing HomsCard order gateway. The current live order schema still has no order-time provenance snapshot.
- `baran-supplier-manager` is retired (HTTP 410) and is not an active catalog mutation route.

### Required production-parity design before any CLUB release

Use one database-owned eligibility evaluator, not client flags or category/SKU allowlists. It must fail closed to `review_required` and promote only when all required conditions are true: product active and not retired; exactly one valid preferred mapping; non-empty supplier SKU; supplier active and execution route enabled; product purchase control allows the route; mapping and cost evidence are valid; and the product is not in the retired manual-only scope. Visibility must not determine eligibility.

All catalog mutation paths must serialize through the same product/supplier control locks and refresh the derived classification atomically: product creation/update/activation, supplier-product mapping insert/update/delete/preferred changes, supplier readiness changes, purchase-control changes, and HomsCard catalog sync promotion/demotion. The refresh must be invoked by trusted database-side hooks or a single atomic server RPC used by every writer. A scheduled sweep may detect drift, but must not be the only enforcement mechanism.

At checkout, the trusted server RPC must lock/read the authoritative product state, reject `review_required` and `manual_only`, and copy the exact classification into an immutable order snapshot in the same transaction as order creation and wallet debit. The client must not submit or update the classification. The CLUB award engine must independently require the exact `automatic_supplier` snapshot plus completed verified supplier fulfillment, trusted cost/FX, positive realized profit, and idempotency.

### Release boundary

This cross-check is read-only evidence. It does not authorize or perform a production column, trigger, RPC, grant, migration, Edge Function deployment, catalog edit, supplier action, order, wallet debit, points award, or coupon issuance. The current branch's event-driven TEMP-table rehearsal is not production wiring. Its CI result must be checked on the exact tested commit before treating that rehearsal as verified. Migration freeze remains in force; no production migration should be attempted or bypassed.


## Eligibility regression-test correction — 2026-12-24

A cross-check of the disposable catalog-mutation rehearsal found that one helper (tests/baran-club/sql/catalog-mutation-rpc-atomic.integration.sql) incorrectly included the presentation-only visible flag in its eligibility predicate. That contradicted the release design above. Corrected the helper to remove visibility from the evaluator and added assertions that hiding/showing an otherwise eligible item does not change automatic_supplier, and that a manual_only item cannot be promoted by visibility changes.

Added the same visibility-independence assertion to catalog-mutation-production-shape.integration.sql.

Commits:
- 1384c1c65d8ae025074051be5b18cf8b81a1ca9e — correct the atomic mutation rehearsal.
- 5d9e7d0c24346e10df2a8561cd3c68dc9c8afd74 — add production-shape regression assertion.

The exact latest commit currently has no GitHub Actions workflow runs or commit statuses returned by the repository connector. Treat these edits as committed but not CI-verified yet. They are disposable-test-only changes; no production code, schema, catalog, orders, supplier state, finance, or wallet was changed.


## Catalog mutation helper projection fix — 2026-12-24

A further review found a PL/pgSQL target-list mismatch in the same disposable `cm_refresh` helper: its SELECT projected four columns while the INTO clause had three targets. This would prevent the helper from compiling when the integration step reached it. Corrected the projection to read only the three required values (active state, current class, and product purchase control); the visibility field is not read or used by the evaluator.

- Commit: `436d3a339b5be213e266cae247be9f5a33751522`.
- The correction is confined to the temporary-table integration test and does not change production code or data.
- A new PostgreSQL integration workflow was queued for this commit (run #1497) when checked. It has not yet completed; no CI pass is claimed.


## Checkout snapshot and supplier-settlement evidence boundary — 2026-12-24

Reviewed the disposable checkout and finalizer integration contracts against the captured production RPC definitions.

### Confirmed in the test harness (not production wiring)

- The captured HomsCard checkout clone reads the product's server-side classification, rejects `manual_only` and `review_required` before order creation/wallet debit, and stores the classification on the order in the same checkout transaction.
- The harness adds a test-only immutable order-snapshot trigger and verifies both authenticated and service-role attempts cannot rewrite the stored classification. It also verifies a later product classification edit does not rewrite an existing order snapshot, and that duplicate checkout replay does not debit twice.
- The captured finalizer harness checks supplier-attempt identity/UUID, separates unknown supplier outcomes from confirmed failure, prevents duplicate wallet refunds, refunds the net paid amount for discounted orders, and invokes the isolated CLUB award only after a successful completion transition.
- These are valuable contract rehearsals, but the live production schema still has no order provenance column or immutability trigger, and the current captured production checkout/finalizer have not been replaced by this draft.

### Additional settlement blocker

The captured finalizer currently accepts a trusted server-supplied supplier unit cost on the success callback and persists cost/currency/FX before completing the order. The draft CLUB award engine verifies completed supplier status, successful dispatch, no pending refund, positive recorded cost, and FX. Neither reviewed contract establishes a separate authoritative supplier-credit/settlement or chargeback evidence record. A successful supplier callback plus a recorded cost must not be silently treated as proof that the supplier-side liability has cleared or cannot later be reversed.

Before production CLUB awards are enabled, define and test the authoritative supplier settlement evidence lifecycle (including pending, settled, reversed/chargeback, and replay states), and ensure any later reversal can create a bounded, idempotent CLUB correction without making historical order snapshots mutable. Until then, supplier-credit/chargeback proof remains a release blocker; do not infer it from the current balance snapshot or supplier success status.

No production code, schema, order, supplier state, finance, or wallet was changed during this review.
