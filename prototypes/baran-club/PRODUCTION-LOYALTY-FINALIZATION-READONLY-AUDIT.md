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
