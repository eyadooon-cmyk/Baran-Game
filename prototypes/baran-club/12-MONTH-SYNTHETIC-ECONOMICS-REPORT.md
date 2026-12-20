# BARAN CLUB — 12-month synthetic economics report

Status: isolated engineering evidence only. This report uses synthetic fixtures created for tests. It does not read customer, order, wallet, supplier, or production database records. It is not a forecast, customer promise, financial commitment, or production activation approval.

## 1. Reference cohort

The deterministic 12-month test cohort contains three synthetic customers:

- `small`: one verified order per month with $5 realized profit.
- `growing`: monthly verified orders with $25 realized profit for the first three months and $50 thereafter, plus one verified $20 loss in month six.
- `loss-making`: alternating monthly results of $10 profit and $25 loss.

All fixture orders use completed status, successful fulfillment and dispatch, verified USD supplier cost, and no unresolved refund. The simulator excludes any order that does not satisfy those evidence gates.

## 2. Exact reference outputs

| Metric | Result |
|---|---:|
| Synthetic customers | 3 |
| Simulation period | 12 months |
| Verified orders included | 37 |
| Realized net profit | $475.00 |
| Points earned | 13,650 |
| Ending tiers | 2 Bronze, 1 Platinum |

The points figure is a synthetic result under the isolated tier-rate policy. It must not be used to credit any customer.

## 3. Conversion sensitivity — not approved policy

The simulator evaluates alternative points-per-USD assumptions without changing earned points:

| Assumption | Illustrative liability | Liability / $475 net profit |
|---|---:|---:|
| 500 points = $1 | $27.30 | 5.74% |
| 1,000 points = $1 | $13.65 | 2.87% |
| 2,000 points = $1 | $6.83 | 1.43% |
| 5,000 points = $1 | $2.73 | 0.57% |

These are gross face-value sensitivity calculations only. They do not model redemption caps, eligible-order restrictions, expiry, coupon stacking, actual redemption rates, breakage, tax, FX conversion, or checkout margin allocation. In particular, 1,000 points = $1 remains a test assumption and is not approved as a customer-facing promise.

## 4. Calculation and safety rules exercised

- The tier used for an order is the customer's tier immediately before that order.
- Only completed orders with successful fulfillment/dispatch, verified supplier cost, supported USD cost evidence, and no unresolved refund can enter the profit ledger.
- Positive realized profit can earn points at the pre-order tier rate.
- Verified zero-profit and loss events affect rolling 365-day tier qualification but earn no points.
- The rolling tier is refreshed at month-end in the simulation.
- Unverified, incomplete, uncosted, refund-pending, or otherwise invalid orders fail closed and are excluded.
- Conversion sensitivity does not change the points earned.
- Invalid scenarios and duplicate customer fixture IDs are rejected.

## 5. Validation evidence

The isolated BARAN CLUB unit-test workflow completed successfully with 100 tests passed and 0 failed on commit `65143f7f8b5cf172fb708e48a640aa685152dfd8`. The current PR-head PostgreSQL ledger integration, admin prototype browser coverage, HomsCard live-cost disposable integration, Master Engineering Control, full regression/Deno checks, mobile smoke gate, and CodeQL were also observed completed successfully for that PR head.

The mobile workflow's unauthenticated/isolated browser checks are not equivalent to a protected live-admin session. Do not claim that a real authenticated owner session was tested unless a separate session-backed acceptance run is recorded.

## 6. Decisions still required before customer launch

The following remain owner decisions or separate implementation gates:

1. Points conversion and whether any point-to-coupon redemption will exist at launch.
2. Minimum redemption, maximum discount, eligible categories, stacking, expiry, cancellation/refund restoration, and abuse limits.
3. Points expiry and any tier downgrade grace period.
4. An authoritative completed-order and partial-refund evidence model, including supplier-cost recovery allocation.
5. A separately reviewed, atomic production checkout integration before any coupon can discount an order.
6. Customer membership read path and scheduled tier refresh with server-derived identity and verified access controls.
7. Authenticated owner/admin acceptance using a protected session.

Until these are explicitly decided and separately reviewed, keep customer redemption, coupon checkout, production writes, customer point awards, and production activation disabled.

## 7. Scope boundary

This work changed only the isolated prototype and test/documentation files on the PR branch. It did not change production Supabase schema or data, customer balances, wallets, orders, purchase/shipping flows, suppliers, prices, or deployments. PR #775 remains Draft and unmerged.


## 8. Recalculation after owner-confirmed Syrian-pound thresholds — 2026-12-20

The synthetic cohort was recalculated against the revised development thresholds: Silver 10,000 SYP, Gold 30,000 SYP, Platinum 75,000 SYP, Diamond VIP 150,000 SYP, using the fixed 159.75 SYP/USD reference and nearest-cent USD engine thresholds. The cohort's verified net profit remains $475.00, but the growing customer now ends at Platinum and the cohort awards 13,650 synthetic points. Revised gross liability sensitivities are $27.30, $13.65, $6.83, and $2.73 for 500, 1,000, 2,000, and 5,000 points per USD respectively. The matching test expectations have been updated; CI for the new head is still required before these recalculated results are considered validated. No live data or production balances were involved.
