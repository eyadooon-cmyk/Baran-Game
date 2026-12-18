# BARAN CLUB — isolated database architecture (design draft)

Status: engineering design only. A review-only SQL schema draft now exists at `prototypes/baran-club/sql/001_isolated_schema_draft.sql`; it is not in the Supabase migrations directory, has not been applied, and is not approved for production.

## 1. Verified production schema facts (read-only inspection, 2026-12-18)

- `orders` contains `id`, `user_id`, `product_code`, `status`, `total_price_usd`, `exchange_rate`, and timestamps.
- `products` contains `product_code` and `category`; category must be read from the product row, not guessed from a product-code prefix.
- `order_fulfillment` contains `order_id`, `supplier_status`, `dispatch_state`, `supplier_total_cost`, `supplier_cost_currency`, `supplier_cost_exchange_rate`, and `refund_status`.
- Legacy `customer_loyalty` stores integer `points_balance` and `lifetime_earned`.
- Legacy `loyalty_transactions.points` is integer and positive-only; its transaction type carries meaning/direction.
- Existing RLS blocks client-side writes to legacy membership and transaction tables. Customers can read only their own membership/transactions; legacy coupons deny direct client access.
- These legacy tables and triggers are not the BARAN CLUB v2 storage layer. Do not write to them or alter their existing behavior.

## 1A. Isolated test-project audit — 2026-12-18 (read-only)

The separate Baran-Restore-Test project is not a blank database. It contains legacy customer_loyalty, loyalty_transactions, loyalty_tiers, store_coupons, and coupon_redemptions objects. loyalty_coupons does not exist.

The test project's public.orders table has an ENABLED trigger named baran_award_order_loyalty_points. Its legacy function awards floor(total_price_usd * 10) points for categories game, ai, vpn, and app after its own fulfillment/cost checks. This is not the v2 profit-share rule. Do not update order status or perform order writes in this test project while that trigger remains enabled. No trigger change is part of this design step.

The test project was rechecked: SELECT 1 succeeded, health checks completed with no findings, and migration history was readable. The v2 SQL draft's PL/pgSQL dollar-quoting syntax was corrected and the full script parsed successfully inside a transaction that was rolled back. A follow-up check confirmed that no baran_club_private schema persisted. This is syntax validation only, not a schema installation or integration test.

## 2. Proposed isolation boundary

Use a dedicated non-exposed schema named `baran_club_private` for the new ledger, account snapshots, policy versions, and coupon state. Do not expose this schema through Supabase Data API. Do not grant `anon` or `authenticated` direct table access.

Only narrowly scoped server-side functions may write. Any customer-facing read endpoint must derive the customer identity from `auth.uid()`; it must never accept a caller-supplied user id as authority. If a `SECURITY DEFINER` function is necessary, pin its `search_path`, fully qualify objects, check `auth.uid()` in the body, and explicitly revoke default PUBLIC execution before granting only the intended role. Prefer a server-side Edge Function with service-role credentials held only in server secrets for award processing.

## 3. Proposed entities

### `baran_club_private.policy_versions`
- `policy_version` primary key (immutable string, e.g. `v1-sim-2pct`)
- `is_simulation_only` boolean
- No category eligibility column or category allowlist. Category is optional product analytics metadata only; new/unknown categories are automatically covered.
- `profit_reward_rate` numeric(9,6) (Bronze/base rate; must match the Bronze entry)
- `tier_reward_rates` JSONB with exactly five immutable entries: Bronze 2.0%, Silver 2.1%, Gold 2.2%, Platinum 2.3%, Diamond VIP 2.4% (simulation defaults only; nondecreasing)
- `tier_profit_thresholds` JSONB with exactly five immutable entries: Bronze $0, Silver $100, Gold $300, Platinum $750, Diamond VIP $1,500 (simulation defaults only; nondecreasing)
- `points_per_usd` numeric(12,4) (test baseline 1000; not a customer promise)
- `effective_from`, `created_at`, `created_by`
- Published versions are immutable; a changed rule creates a new version.

### `baran_club_private.accounts`
- `user_id` primary key / FK to auth.users
- `available_points` numeric(20,6), non-negative
- `lifetime_earned_points` numeric(20,6), non-negative
- `rolling_365d_eligible_profit_usd` numeric(20,6), calculated from verified earn-ledger profit in the rolling 365-day window
- `tier_code` constrained to bronze/silver/gold/platinum/diamond_vip
- `tier_calculated_at`, `created_at`, `updated_at`
- Fractional point precision is retained; redemption may spend only whole points. Tier qualification uses realized profit, independent of points balance.

### `baran_club_private.ledger`
- UUID primary key
- `user_id` FK, `source_order_id` nullable FK, `event_key` unique
- `event_type` constrained to earn / redeem / reversal / adjustment
- `points_delta` numeric(20,6), signed; never stored as floating point
- `profit_usd`, `sale_usd`, `supplier_cost_usd` numeric snapshots where relevant
- `policy_version`, `reason_code`, `metadata` JSONB, `actor_id`, `created_at`
- Append-only: no update/delete grants; reversals append a compensating event referencing the original ledger row.
- Unique partial index for one earning event per source order; unique event key protects retries.

