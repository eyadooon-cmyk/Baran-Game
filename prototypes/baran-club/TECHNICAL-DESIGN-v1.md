# BARAN CLUB — technical design v1 (proposal only)

Status: design artifact only. Not approved for production implementation.

## 1. Product rules under evaluation

- Membership tier is calculated from signed, verified net realized profit across all BARAN automatic-store purchases in a rolling 365-day window. Verified losses reduce the tier total; customer spend and points balance do not determine membership.
- Owner-confirmed customer-facing thresholds: Bronze is the starting tier and Silver begins at 10,000 new SYP. Gold, Platinum, and Diamond VIP thresholds are not approved and must remain unset. The rolling-365-day basis remains signed, verified net realized profit; the internal isolated engine uses USD cents with the fixed 159.75 SYP/USD reference and stores canonical SYP display thresholds separately.
- Reward rates and point-conversion rules are not approved. No tier-specific percentage or customer reward amount may be emitted by the calculator or presented as a policy. Historical simulation rates elsewhere in this document are non-binding test inputs only.
- Point conversion remains undecided. 1,000 points per $1 is a simulation sensitivity only, not an approved customer promise or production award authorization.
- The isolated SQL draft implements a database-side rolling-profit tier snapshot and per-account serialization. Do not treat any historical reward-rate field or snapshot as an approved customer benefit. Customer reads and scheduled refresh are not connected; tier aging/downgrade must not be claimed as automatic until a read/refresh path exists.
- Points balance is spendable; lifetime earned points are historical and never reduced by redemption. Spending points must not affect tier.
- Fractional points must be retained at customer level (or as exact ledger decimals) and carried forward. Never floor each order independently and discard fractions. Redemption remains limited to whole points.
- Coupons are discounts, not cash, not wallet balance, and not withdrawable.
- Completed-order partial-refund evidence and supplier-cost recovery are not currently represented by an authoritative production record. Reversal RPCs remain blocked; never estimate reversed profit or points by applying a simple refund percentage.

- Points do not expire at launch in the conservative design baseline. No separate tier grace period is used; tier remains based on the rolling 365-day window. These are isolated design defaults, not production activation.
- Point-to-coupon redemption is excluded from the first release design. No percentage benefit, coupon value, or customer-facing reward promise is authorized.

## 2. Eligible order lifecycle

A completed order may be considered for points only after all of these are true:
1. Order transitions into completed.
2. A matching fulfillment record exists.
3. Supplier status is completed and dispatch state is succeeded.
4. Supplier total cost and its currency are valid and convertible using the recorded supplier exchange rate where required.
5. The sale amount and verified cost are positive and comparable in USD.
6. Realized gross profit is strictly positive.
7. The order is a real BARAN automatic-store order. Product category, supplier, creation method, and whether the product existed when the loyalty system was launched MUST NOT exclude it. There is no category allowlist or category-based opt-out.

If any financial/fulfillment evidence is missing, do not award points yet. Record a diagnosable pending/rejected reason for administrative review; never estimate missing supplier cost. A missing, new, renamed, or unrecognized category is not a rejection reason: resolve the product/order identity from authoritative order data and apply the same reward rules.

## 3. Universal product coverage (mandatory)

- Every product actually sold through BARAN's automatic customer store is covered, including all current categories and any future category only after it is introduced. Coverage is universal and does not depend on category name or product type.
- Coverage is independent of supplier (HomsCard today or any future supplier), catalog sync vs manual product creation, product age, category label, and the order UI used.
- Never implement `eligible_categories`, category allowlists/denylists, hard-coded product-code lists, or a category switch that can silently exclude a newly added product.
- Product creation and category creation must inherit BARAN CLUB automatically without a separate opt-in step. Add regression tests that create a product/order with a previously unseen category and verify the reward path accepts it when fulfillment and positive-profit checks pass.
- The only exclusions are lifecycle/economic/safety conditions, not product taxonomy: failed or unverified delivery, unresolved refund, missing verified cost/FX, non-positive realized profit, or a non-BARAN/manual flow. BARO manual is outside scope.

## 4. Idempotency and accounting

