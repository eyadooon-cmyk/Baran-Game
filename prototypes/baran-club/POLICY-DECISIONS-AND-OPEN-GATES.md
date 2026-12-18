# BARAN CLUB — owner-confirmed policy direction and open gates

Status: isolated implementation policy draft. This records the owner's latest decisions for development and tests. It is not a production activation authorization.

## 1. Confirmed membership ladder

Membership is based on BARAN's verified realized positive profit from the customer's automatic-store purchases over a rolling 365-day window. It is not based on customer spend, points balance, lifetime points, or supplier identity.

| Tier | Rolling 365-day realized profit | Reward rate on the eligible order's realized profit |
|---|---:|---:|
| Bronze | Starting tier | 2.0% |
| Silver | $100 | 2.1% |
| Gold | $300 | 2.2% |
| Platinum | $750 | 2.3% |
| Diamond VIP | $1,500 | 2.4% |

Thresholds are inclusive: reaching the exact threshold qualifies for that tier. Tier is calculated before the current order's earning is awarded; the order's own profit affects the next tier evaluation, not its own reward rate. No retroactive repricing of earlier reward events.

## 2. Universal coverage

Every product sold through the BARAN automatic store is covered regardless of current/future category, supplier, manual catalog creation, supplier synchronization, import method, or creation date. Category and supplier are analytics dimensions only. BARO manual remains outside the automatic-store scope. Examples of possible future categories are not claims that those categories currently exist in BARAN.

## 3. Verified profit basis

Use the order's immutable sale snapshot and the fulfillment's verified supplier-cost snapshot. USD cost is used directly. SYP cost is converted using the exchange-rate snapshot stored with that fulfillment/order. Missing or invalid financial evidence, unverified delivery, unresolved refund state, or non-positive realized profit yields no earning.

## 4. Reward calculation direction

The selected tier rate applies to verified realized positive profit, not the customer's full purchase amount. Calculations must retain fractional points exactly and must not round each order down independently. The 2.0%–2.4% schedule is the agreed working direction for isolated development and liability simulation. The exact rates are stored in each immutable policy version; they are not hard-coded as a live production setting.

The existing 1,000 points per $1 coupon-face-value conversion remains a test assumption only; it has not been separately approved as a customer promise. Coupon issuance/redemption must remain disabled until conversion, minimum redemption, discount caps, and atomic checkout integration are approved.

## 5. Selected engineering policy for spent-point reversals

For an order whose earned points must later be reversed after a confirmed completed-order refund, use this conservative policy in design and isolated tests:

1. Never make the customer's spendable points balance negative.
2. Reverse any points still available immediately; record any remainder in a separate append-only `points_recovery_due` ledger linked to the original earning and confirmed refund correction.
3. Offset future earned points against the due amount before adding any remainder to spendable points.
4. While a due amount remains, block loyalty-point redemption only; do not block normal store purchases or wallet use.
5. Show the due and each offset transparently in loyalty history. Disputes and exceptional waivers require an audited support/owner decision; never silently erase a due.
6. A duplicate refund or earning event must never create a second reversal or offset.

Example: 120 points need reversal and only 45 remain spendable. Reverse 45 and record 75 due. A later 30-point earning clears 30 of that due, leaving 45 due and zero new spendable points.

This is the selected design direction because it avoids negative customer balances and protects the points ledger without affecting paid purchases. It is not production authorization: the behavior remains unimplemented until the refund evidence source, dispute process, owner approval, and a separate release review are complete.

## 6. Still undecided — do not invent defaults

- Points expiry: 12 months, 24 months, or no expiry.
- Tier downgrade grace: immediate rolling-window recalculation or a grace period.
- Authoritative completed-order refund and partial-refund representation and settlement evidence.
- Coupon face value conversion, redemption minimum, caps, expiry, and restoration policy.
- Whether tier benefits include non-points privileges and their cost limits.
- Customer notification timing and wording.

Until each item is explicitly approved, keep its behavior unimplemented or disabled. In particular, do not implement a grace period or expiry policy based on an assumption.

## 7. Implementation status

- Pure JavaScript tier calculation and reward-rate mapping are isolated prototype code.
- The isolated SQL draft selects the tier-specific rate from the immutable policy version and records signed verified profit separately from the points ledger. Current PR-head PostgreSQL ledger, loss-offset, coupon lifecycle, checkout-contract, finalizer/refund-definition isolation, and concurrency tests pass.
- Production schema, orders, wallets, checkout, suppliers, prices, loyalty accounts, and customer balances remain untouched.
- The existing production supplier refund path only refunds an order after supplier failure and explicitly rejects orders already marked completed. The admin refund action calls that same failed-supplier-only path. No supported completed-order or partial-refund workflow was found in the production code reviewed. Therefore the prototype deliberately rejects profit reversal/adjustment events; it must not guess refund amounts, supplier cost recovery, or reverse points until a separate authoritative completed/partial-refund ledger workflow is designed and approved.
- The PR must stay Draft and must not merge or deploy to production as part of this work.

## 8. Net realized profit decision — isolated development

Tier qualification uses **net verified realized profit** over the rolling 365-day window: every verified completed automatic-store order contributes signed profit. Gains increase qualification profit; verified losses reduce it. A negative total remains Bronze. A loss-making or zero-profit order earns no points, but its verified loss still reduces tier qualification. Reward rates apply only to positive realized profit, using the tier held before the current order.

The JavaScript calculator and isolated SQL draft now use a separate signed realized-profit event per verified completed order. The SQL award function selects the pre-order tier, awards points only for positive realized profit, records zero/loss events without points, and refreshes the rolling tier atomically. The disposable PostgreSQL integration test now covers a loss-driven Silver-to-Bronze downgrade, the next order using Bronze rate, and a negative rolling total. This SQL work is still isolated draft code; it is not deployed to production. Reversal events remain blocked until authoritative refund and supplier-cost recovery evidence is available. The completed-order and partial-refund production paths are not currently implemented in the reviewed flow. All current PR-head checks pass, but the refund evidence and other policy decisions remain open; PR #775 remains Draft.
