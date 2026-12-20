# BARAN CLUB — completed-order refund and reward-reversal design

Status: design proposal only. No production implementation, migration, RPC, refund action, wallet movement, or customer-facing behavior is authorized by this document.

This design closes the accounting gap identified in the production audit: the reviewed production refund path handles supplier failure before completion and rejects already-completed orders. It does not provide an authoritative completed-order or partial-refund record. The existing failed-supplier refund path must remain unchanged.

## 1. Non-negotiable invariants

1. Never edit or delete the original completed order, fulfillment cost snapshot, realized-profit event, or points earning event.
2. Every completed-order refund is represented by a separate immutable refund event with an authoritative payment/refund reference.
3. Supplier-cost recovery is a separate fact from customer refund. Do not assume a supplier refund, credit, or cost recovery until it is confirmed by authoritative supplier evidence and recorded.
4. Every refund and cost-recovery amount is bounded by the corresponding original captured sale amount and original verified supplier cost.
5. The same refund, supplier recovery, reversal, or retry must not be applied twice.
6. Refund accounting, corrected profit event, points correction, account projection, and audit record must commit atomically.
7. Do not change the existing failed-supplier refund RPC or its eligibility rules as part of this design.
8. No customer-facing coupon redemption or reward earning is enabled by this design.

## 2. Required authoritative records

### Completed-order refund event

A refund event must identify:
- immutable refund event UUID and idempotency key;
- order UUID and customer UUID;
- amount actually returned to the customer, in the order's payment currency;
- payment-provider/bank/wallet reference and confirmed settlement state;
- refund timestamp, actor/source, and reason;
- whether it is full or partial, derived from cumulative settled refunds rather than a manually trusted label.

A request, support ticket, or admin intention is not a settled refund. Only a confirmed refund movement can affect realized profit.

### Supplier-cost recovery event

A separate event must identify:
- immutable recovery event UUID and idempotency key;
- order UUID and matching fulfillment/supplier attempt;
- amount actually recovered or irrevocably credited by the supplier;
- currency and conversion evidence if needed;
- supplier reference, confirmation state, timestamp, actor/source.

A supplier promise, open dispute, or pending credit note is not recovered cost. If supplier recovery is zero or unknown, record zero/unknown; never estimate it as a percentage of the customer refund.

### Allocation for multi-quantity orders

For quantity-based orders, each refund must identify the affected order line/quantity and the amount refunded. Supplier recovery must be allocated to the same line/quantity or supported by an explicit supplier credit allocation. If the order has no reliable line-level cost allocation, keep the financial correction pending for review rather than inventing a split.

## 3. Corrected realized-profit calculation

All amounts must be normalized to USD using the immutable exchange-rate snapshot appropriate to the original transaction and the confirmed refund/recovery evidence. Never use today's catalog price or today's FX rate to rewrite a historical order.

Let:
- `S` = original recognized sale revenue after any coupon/discount actually funded by BARAN;
- `C` = original verified supplier cost in USD;
- `R` = cumulative customer refunds actually settled, converted to USD;
- `K` = cumulative supplier cost recovery actually confirmed, converted to USD.

Then:

`corrected_realized_profit = S - R - (C - K) = original_realized_profit - R + K`

Constraints:
- `0 <= R <= original customer-captured amount` (with currency conversion and payment fees handled as separately identified accounting fields, not silently folded into revenue);
- `0 <= K <= C`;
- no refund event may be counted until settlement is confirmed;
- no recovery event may be counted until supplier recovery is confirmed;
- if evidence is missing or allocations do not reconcile, mark the correction pending and do not post a guessed profit adjustment.

Coupon discounts reduce BARAN's recognized sale revenue unless an independently approved third party funds the discount. A coupon is never cash or supplier cost recovery.

## 4. Profit ledger correction

Keep `realized_profit_events` append-only. Add a distinct correction event linked to:
- the original realized-profit event;
- the settled refund event(s);
- the confirmed supplier recovery event(s);
- the resulting corrected cumulative profit;
- the calculation version and evidence references.

The correction must be signed. A refund with no supplier recovery reduces realized profit. A confirmed supplier recovery offsets that reduction. Repeated processing of the same evidence must resolve to the original correction event, not create another one.

For a partial refund, record the incremental correction for that refund event. Later refunds or later supplier recoveries create their own incremental correction events. Do not rewrite an earlier event when a supplier credit arrives later.

The rolling 365-day tier calculation must sum the original signed profit event and all valid linked correction events exactly once. It must not count both the original profit and a replacement full corrected-profit event.