- One earning event per order, enforced by a database unique constraint on the source order and event type.
- Processing the same completion event again must return the original result and must not add points twice.
- Keep an append-only reward ledger. Each row has a stable event key, customer, order reference where applicable, event type, exact points amount, reason, actor/source, policy version, and timestamp.
- Preserve exact fractional points in a numeric/decimal representation; do not use binary floating-point for financial or point accounting.
- Do not infer the balance by summing mixed transaction types unless direction is explicit. Prefer explicit event types and a deterministic balance update under row lock.
- Redemption must lock the customer balance, verify sufficient whole points, create one unique coupon, append one redemption ledger event, and commit atomically.
- Concurrent redemption requests must not overspend the balance. Unique coupon code and idempotency key are required.
- Manual adjustments require authorized admin identity, non-empty reason, and audit trail.

## 5. Coupon lifecycle

Proposed states:
- active: issued and unused.
- reserved: temporarily attached to a checkout/order, with expiry and a unique reservation token.
- redeemed: successfully applied to one eligible completed order.
- cancelled: invalidated by an authorized system/admin action, with reason.

A coupon must never be considered redeemed merely because a checkout started. A reservation timer triggers reconciliation only; it must not release a coupon while supplier/payment outcome is unresolved. The current isolated RPC supports release only after a verified supplier failure and matching full wallet refund; pre-dispatch no-charge cancellation is not implemented because no durable authoritative proof contract has been established. Final redemption occurs atomically with the authoritative successful settlement, only once.

Before applying a coupon:
1. Verify ownership and active/reserved state.
2. Verify expiry and any minimum spend/product/category restrictions.
3. Verify coupon is not already linked to another order.
4. Recalculate verified order gross profit after discount.
5. Reject if post-discount profit is zero or negative, or if discount exceeds the approved reward budget.
6. Record the coupon-to-order relationship in a dedicated, correctly keyed table or a rigorously constrained coupon record. Do not reuse the existing store-coupon redemption table unless its foreign keys and semantics are deliberately redesigned.

## 6. Refunds, cancellations, and reversals

- Before points are awarded, cancelled/failed orders earn zero.
- If an order is refunded after earning, append a reversal event linked to the original earning event; never delete history. This remains a blocked implementation gate until production exposes an authoritative completed-order refund record and the matching supplier-cost recovery allocation.
- If the customer already spent those points, do not silently make the points balance negative. Define a debt/hold policy and customer messaging before activation.
- Partial refunds remain blocked until the authoritative refunded-sale amount and associated supplier-cost recovery are recorded. Do not infer profit or points reversal from a simple refund percentage.
- Coupon refunds need a separate policy: restore coupon only if it was not consumed, or issue a replacement only after validation. Never restore both coupon and points.

## 7. Tier calculation and downgrade behavior

- Tier is derived from signed, verified net realized profit in a rolling 365-day window, not customer spend or points balance. Gains increase the total; verified losses reduce it.
- Exclude refunded amounts and orders without verified fulfillment/cost evidence.
- The isolated award function recalculates the pre-order tier on qualifying order completion and refreshes the account cache after the award. Customer-facing reads and scheduled expiry refresh are not connected; implement one before claiming automatic downgrade when old profit ages out.
- Downgrade grace period is undecided. Do not implement a grace period or imply one exists. Recalculate from the rolling 365-day signed-profit window only after the owner explicitly approves the downgrade policy.
- Tier thresholds and benefit definitions must come from one authoritative configuration source, not duplicated constants in triggers and frontend code.

## 8. Data model decisions required before migration

Do not alter production schema until these are approved:
- Whether to extend current loyalty_transactions or introduce a new append-only ledger.
- A dedicated order reward event key and uniqueness rule.
- A rolling-365-day realized-profit tier snapshot; current isolated SQL computes it from verified earn-ledger profit using thresholds/rates from one immutable policy version.
- Coupon reservation and expiry columns/state machine.
- A dedicated coupon redemption relation to automatic orders.
- Partial refund representation and point reversal policy.
- Fractional point carry for tiny-profit orders.
- Explicit ledger direction semantics; existing points CHECK requires positive values, so event type must carry direction.

## 9. Required tests before any production activation

- Duplicate completion event: exactly one award.
- Missing fulfillment/cost/rate: zero award and visible reason.
- Zero/negative profit: zero award.
- Every current and future category is included without category configuration; unknown/new category fixture must earn when all financial/fulfillment checks pass.
- Product created manually after launch and product imported by supplier sync receive identical coverage.
- Supplier replacement or addition does not change eligibility.
- Low-margin product and fractional-point boundary.
- Concurrent two-device redemption of the same balance/coupon.
- Coupon ownership, expiry, reuse, and order-link uniqueness.
- Post-discount profit boundary at exactly zero and just above zero.
- Full and partial refund before and after point spending.
- Tier threshold boundaries and rolling 365-day expiry.
- Grace-period entry/exit and timezone boundary.
- RLS: customer reads only own membership, ledger, and coupons; no client-side balance mutation.
- No regression to purchase, wallet, supplier, Free Fire, PUBG, or existing checkout flows.

