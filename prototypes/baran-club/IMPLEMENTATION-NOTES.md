# BARAN CLUB — implementation notes (draft)

## Scope and safety
- This work is isolated on branch `baran-club-visual-prototype`.
- The prototype at `prototypes/baran-club/index.html` is standalone, uses fictional sample data, and is not linked from the production storefront.
- No Supabase writes, migrations, production pricing, balances, orders, supplier calls, or purchase/shipping paths were changed.
- No automatic loyalty awards or coupon redemption are enabled by this work.

## Existing implementation audit
- Customer UI logic currently lives in `loyalty-coupons.js`.
- It reads `customer_loyalty`, `loyalty_tiers`, `loyalty_transactions`, `get_my_loyalty_coupons`, and `get_my_loyalty_reward_config`.
- Current tier display is based on `lifetime_earned` and `loyalty_tiers.min_lifetime_points`, not rolling 12-month eligible spend.
- Existing coupon UI explicitly says the coupon is usable for eligible BARO orders only. This is incompatible with the intended BARAN CLUB direction and must not be reused as an automatic-order redemption path.
- Existing redeem RPC is tied to a 1,000-point / $1 coupon model. Coupon application to ordinary automatic orders has not been verified as a safe, complete flow.
- Production read-only audit previously found the automatic-order award trigger disabled. A separate audit of Baran-Restore-Test on 2026-12-18 found baran_award_order_loyalty_points ENABLED on public.orders. It awards floor(total_price_usd * 10) points (not a share of realized profit) for game, ai, vpn, and app categories when its legacy checks pass. Treat the test-project trigger as hazardous legacy behavior: never update order status or create/modify orders during BARAN CLUB tests. Do not enable, disable, or rewrite this trigger as part of the v2 design.
- The current points schema stores integer points; fractional carry for very low-margin items requires a separate design decision.
- Existing tier multipliers/config and duplicated thresholds need a single authoritative configuration before activation.

## Draft business policy — not approved
- Five membership levels: Bronze, Silver, Gold, Platinum, and Diamond VIP.
- The only owner-confirmed numeric tier threshold is Silver at 10,000 new SYP. Gold, Platinum, and Diamond VIP thresholds remain undecided. The isolated JS/SQL simulator still contains older candidate numbers solely to exercise calculation boundaries; those fixtures are not owner-confirmed policy and must not be surfaced to customers or used for production tier selection.
- Candidate reward rates by the customer's tier before the current order: Bronze 2.0%, Silver 2.1%, Gold 2.2%, Platinum 2.3%, Diamond VIP 2.4% of that order's verified realized positive profit. The tier-crossing order uses the tier held before that order; the newly reached tier applies to the next order.
- Candidate point conversion: 1,000 points per $1 of reward value. Points are not cash or wallet credit. Thresholds, reward rates, and conversion remain proposals pending liability simulation and explicit approval.
- The isolated SQL draft now calculates the pre-order tier from earning-ledger profit in the preceding 365 days, serializes awards with a per-account row lock, stores the tier/rate snapshot, and refreshes the account's cached tier after each award. The customer read path and scheduled expiry refresh are not connected; a tier can age down only when a future refresh/read operation is implemented.
- Rewards cover every product sold through the BARAN automatic store, regardless of category (current or future), supplier, catalog sync/manual creation, product age, or UI entry point. No category allowlist/denylist or product-code exceptions are permitted. Rewards are based on verified realized positive gross profit; failed, cancelled, unresolved-refund, unverified-cost/FX, or non-profitable orders do not earn.
- Coupon application must independently enforce the same universal product coverage and post-discount profitability. A newly created category/product is covered automatically; category metadata is informational only and never an eligibility gate.
- Completed-order refund evidence and supplier-cost recovery are not currently available as a verified partial-refund source. Reversal RPCs remain unimplemented; do not reduce rolling eligible profit or points by an invented refund percentage. The existing failed-supplier full-refund path does not create an earning to reverse.
- Do not treat any candidate rate, threshold, or conversion as approved policy. Simulate multiple scenarios first.

## Visual prototype
- Mobile-first, Arabic RTL, dark purple premium style with level-specific metallic accents.
- Four local navigation views: home, rewards, tiers, history.
- All figures and coupon examples are fake; no backend is connected.
- Buttons are demo-only and cannot deduct points or issue coupons.

