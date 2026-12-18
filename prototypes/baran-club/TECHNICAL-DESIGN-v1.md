# BARAN CLUB — technical design v1 (proposal only)

Status: design artifact only. Not approved for production implementation.

## 1. Product rules under evaluation

- Membership tier is calculated from eligible net spend in a rolling 365-day window.
- Candidate spend thresholds are $0 / $50 / $150 / $400. They are not approved.
- Points balance is spendable; lifetime earned points are historical and never reduced by redemption.
- A separate 365-day eligible-spend aggregate drives tier assignment. Spending points must not affect tier.
- Candidate reward budget: 3% of realized positive gross profit per eligible order, converted to integer points at 1,000 points = $1 coupon face value. This is a simulation candidate only, not a live rule.
- Tier multipliers are deliberately omitted from v1 until the reward budget is simulated across customers and categories. A multiplier must never bypass the per-order reward cap.
- Coupons are discounts, not cash, not wallet balance, and not withdrawable.

## 2. Eligible order lifecycle

A completed order may be considered for points only after all of these are true:
1. Order transitions into completed.
2. A matching fulfillment record exists.
3. Supplier status is completed and dispatch state is succeeded.
4. Supplier total cost and its currency are valid and convertible using the recorded supplier exchange rate where required.
5. The sale amount and verified cost are positive and comparable in USD.
6. Realized gross profit is strictly positive.
7. The order/category is explicitly included by the approved policy.

If any evidence is missing, do not award points. Record a diagnosable pending/rejected reason for administrative review; never estimate missing supplier cost.

## 3. Idempotency and accounting

- One earning event per order, enforced by a database unique constraint on the source order and event type.
- Processing the same completion event again must return the original result and must not add points twice.
- Keep an append-only reward ledger. Each row has a stable event key, customer, order reference where applicable, event type, positive integer points, reason, actor/source, and timestamp.
- Do not infer the balance by summing mixed transaction types unless direction is explicit. Prefer explicit event types and a deterministic balance update under row lock.
- Redemption must lock the customer balance, verify sufficient points, create one unique coupon, append one redemption ledger event, and commit atomically.
- Concurrent redemption requests must not overspend the balance. Unique coupon code and idempotency key are required.
- Manual adjustments require authorized admin identity, non-empty reason, and audit trail.

## 4. Coupon lifecycle

Proposed states:
- active: issued and unused.
- reserved: temporarily attached to a checkout/order, with expiry and a unique reservation token.
- redeemed: successfully applied to one eligible completed order.
- cancelled: invalidated by an authorized system/admin action, with reason.

A coupon must never be considered redeemed merely because a checkout started. Reservation expiry releases it safely. Final redemption occurs atomically with order settlement/completion, only once.

Before applying a coupon:
1. Verify ownership and active/reserved state.
2. Verify expiry and any minimum spend/product/category restrictions.
3. Verify coupon is not already linked to another order.
4. Recalculate verified order gross profit after discount.
5. Reject if post-discount profit is zero or negative, or if discount exceeds the approved reward budget.
6. Record the coupon-to-order relationship in a dedicated, correctly keyed table or a rigorously constrained coupon record. Do not reuse the existing store-coupon redemption table unless its foreign keys and semantics are deliberately redesigned.

## 5. Refunds, cancellations, and reversals

- Before points are awarded, cancelled/failed orders earn zero.
- If an order is refunded after earning, append a reversal event linked to the original earning event; never delete history.
- If the customer already spent those points, do not silently make the points balance negative. Define a debt/hold policy and customer messaging before activation.
- Partial refunds require proportional recalculation based on refunded sale amount and associated cost; do not assume full reversal.
- Coupon refunds need a separate policy: restore coupon only if it was not consumed, or issue a replacement only after validation. Never restore both coupon and points.

## 6. Tier calculation and downgrade behavior

- Tier is derived from eligible net spend in a rolling 365-day window, not points balance.
- Exclude refunded amounts and orders without verified fulfillment/cost evidence.
- Recalculate on qualifying order completion and on a scheduled daily reconciliation.
- Downgrade grace period (candidate 30 days) must be explicit and visible to customers. The system should store the grace deadline and explain the reason; do not let client-side time determine the tier.
- Tier thresholds and benefit definitions must come from one authoritative configuration source, not duplicated constants in triggers and frontend code.

## 7. Data model decisions required before migration

Do not alter production schema until these are approved:
- Whether to extend current loyalty_transactions or introduce a new append-only ledger.
- A dedicated order reward event key and uniqueness rule.
- A separate rolling-spend/tier snapshot or a query-based calculation strategy.
- Coupon reservation and expiry columns/state machine.
- A dedicated coupon redemption relation to automatic orders.
- Partial refund representation and point reversal policy.
- Fractional point carry for tiny-profit orders (current points are integer).
- Explicit ledger direction semantics; existing points CHECK requires positive values, so event type must carry direction.

## 8. Required tests before any production activation

- Duplicate completion event: exactly one award.
- Missing fulfillment/cost/rate: zero award and visible reason.
- Zero/negative profit: zero award.
- Each included category and excluded category.
- Low-margin product and fractional-point boundary.
- Concurrent two-device redemption of the same balance/coupon.
- Coupon ownership, expiry, reuse, and order-link uniqueness.
- Post-discount profit boundary at exactly zero and just above zero.
- Full and partial refund before and after point spending.
- Tier threshold boundaries and rolling 365-day expiry.
- Grace-period entry/exit and timezone boundary.
- RLS: customer reads only own membership, ledger, and coupons; no client-side balance mutation.
- No regression to purchase, wallet, supplier, Free Fire, PUBG, or existing checkout flows.

## 9. Explicit non-goals

- No production DB writes or migrations.
- No activation of the disabled automatic award trigger.
- No changes to the legacy manual BARO flow.
- No coupon use on automatic orders until the new lifecycle is implemented and tested.
- No live supplier calls, order creation, balance changes, pricing changes, or customer notifications.
- No merge to main as part of this design step.

## 10. Decision gates

1. Approve eligible categories and net-spend definition.
2. Approve reward budget and rounding/carry behavior.
3. Approve tier thresholds and downgrade grace policy after real-data simulation.
4. Approve coupon use restrictions and refund/debt behavior.
5. Only then prepare isolated test schema and implementation PR.