## 10. Explicit non-goals

- No production DB writes or migrations.
- No activation of the disabled automatic award trigger.
- No changes to the legacy manual BARO flow.
- No coupon use on automatic orders until the new lifecycle is implemented and tested.
- No live supplier calls, order creation, balance changes, pricing changes, or customer notifications.
- No merge to main as part of this design step.

## 11. Decision gates

1. Confirm the authoritative evidence and signed net-realized-profit calculation across all automatic-store categories.
2. Finalize reward budget and exact fractional-point carry behavior.
3. Keep only the Silver threshold at 10,000 new SYP. Reward rates, point conversion, and upper-tier thresholds require separate explicit approval.
4. Decide points expiry and downgrade grace policy; both remain open and must not be guessed.
5. Approve coupon conversion, restrictions, and atomic checkout/refund behavior.
6. Establish authoritative completed/partial-refund and supplier-cost recovery evidence.
7. Only then prepare a separately reviewed production implementation and release plan.

## 12. Read-only production-data revalidation — 2026-12-18

This appendix records an aggregate-only, read-only query against the current production database. No customer identifiers were returned, and no rows were changed. It is evidence for discussion, not approval of any policy.

### 365-day order evidence

- Completed orders observed: **8** across **2** customers.
- All 8 had a matching fulfillment record, supplier status `completed`, dispatch state `succeeded`, USD supplier cost, and no refund flag.
- **7 game orders** qualified under the current candidate eligibility checks: verified positive USD cost and strictly positive realized gross profit.
- **1 telecom order** did not qualify because its realized gross profit was not positive. Telecom remains covered by the universal automatic-store rule; the order earns zero solely because its verified realized profit was non-positive, not because of its category.
- Qualifying game orders: sales **$46.48**, supplier cost **$43.93**, realized gross profit **$2.55** across **1** customer.
- There are **7 existing customer_loyalty accounts**. When the candidate rolling-365-day game spend is applied to those accounts, all 7 remain below $50; the highest eligible spend is **$46.48**. Candidate tier distribution: Bronze 7, Silver 0, Gold 0, Platinum 0.

### Reward-budget sensitivity

| Candidate share of realized profit | Budget equivalent |
|---|---:|
| 1.0% | $0.0255 |
| 2.0% | $0.0510 |
| 3.0% | $0.0765 |
| 3.3% | $0.0842 |
| 3.6% | $0.0918 |
| 3.9% | $0.0995 |

At 1,000 points per $1 coupon face value, the 2% working simulation baseline yields **51 exact points** across the seven eligible orders for the first qualifying customer. The individual unrounded point amounts are 0.6, 7.6, 7.6, 1.6, 30.4, 2.0, and 1.2. These sum to exactly 51.0; a read-only SQL arithmetic check confirmed 51.0000 exact points. Flooring each order separately would retain only 48 whole points and discard 3.0000 fractional points. This is a design fixture only and has not been inserted into any customer account or loyalty ledger.

At the earlier 3% sensitivity rate, aggregating fractional points across the eligible set yields **76** whole points, while flooring each order independently yields **73**; **3.50 fractional points** would be discarded by per-order flooring.

### Interpretation and limits

- These figures are a small historical sample, not a forecast and not evidence that any customer should receive points now.
- Historical simulation note only: the observed telecom order had non-positive profit and therefore earned no points under the earlier test fixture. This does not exclude telecom or any other category from BARAN CLUB; all automatic-store categories are covered universally when the order has verified positive profit for earning.
- The percentage values in this historical sensitivity section are unapproved simulation inputs only. They are not an owner-confirmed schedule, must not be used by the current calculator, and do not authorize awarding points.
- This 2026-12-18 aggregate sample used earlier candidate spend thresholds and is historical context only. It must not be used to validate or replace the later owner-confirmed $100/$300/$750/$1,500 signed-profit thresholds.
- No points were awarded, no tier was changed, and no coupon was created.
- Re-run the same aggregate analysis over a larger history and across more customers before approving thresholds, reward rates, or multipliers.


## Historical tier/reward proposal — superseded 2026-12-24

The five-tier thresholds and 2.0%–2.4% reward-rate schedule recorded in earlier revisions of this document are withdrawn and are not current policy. They remain only as historical design context and must not be used in code, tests, customer copy, or reward calculations.