## Detailed design
- See `TECHNICAL-DESIGN-v1.md` for the proposed earning, ledger, coupon, refund, tier, security, and test contracts. It is design-only and does not authorize schema changes.

## Next engineering gates
1. Simulate the candidate rolling-365-day realized-profit thresholds against historical verified completed orders and report customer distribution.
2. Model reward liability against realized profit by category and customer, including low-margin and refund cases.
3. Design a unified ledger and coupon lifecycle without touching the legacy manual BARO flow.
4. Extend isolated tests and implementation for reversal balance projection, coupon issuance/reservation/redemption, refund/debt handling, and concurrent redemption; earning idempotency and concurrent duplicate earning are already tested.
5. Connect a read-only customer preview first; activate awarding/redemption only after explicit approval and passing tests.
6. Keep existing purchase, wallet, supplier, Free Fire, and PUBG paths unchanged.


## Transaction contract for the isolated v2 ledger — design only

These rules define the target transaction contract. The earn operation is now implemented as the isolated `award_completed_order(uuid)` SQL function and has passed disposable PostgreSQL integration tests. Reversal balance projection, redemption, coupon settlement, and refund/debt handling are not implemented as RPCs.

### Earn (one order, at most once)
1. Accept only a server-originated order identifier; never accept customer ID, profit, supplier cost, category, or point amount from the browser.
2. Lock/read authoritative order, optional category metadata, fulfillment, supplier status, dispatch status, refund state, and the saved supplier cost/FX from database rows. Require completed order + completed fulfillment + succeeded dispatch + cleared refund + positive verified USD cost + positive realized profit. Category is never an eligibility condition.
3. Derive the customer from the order row. Derive the policy version from the immutable policy table. Calculate in exact numeric/integer units; retain fractional milli-points.
4. Insert an `earn` ledger event using a deterministic `event_key = earn:<order_uuid>`. The unique event key and partial unique order index are independent duplicate barriers. On conflict, return an explicit `already_processed` result without changing balances.
5. Lock the member account row `FOR UPDATE`; update available and lifetime-earned balances from the inserted ledger event only. Commit ledger + balance atomically. Any failure rolls back both.
6. Do not call HomsCard, initiate fulfillment, or mutate the order or wallet.

### Reversal
- Append a new reversal event referencing the original earning row; never update/delete the original ledger entry.
- Use one deterministic unique reversal event key per source earning/refund event.
- A refund that would make spendable points negative must be held for a defined debt/recovery policy; do not silently clamp or create a negative available balance. This policy remains unresolved, so reversal RPC must not be enabled until decided and tested.

### Redemption and coupon settlement
- Lock the member account and coupon rows in a consistent order, re-check ownership, expiry, status, reservation token, order eligibility, and post-discount positive profit inside the same transaction.
- Deduct points and transition coupon state atomically; unique redemption order and event keys prevent replay.
- Starting checkout only reserves a coupon with an expiry. Final redemption occurs only at the verified settlement/completion boundary; failed/expired checkout releases the reservation without consuming points.
- Existing `coupon_redemptions` and legacy BARO coupon functions are not reused.

### Privilege and audit contract
- No direct table grants to `anon` or `authenticated`. Customer reads, if later approved, must go through narrowly scoped own-member functions.
- Any write RPC must be server-only, use a fixed safe `search_path`, validate its caller/service role, and expose no generic arbitrary adjustment input.
- Manual adjustments require a separate privileged workflow, reason, actor, and audit event.
- Do not enable triggers, schedules, or automatic award hooks until duplicate, rollback, concurrency, RLS, and refund tests pass in the isolated database.


## Isolated test database revalidation — 2026-12-18

