# BARAN CLUB — refund and point-recovery design draft

Status: design proposal only. Not approved as customer policy and not implemented in SQL. This document deliberately does not choose a refund-to-points conversion rule because the authoritative refund schema and item-level refund evidence have not yet been verified.

## 1. Safety invariants

- Never update or delete an original earning ledger row.
- Every reversal is a new append-only event linked to exactly one original earning.
- Cumulative reversal for an earning must never exceed the original earned points.
- Spendable points must never become negative.
- Reprocessing the same refund event must not create another reversal.
- A refund must not restore both the coupon/discount and the same points value.
- All refund amounts, supplier-cost adjustments, and point calculations must come from verified server-side records; never accept them from the browser.

## 2. Proposed account projection

Keep three separate values:

- `available_points`: points the customer can spend now; always >= 0.
- `recovery_points`: points already spent but later invalidated by a refund; always >= 0.
- `lifetime_earned_points`: gross historical points ever earned; never reduced by redemption or reversal.

This is a proposed accounting mechanism, not a decision to impose a customer debt or collect money.

## 3. Reversal projection (illustrative mechanics)

For a verified reversal amount `R`:

1. Lock the original earning row and the member account in a consistent order.
2. Check the deterministic refund event key. If already processed, return the original reversal result without writing again.
3. Check that cumulative reversals plus `R` do not exceed the original earning.
4. Consume spendable points first: `from_available = min(available_points, R)`.
5. Add any remainder to the recovery bucket: `to_recovery = R - from_available`.
6. Append one negative reversal ledger event and update both account buckets in the same transaction.
7. Keep lifetime earned unchanged.

The recovery bucket is not a negative spendable balance. Future earned points would first clear recovery points, and only the remainder would become available. Whether this recovery rule is fair, permitted, and how it is explained to customers requires an explicit business-policy decision before activation.

## 4. Critical unresolved calculation

Do not calculate partial refund reversals by simply multiplying points by a refund percentage unless the actual refund records prove that the refunded amount represents the same proportion of the original eligible profit.

The correct reversal must be derived from authoritative refund evidence, including:
- refund transaction identity and final/settled status;
- refunded net sale amount and currency;
- associated supplier-cost reversal/credit, if any;
- line-item allocation for partial quantity refunds;
- the original earning policy version and calculation precision.

The production/test schema inspected so far did not establish a complete authoritative refund model. Therefore no reversal RPC should be written until those exact records and semantics are inspected.

## 5. Coupon interaction

A refunded order that used a loyalty coupon needs one mutually exclusive recovery path:
- If the coupon was never consumed, release its reservation; do not restore points.
- If the coupon was consumed and the order is refunded, follow one approved rule: restore the coupon value or restore equivalent points, never both.
- If a coupon was only partially applied/refunded, derive the restoration from the settlement record; do not infer it from checkout state.

Coupon recovery remains unimplemented.

## 6. Required disposable PostgreSQL tests before implementation approval

- Full refund while all earned points remain available.
- Full refund after some points were redeemed.
- Partial refund with verified proportional cost allocation.
- Multiple partial refunds whose cumulative amount equals, but never exceeds, the original earning.
- Duplicate refund event delivered sequentially and concurrently.
- Two different refund events racing against the same original earning.
- Future earning while recovery points are outstanding.
- Coupon reservation released before settlement.
- Coupon redeemed, then source order refunded: exactly one restoration path.
- Reconciliation: available points and recovery points agree with the ledger projection.
- Client roles cannot invoke reversal or mutate account/ledger state.

## 7. Stop conditions

Do not implement or activate reversals if:
- refund status/amount is not final and authoritative;
- supplier cost recovery cannot be determined for partial refunds;
- the refund-to-points formula is not approved;
- duplicate refund delivery can create duplicate reversals;
- account projection can become negative or diverge from the ledger;
- coupon and point restoration can both occur for one economic event.

No production schema, customer points, coupons, orders, wallet balances, supplier flows, or pricing are changed by this proposal.