## 5. Points correction

The original earning event stores the immutable policy version, pre-order tier, reward rate, profit basis, and exact fractional points originally awarded.

When a refund changes the order's corrected profit:
1. Recalculate the order's corrected reward entitlement using the **same original policy version and same pre-order tier/rate** that governed the original earning.
2. Calculate the delta between the original earning and the corrected entitlement.
3. Append one signed reward-correction event linked to the original earning and refund evidence.
4. Update the spendable balance/projection atomically, subject to the selected spent-points policy.
5. Never recalculate an old order using today's tier, today's reward rate, or a newly edited policy.

The corrected entitlement is based on the corrected positive realized profit only. It cannot exceed the original earning. If corrected profit is zero or negative, corrected entitlement is zero.

### If the customer already spent some or all of the points

Selected policy for the BARAN CLUB design:
- never force the spendable points balance below zero;
- record the unrecovered portion of the reversal in a separate append-only `points_recovery_due` ledger/projection, with a link to the original earning and refund correction;
- offset future earned points against the due amount first; only the remainder becomes spendable;
- do not block normal store purchases or wallet use because of a points recovery due;
- while a due amount remains, do not allow point redemption from newly earned points until the due is cleared;
- show the customer a clear, itemized explanation in the loyalty history and provide a support-review path for disputed or erroneous refunds;
- do not auto-waive or silently erase a due amount. Any exceptional waiver requires a separately authorized, audited owner/support decision.

Example: if 120 points must be reversed but only 45 remain spendable, reduce spendable points by 45 and record 75 as recovery due. If the customer later earns 30 points, all 30 offset the due, leaving 45 due and zero new spendable points. Once the due reaches zero, subsequent earned points become spendable normally.

This is the selected design policy only. It does not activate debt tracking, redemption restrictions, or any production behavior until a separate implementation and release approval.

## 6. Atomicity, locking, and idempotency

A future server-only transaction should:
1. lock the order row;
2. lock its fulfillment row;
3. lock the loyalty account row;
4. load and validate the immutable original earning/profit event;
5. validate the refund/recovery event identity, evidence, currency, amount bounds, and cumulative allocations;
6. create the refund/recovery ledger event(s) or confirm they already exist;
7. create exactly one profit correction per source event/idempotency key;
8. create exactly one points correction per original earning + source correction;
9. update cached balances/tier/recovery-due projections;
10. write an audit event and commit.

All code paths that touch these records must use one documented lock order. If any validation or write fails, the transaction rolls back completely. External payment and supplier operations must occur outside the database transaction; only their confirmed results are recorded inside it.

Use unique constraints for provider refund reference, supplier recovery reference, source event/idempotency key, and original earning + correction source. A retry must return the already-recorded result. Do not call a payment provider or supplier from a database trigger.

## 7. Coupon interaction

Coupon handling is a separate checkout contract and must not be inferred from refund accounting:
- record the discount and funding source in the immutable order sale snapshot;
- reserve a coupon at checkout, but do not redeem it merely because checkout started;
- redeem it only at the authoritative successful settlement;
- on failed supplier fulfillment, release only through the verified failure + matching refund contract;
- for a completed-order customer refund, coupon restoration/replacement is a separate explicit policy decision;
- never restore both coupon value and points for the same refunded value.

No coupon restoration behavior is specified as active by this proposal.

## 8. Required isolated test matrix

All tests must run only against disposable PostgreSQL fixtures; never use production or the existing Supabase test project's order tables for order writes.

| Scenario | Expected result |
|---|---|
| Full customer refund, no supplier recovery | Corrected profit falls by full settled refund; corrected reward entitlement recalculated |
| Full refund plus confirmed full supplier recovery | Profit reduced by customer refund and increased by confirmed recovered cost |
| Partial refund | Only settled incremental refund is applied |
| Supplier recovery arrives after customer refund | Separate later correction offsets profit once |
| Duplicate payment-provider refund webhook | One refund and one profit/points correction only |
| Duplicate supplier recovery webhook | One recovery correction only |
| Refund request pending/not settled | No profit or points correction |
| Supplier credit note pending | No recovery is counted |
| Refund exceeds captured amount | Rejected and audited |
| Recovery exceeds original supplier cost | Rejected and audited |
| Missing FX or ambiguous line allocation | Pending/rejected; no guessed correction |
| Two concurrent refund retries | One ledger effect; stable final projections |
| Two concurrent refund/recovery events | Serialized, bounded cumulative totals |
| Customer has not spent points | Spendable points corrected by exact delta |
| Customer spent some/all points | No negative spendable balance; unresolved debt policy blocks activation |
| Multiple partial refunds | Incremental events sum exactly; no double counting |
| Existing failed-supplier refund | Existing production contract remains unchanged |
| Coupon-funded order refund | Discount funding and coupon state remain separately auditable |