- Supabase metadata reported the test project as ACTIVE_HEALTHY; a read-only SELECT 1 succeeded and the health check completed with no reported issues.
- The test project's existing loyalty tables are legacy: customer_loyalty (0 rows), loyalty_transactions (0 rows), loyalty_tiers (4 rows), and store_coupons. There is no loyalty_coupons table.
- The legacy baran_award_order_loyalty_points trigger is enabled on public.orders. Its function calculates points from sale value and permits legacy categories; it is not the profit-based v2 calculator.
- RLS is enabled on the inspected legacy loyalty/coupon tables. Customer direct writes are denied by policies; the test project's current ACL inspection also showed no direct table privileges for anon or authenticated. This does not replace endpoint-level authorization tests.
- The v2 SQL draft initially failed PostgreSQL parsing because its PL/pgSQL function body used invalid single-dollar delimiters. The draft was corrected to use $$ delimiters.
- The corrected complete SQL draft was then executed inside a transaction with the final COMMIT replaced by ROLLBACK. PostgreSQL accepted the script, and a follow-up query confirmed baran_club_private did not exist after rollback. This validates syntax only; it does not install or persist the schema.
- No test or production rows were changed. No order status was updated, no points were awarded, and no coupon was created.


## Verified production-shaped schema mapping — 2026-12-18 (test project, read-only)

The isolated test project's actual schema was inspected without reading customer-identifying values:

- `orders`: `id`, `user_id`, `product_code`, `status`, `total_price_usd`.
- `order_fulfillment`: `order_id`, `supplier_status`, `dispatch_state`, `refund_status`, `supplier_total_cost`, `supplier_cost_currency`, `supplier_cost_exchange_rate`.
- `products`: `product_code`, `category`.
- SYP supplier cost converts to USD as `supplier_total_cost / supplier_cost_exchange_rate`; USD cost uses `supplier_total_cost` directly. This convention is confirmed in the existing finance/fulfillment implementation, not inferred.
- Current test project has 0 orders and 0 order_fulfillment rows, so no realistic integration or award-path test can run there without introducing synthetic order fixtures. We will not seed or update orders while the legacy order-award trigger is enabled.

## Ledger insert guard — draft only

The isolated SQL draft now includes a server-side `BEFORE INSERT` guard for earning and reversal events:

- Earning must match the order owner, completed order, completed supplier fulfillment, succeeded dispatch, no pending refund, verified product category, active policy version, sale amount, supplier cost conversion, realized profit, and exact policy calculation.
- Reversal must reference the same user's original earning event and cannot cumulatively exceed the original points; the original row is locked to serialize concurrent partial reversals.
- The append-only ledger trigger remains in place. Client roles receive no schema/table/function privileges.
- The complete SQL draft was parsed by PostgreSQL inside a transaction ending in ROLLBACK. A follow-up query confirmed `baran_club_private` was not persisted and the test database still had 0 orders and 0 fulfillment rows.

This is syntax and DDL-shape validation only. It does not test the trigger against inserted order fixtures, prove all runtime security properties, or authorize applying the schema. No award/reversal/redemption RPC has been exposed.


## Disposable PostgreSQL integration harness — 2026-12-18

A GitHub Actions workflow now provisions a fresh ephemeral PostgreSQL 17 service container and creates minimal production-shaped fixtures for `auth.users`, `public.orders`, `public.order_fulfillment`, and `public.products`. It applies the isolated v2 SQL draft only inside that disposable CI database.

The integration assertions cover:
- Accepted earning with verified USD cost and with SYP cost converted using the recorded exchange rate.
- Rejection of pending orders, missing fulfillment, unresolved refunds, wrong order owner, excluded category, and forged point amount.
- Duplicate earning rejection by the database unique constraint.
- Partial reversals up to the original earned amount, with over-reversal rejected.
- Append-only ledger protection, RLS enabled, and no direct private-schema/table privileges for client roles.

This harness does not connect to either Supabase project and cannot change live orders, balances, coupons, or supplier state. It tests the current ledger guard and schema constraints only; it does not yet test balance projection, RPC idempotent responses, concurrent redemption, coupon settlement, or refund debt policy. Those remain separate engineering gates.


## Server-only earn operation — draft and CI coverage

The SQL draft now includes `baran_club_private.award_completed_order(uuid)`:

- It locks the source order row, returns `already_processed` for a previously awarded order, and derives user, sale, product category, fulfillment, supplier cost, and FX from database records.
- It accepts only a current non-simulation policy version; category is optional analytics metadata and never an eligibility gate. The ledger insert guard also rejects simulation-only policy versions.
- It converts SYP cost using the stored supplier exchange rate, computes positive realized profit, and derives exact six-decimal points.
- It creates/locks the member account, inserts one deterministic earning ledger event, and updates available/lifetime-earned balances in the same transaction.
- It is SECURITY DEFINER with a fixed search path; EXECUTE is revoked from PUBLIC/anon/authenticated and granted only to `service_role`. Client roles have no private schema usage or table access.

