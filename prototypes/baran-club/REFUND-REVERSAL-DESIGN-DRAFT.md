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

## 8. Production schema findings (read-only inspection, 2026-12-18)

The current production schema was inspected read-only. These findings narrow the refund contract:

- `public.order_fulfillment.refund_status` supports `not_required`, `pending`, `completed`, and `blocked`; it also stores nullable `refund_transaction_id`.
- `refund_transaction_id` has no declared foreign key to `public.wallet_transactions(id)`; the existing refund function writes the wallet transaction id into this field.
- The existing `public.baran_refund_failed_supplier_order(order_id, reason)` locks the order and fulfillment rows, only permits refund when supplier status is `failed`, rejects an order already `completed`, returns the full original order amount in its original payment currency to the customer wallet, creates one `wallet_transactions` row of type `order_refund`, and marks fulfillment `refund_status='completed'` and dispatch `refunded`. It is idempotent by checking for an existing `order_refund` transaction for that order.
- `baran_supplier_finalize_order` calls that refund routine only after a supplier failure. Its successful path sets order completed and refund status to `not_required`. Its unknown path explicitly does not refund.
- No separate authoritative partial-refund record, refund-line allocation, refunded amount, supplier cost recovery amount, or completed-order refund workflow was found in the inspected schema/functions.
- `public.coupon_redemptions` is linked to `public.store_coupons`, not a dedicated BARAN CLUB coupon table. It records coupon, user, order, discount amount/currency and creation time, with one redemption per order. It has no reservation/expiry/settlement lifecycle columns.

Consequences:
1. The existing failed-supplier full-refund path cannot reverse BARAN CLUB points, because a qualifying earn requires a completed successful fulfillment; failed supplier orders do not qualify for earning in the first place.
2. There is currently no verified production event from which to calculate a reversal of points already earned on a completed order. Do not invent a percentage or attach the failed-supplier refund event to an unrelated earning.
3. Do not reuse `coupon_redemptions` as the BARAN CLUB coupon lifecycle. A dedicated isolated design is required, with reservation, expiry, consumption, cancellation and a unique settlement reference.
4. Before implementing reversal RPCs, the business must define whether completed fulfilled orders can be refunded at all, how that refund is represented, and how any supplier cost recovery is recorded. Until then, reversal of earned points remains blocked by missing source-of-truth data.

This inspection made no database changes and read no customer secrets. It did not modify any order, wallet, refund, coupon or loyalty record.