### `baran_club_private.coupons`
- UUID primary key, `user_id`, unique opaque code hash (store no reusable plaintext secret if not needed)
- `points_spent` integer, `discount_amount_usd` numeric(12,2)
- `status` active / reserved / redeemed / cancelled
- `reserved_order_id`, `reservation_token`, `reserved_until`
- `redeemed_order_id`, `redeemed_at`, `created_at`, `expires_at`
- Unique order-use constraint; coupon state changes only through transactional server functions.

### `baran_club_private.coupon_events`
- Append-only event history for issued/reserved/released/redeemed/cancelled/reissued transitions.
- Unique idempotency key per action; actor and reason required for manual cancellation.

## 4. Award calculation contract

For each candidate order:
1. Join order to product by exact `product_code` and to its single authoritative fulfillment record by `order_id`.
2. Require `orders.status='completed'`, `supplier_status='completed'`, `dispatch_state='succeeded'`, `refund_status='not_required'` (or a separately specified settled-refund state), and a positive sale amount.
3. Do not gate by product category. All automatic-store products are covered, including unknown/future categories; category is optional analytics metadata only. BARO manual is outside scope.
4. Require verified positive supplier total cost. For USD costs use the stored value directly. For non-USD costs, require a valid recorded supplier-cost exchange rate and a separately tested conversion rule; otherwise mark pending/rejected, never estimate.
5. Calculate realized gross profit = sale USD - supplier cost USD. Require strictly positive profit.
6. Calculate the customer's pre-order tier from verified earn-ledger profit in the preceding 365 days. Read that tier's reward rate from the immutable policy version, then calculate exact points = current order profit USD × tier reward rate × points-per-USD. The current order's profit moves the tier for the next order, not its own reward rate. Store the tier/rate snapshot.
7. Insert the ledger earning event and update the account under one transaction/row lock. Duplicate event key returns the existing award, not a second credit.

No client request, checkout start, supplier retry, or status-only update may mint points without the full evidence above.

## 5. Refund and coupon rules still requiring final policy

- Full/partial refunds append a linked reversal proportional to the refunded net sale and associated cost; no ledger deletion.
- Do not silently allow negative balances if previously awarded points were spent. Define hold/debt/customer-notice behavior before activation.
- Coupon reservation expires and releases without consuming points twice.
- Coupon redemption is atomic with a verified completed eligible order; check post-discount realized profit remains strictly positive.
- Coupon restoration after refund must never coexist with a points restoration for the same value.
- Coupon face value, minimum order amount, expiry, category restrictions, and partial refund handling remain not approved.

## 6. Required automated tests

- Award same order 10 times / concurrent workers: exactly one earning event and one account increment.
- Missing fulfillment, missing cost, unknown currency/rate, failed dispatch, or unresolved refund: zero award with explicit reason. Any category remains covered when economics/fulfillment pass.
- Zero and negative profit: zero award.
- Decimal precision: seven Rahaf fixture profits 0.03 + 0.38 + 0.38 + 0.08 + 1.52 + 0.10 + 0.06 = $2.55; at 2% and 1,000 points/USD total is exactly 51.000000 points. This remains a test fixture, not a live customer credit.
- Redemption concurrency: two simultaneous requests cannot overspend; idempotent retry returns same coupon.
- Coupon ownership, expiry, reservation release, one-order use, and post-discount profitability.
- Full and partial refund before/after redemption; reversal does not create silent negative balance.
- RLS/authorization: customer A cannot read customer B; client cannot insert/update/delete ledger, accounts, coupons, policy.
- Verify no changes to legacy loyalty, BARO/manual flow, orders, wallet, supplier dispatch, checkout, Free Fire, PUBG, or product prices.

## 7. Rollout gates

1. Complete historical simulations with more customers and categories.
2. Validate tier-aware SQL and implement customer read/expiry refresh; separately decide whether a downgrade grace period is desired.
3. Resolve refunds/debt and coupon lifecycle.
4. Build a disposable isolated test project/schema; do not use production for destructive test cases.
5. Run migrations and security advisors in that isolated environment; test RLS and concurrent transactions.
6. Run full regression and real mobile browser smoke test.
7. Read-only customer preview first.
8. Only after explicit activation decision: production migration, then controlled backfill/award with dry-run report and duplicate audit.

## 8. SQL draft status

The SQL draft creates the private schema, core tables, constraints, indexes, RLS enablement, client-role revokes, append-only triggers, and the server-only `award_completed_order(uuid)` function. The award function is granted only to `service_role`; it locks the source order and member account, derives eligibility and financial inputs from authoritative rows, selects the pre-order tier using verified earning profit in the rolling 365-day window, reads thresholds and tier rates from the immutable policy version, inserts one ledger event with tier/rate snapshot, and refreshes the account's cached tier after the award. Earlier earning/ledger tests passed disposable PostgreSQL 17 CI; the latest tier-aware SQL and promotion assertions are awaiting current PR-head PostgreSQL validation. Reversal balance projection, redemption, coupon settlement, customer tier reads/expiry refresh, and refund/debt handling are not implemented. The Supabase test project was used only for a syntax check inside a transaction ending in ROLLBACK; no schema persisted there. This is not a production security approval or authorization to apply the draft. Do not copy it into production migrations.

## 9. Explicit safety boundary

This document does not authorize or perform any production DDL/DML, award points to Rahaf or any customer, create coupons, send notifications, or change checkout/order/wallet/supplier/pricing behavior. No production table is altered by this design.