## 9. Explicit blockers before implementation

The following must be agreed and evidenced before any production migration or RPC:
- authoritative customer refund source and what constitutes final settlement;
- payment fees/chargebacks and their treatment in recognized sale revenue;
- supplier recovery source, credit-note finality, and line-level allocation;
- whether supplier cost recovery is possible after a supplier delivery;
- exact implementation and customer-support controls for the selected points-recovery-due policy, including audited exceptional waivers;
- customer support/dispute workflow and notifications;
- coupon restoration/replacement policy;
- exact lock order and idempotency keys for all payment/supplier webhook paths.

Until these are resolved, completed-order refund/reversal stays design-only. The existing failed-supplier refund flow remains untouched.

## 10. Release boundary

This document is a proposal in the BARAN CLUB draft branch. It does not authorize:
- production schema changes or data writes;
- changes to orders, fulfillment, wallets, prices, supplier adapters, or checkout;
- actual point corrections, coupon redemption, or customer notifications;
- merging PR #775 or enabling BARAN CLUB.

Any future implementation requires a separate reviewed PR, disposable PostgreSQL integration tests, security/RLS checks, concurrency tests, full regression, real mobile browser smoke, and an explicit independent production-release decision.


## 11. Owner-delegated coupon restoration decision — 2026-12-20

For a completed order that used a redeemed CLUB coupon, a replacement coupon is the only permitted coupon-side restoration after a **fully settled full refund**:

1. Require authoritative final refund settlement and prove cumulative refunds equal the original captured net-paid amount in the original payment currency. Do not accept pending/failed events, support requests, balance deltas, or admin-entered amounts.
2. Issue exactly one new coupon event with face value equal to the exact discount actually applied to the refunded order. Never revive or mutate the original redeemed coupon.
3. Do not return the points used to issue the original coupon. Do not issue points or a second coupon for the same discount. The replacement is one-use, non-cash, non-transferable, non-stackable with another CLUB coupon, and valid for 30 calendar days from issuance.
4. Partial refunds do not restore a coupon. If cumulative settled partial refunds eventually equal the full original net-paid amount, issue one replacement at that point only. Missing line allocation or ambiguous settlement keeps restoration pending.
5. Keep the existing failed-supplier refund/release path unchanged; it releases a still-reserved coupon under its own verified failure contract and must not issue this replacement.
6. Supplier recovery remains a separate evidence stream. Issuing a customer coupon replacement neither proves nor implies HomsCard credit or recovered supplier cost.

The replacement must be idempotent by original coupon, order, and final refund-settlement identity, and tested under duplicate/concurrent settlement delivery. This is an isolated policy decision for design/tests only; no refund RPC, coupon replacement, points return, migration, or production activation is authorized.


## 12. Internal refund-settlement evidence ledger contract — 2026-12-20

The isolated SQL draft now models a private append-only `refund_settlement_evidence` ledger. The coupon replacement issuer accepts only the original coupon ID, an internal settlement ID, an idempotency event key, and issue timestamp; it no longer accepts caller-supplied amounts, payment IDs, currency, evidence digests, or `verified/final` booleans.

Before any production implementation, a separately reviewed trusted ingestion path must:
- authenticate the provider event and enforce unique provider key + provider event ID;
- reconcile the refund to the original Payment Intent and original wallet transaction (or independently verified provider capture), including order, user, currency, and original captured net-paid amount;
- accept only a final settled event and independently derive cumulative settled refund from previously accepted events; never trust a caller-supplied cumulative total;
- preserve immutable raw-evidence provenance/digest, verification source, verified timestamp, and settlement timestamp;
- insert evidence into the private ledger under a narrowly scoped server-side database identity; client roles and ordinary service callers must not insert, update, delete, or read the evidence rows;
- keep the ledger append-only and idempotent on provider event identity.

The current CI fixture seeds synthetic rows as the database owner to exercise the consumer function. That is **not** a real provider integration and does not prove that a trusted ingestion path exists. The isolated issuer checks the stored evidence, original coupon/order mapping, final status, same currency, exact arithmetic, and full cumulative refund before creating one replacement. No production source, RPC, migration, or deployment is wired.