Current policy: Bronze is the starting tier; Silver begins at 10,000 new SYP. Gold, Platinum, and Diamond VIP thresholds are unset. Reward rates and point conversion are unapproved. The calculator selects only Bronze/Silver and returns no reward-rate field. Any future benefit requires a separate explicit owner decision and review.

The rolling 365-day signed, verified net-realized-profit basis remains a design direction, but no production award, customer points, or coupon activation is authorized.

## 13. Net realized profit qualification — required SQL parity

Tier qualification must sum signed verified realized profit across all completed BARAN automatic-store orders in the rolling 365-day window. Verified gains increase the tier total; verified losses reduce it. Negative net profit remains Bronze. Loss-making and zero-profit orders earn no points, but verified losses still affect tier qualification. Any future reward formula requires separate owner approval; the current tier calculator only determines the tier and does not calculate rewards.

The isolated JavaScript calculator and SQL draft now implement signed realized-profit events separately from the points ledger. The award function selects the pre-order tier, awards points only when realized profit is positive, records verified zero/loss events without points, and refreshes the tier atomically. Disposable PostgreSQL tests cover loss-driven tier downgrade, the next order's pre-order reward rate, and negative rolling net profit. This remains isolated draft code and has not been deployed to production. Reversal events remain blocked until authoritative refund and supplier-cost recovery evidence is available. Keep PR #775 Draft pending the full test suite; do not activate or merge to production.


## 14. Owner-confirmed Syrian-pound tier threshold update — 2026-12-20

This historical 2026-12-20 section is superseded by the 2026-12-24 policy correction below. Only Silver at 10,000 new SYP is approved; upper-tier thresholds, reward rates, and point conversion remain unset. Do not use the historical USD equivalents or five-tier values in current code or customer-facing copy.


## Policy correction — 2026-12-24

This correction supersedes earlier statements in this document and older simulation fixtures that described Gold 30,000 SYP, Platinum 75,000 SYP, and Diamond VIP 150,000 SYP as owner-confirmed thresholds. The only approved numeric threshold is Silver at 10,000 new SYP. Upper-tier thresholds are unset; they are not eligible for tier selection and must not be presented as confirmed customer policy. The isolated JavaScript calculator now selects only Bronze/Silver, and the isolated SQL policy defaults store null upper-tier thresholds. The five-tier visual ladder may remain as a design preview, but upper-tier thresholds and rates remain non-binding simulation concepts. No production database, account, reward, checkout, or supplier state was changed.


## Current policy correction — 2026-12-24 (supersedes historical USD threshold and rate examples)

The only approved numeric tier threshold is Silver at **10,000 new SYP**; Bronze is the starting tier. Gold, Platinum, and Diamond VIP thresholds are unapproved. Reward rates and point conversion are unapproved; no reward rate may be emitted or inferred. Historical USD-cent equivalents, fixed 159.75 examples, five-tier threshold tables, and 2.0%–2.4% schedules above are historical/simulation context only and must not be used by current code, tests, customer copy, or production tier selection.

The current isolated JavaScript tier core compares signed, verified SYP-normalized profit against 10,000 SYP. USD-source events require immutable FX snapshot provenance. The source-rate selection, capture timing, and fractional-SYP rounding rule are not yet approved; no live-rate lookup or historical revaluation is permitted. This JavaScript contract does not authorize or implement production conversion, schema, awards, or refund correction.


## Owner-approved five-tier thresholds — 2026-12-25 (supersedes prior upper-tier statements)

The owner approved the complete internal tier ladder: Bronze is the starting tier; Silver 10,000; Gold 25,000; Platinum 50,000; Diamond VIP 100,000 new SYP. These are internal qualification thresholds based on signed, verified net realized profit over a rolling 365-day window beginning no earlier than activation. Verified losses reduce the total. This decision supersedes earlier statements in this document that upper-tier thresholds were unset or unapproved.

**Customer privacy:** Never expose any threshold amount, BARAN profit, supplier cost, direct cost, or margin in customer-facing UI or copy. Customer messaging may refer only to qualifying activity and membership levels; do not show financial amounts or financial progress bars. Thresholds belong in the internal policy engine and authorized admin views only.

This policy approval does not activate the club or authorize points, coupons, discounts, reward rates, production writes, migrations, function deployments, or changes to checkout, wallet, orders, pricing, or suppliers. Canonical decision file: prototypes/baran-club/OWNER-APPROVED-TIER-THRESHOLDS-2026-12-25.md.