The PostgreSQL integration now exercises verified USD/SYP economics, universal category coverage, first award + replay, five-tier threshold crossing, next-order tier rate, account projection, client-role denial, coupon lifecycle, discounted-checkout contract fixtures, and production-shaped settlement/refund RPC definitions in isolated containers. Completed-order reversal profit projection, customer tier-read/expiry refresh, and actual production checkout integration remain unimplemented.

The function and its tests exist only in the isolated PR draft and disposable PostgreSQL CI; they have not been installed in Supabase or production.


## Concurrent earning replay test

A second PostgreSQL CI phase starts two independent `psql` sessions against the same completed synthetic order. Both invoke the service-role-only earn function. The test asserts exactly one ledger earning row and exactly one tier-aware balance increment, exercising the order-row lock plus unique-order constraint under concurrent duplicate delivery. The current tier-aware test now derives its expected balance increment from the pre-order tier; the latest CI rerun is pending. This is not a concurrent redemption/overspend test.


## Mandatory universal-coverage decision (2026-12-18)
- Owner requirement: BARAN CLUB must never exclude a product because of its category or how/when it was created. This includes all existing categories and any category added in the future.
- The reward engine must not require a category allowlist or an `eligible_categories` policy field. Resolve the BARAN order and verified fulfillment; evaluate only lifecycle, verified cost/FX, positive realized profit, refund state, and idempotency.
- Apply this to earning, tier-qualifying spend, coupon redemption, and all reporting. Category/supplier are dimensions for analytics, not eligibility switches.
- Scope boundary: BARO manual remains excluded; all automatic BARAN store products are included.
- Required release tests: previously unseen category; newly created product after deployment; manual admin-created catalog product; supplier-synced product; each must follow the same reward path when financial/fulfillment conditions pass.


## Owner-confirmed tier direction — 2026-12-18

The five visual tier names and 2.0%–2.4% reward-rate schedule are retained only as development direction/simulation assumptions. The owner explicitly confirmed Silver begins at 10,000 new SYP; Gold, Platinum, and Diamond VIP thresholds remain undecided. Older numeric thresholds in the isolated JS/SQL drafts are candidate fixtures only, not owner-confirmed policy. They must be removed or parameterized before any production tier selection. The isolated JS and SQL drafts still exercise pre-order tier calculation using those fixture values; customer read/expiry refresh and completed-order reversal profit projection are not implemented.

Points expiry, tier downgrade grace, point-recovery debt, coupon conversion/redemption terms, and completed-order partial-refund evidence remain undecided. No assumptions are to be encoded for those policies. See POLICY-DECISIONS-AND-OPEN-GATES.md.


## Owner-confirmed Syrian-pound tier ladder — 2026-12-20

The previous USD threshold examples in this document are superseded for the current isolated development baseline. Customer-facing thresholds are Bronze 0, Silver 10,000 SYP, Gold 30,000 SYP, Platinum 75,000 SYP, and Diamond VIP 150,000 SYP. Rates remain 2.0%–2.4%. Internal accounting remains USD cents using the fixed 159.75 SYP/USD reference for the nearest-cent equivalents. This is prototype/test policy only, not production activation.


## Current policy correction — 2026-12-24 (supersedes historical draft rates and thresholds)

This file contains historical design notes that conflict with the current owner-confirmed policy. Treat all earlier reward-rate schedules, point-to-currency conversions, USD tier thresholds, fixed FX equivalents, and upper-tier numeric examples as withdrawn historical fixtures only. The only approved numeric tier threshold is Silver at **10,000 new SYP**; Bronze is the starting tier. Gold, Platinum, and Diamond VIP thresholds are unapproved. Reward rates, points conversion, coupons, and redemption are unapproved and must not be implemented or promised.

The current isolated JavaScript tier core requires signed, verified SYP-normalized profit and FX provenance for USD-source events. The FX source/rate selection, snapshot timing, and fractional-SYP rounding policy remain open. No production code, database, customer, wallet, order, HomsCard integration, or loyalty state may be changed under this draft.
