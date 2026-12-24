# BARAN CLUB — realized-profit and points correction contract

Status: isolated design contract only. This file does not implement a production refund flow, enable awards, or change checkout, wallet, finance, or HomsCard behavior.

## 1. Governing rule

BARAN CLUB earns from verified realized order profit, not supplier cash-payment timing. A later customer refund, chargeback, or authoritative correction to the order's sale/cost economics may require a separate CLUB correction. An unpaid supplier payable is never a correction event.

For each order, use signed realized economics:

`corrected_profit = (verified_net_sale - verified_customer_refunds) - (verified_supplier_cost - verified_supplier_credits)`

All terms must first be normalized using the immutable order/fulfillment currency and FX snapshots. Never infer a supplier credit from a balance change or from the fact that a customer was refunded.

## 2. Evidence gate

A correction can be processed only from an authoritative, server-verified terminal event:
- customer refund/chargeback: exact payment/refund transaction identity, amount, currency, order ID, terminal status, and provider idempotency/event key;
- supplier cost correction/credit: exact supplier account, supplier order reference, credit-note/adjustment identity, amount, currency, and verified allocation to this order;
- internal correction: authorized, audited reason and evidence reference; never a client-supplied boolean or arbitrary amount.

Pending, ambiguous, duplicate-with-different-payload, or conflicting evidence must fail closed. Keep original order, fulfillment, realized-profit, and ledger rows immutable.

## 3. Correction calculation and point cap

- Preserve the original realized-profit event and original earning ledger row.
- Append one uniquely keyed correction event linked to the original order and evidence event; retries with the same key and payload return the original result, while the same key with a different payload is rejected.
- Recompute corrected signed profit from verified cumulative sale refunds and supplier credits/cost corrections. Do not treat the cash payment status of HomsCard as evidence.
- If corrected profit is lower, calculate the corrected points entitlement using the original earning's policy version and its snapshotted pre-order tier/reward rate. Do not use today's policy or today's tier to rewrite a historic award.
- Total points reversed against an earning may never exceed that earning's original points. Multiple partial corrections serialize on the original earning row and share this cap.
- If corrected profit remains positive, preserve only the points supported by the corrected profit. If corrected profit is zero or negative, the eligible points for that order become zero.
- If corrected profit increases due to a verified supplier credit, record the profit adjustment for tier history. Do not automatically mint extra points in this correction path; any additional earning must be an explicitly designed, idempotent award event and must not violate the one-award-per-order rule.

## 4. Points already spent

Never make `available_points` negative and never debit the customer's wallet to recover CLUB points.

Apply a correction in this order, atomically:
1. Reverse the affected points that are still available.
2. If the remaining points have already been spent, append a recovery-due event for the exact shortfall and increase the account's recovery-due projection.
3. Future earned points first settle recovery due before becoming spendable, using the existing recovery-due mechanism.
4. Block new coupon redemption while recovery due remains, as the existing draft already specifies.

Do not create both a reversal and a recovery-due amount for the same points. A replay must not reverse or create debt twice.

## 5. Rolling 365-day tier recalculation

- Tier qualification uses the signed append-only realized-profit history within the rolling 365-day window.
- A correction must append its signed profit delta and refresh the member's rolling profit and tier snapshot in the same transaction as the correction and points adjustment.
- If the corrected total falls below a threshold, the displayed tier is recalculated downward. Do not preserve an earned tier merely because it was reached earlier.
- The tier change affects subsequent orders; it does not retroactively recalculate unrelated historical awards.
- Preserve the original event timestamps; use the correction event timestamp for the correction delta so the audit trail remains chronological.

## 6. Required safety tests before implementation

Use disposable PostgreSQL only. No live purchase, wallet movement, production migration, or supplier call.

1. Full customer refund with supplier cost retained: corrected profit reflects the retained cost; points entitlement is corrected to zero or the remaining positive amount as appropriate.
2. Full customer refund plus verified supplier credit: corrected profit reflects both independently evidenced amounts.
3. Partial refund without supplier credit: corrected profit and points are reduced only by the verified refund amount.
4. Partial supplier credit without customer refund: corrected profit increases, but correction does not silently mint points.
5. Duplicate provider event with identical payload: one correction only.
6. Reused event key with changed amount/order/currency: reject with no writes.
7. Refund pending or failed: no correction.
8. Supplier credit not allocated to this exact order: no correction.
9. Two partial corrections racing: serialized, total reversal never exceeds original earning.
10. Customer has enough available points: reverse only the exact affected available amount.
11. Customer already spent some/all affected points: create recovery due only for the shortfall; available points never go negative.
12. Retry after correction: no second ledger reversal, profit event, recovery-due event, or tier recalculation delta.
13. Correction crossing Silver threshold in either direction: rolling 365-day tier is recalculated correctly.
14. Failure injected between every ledger/account/profit/tier write: transaction rolls back completely.
15. Confirm supplier cash settlement pending/paid status has no effect on any award or correction calculation.

## 7. Current implementation boundary

A disposable contract-model test has now been added at `tests/baran-club/sql/realized-profit-correction.contract.integration.sql`, with a separate two-session concurrency fixture at `tests/baran-club/sql/realized-profit-correction-concurrency.fixture.sql` and runner `tests/baran-club/sql/concurrent-realized-profit-correction.sh`. These exercise arithmetic, replay protection, recovery-due bounds, tier movement, atomic rollback, and serialized partial corrections in synthetic tables only. Passing these model tests does not establish that production evidence is available or that a production correction RPC exists.

The current isolated draft has append-only ledger shapes for reversals and recovery due, but:
- `validate_ledger_insert()` bounds a points reversal against an earning and serializes on the original earning row;
- `validate_realized_profit_event()` currently rejects reversal/adjustment profit events pending a separately approved evidence workflow;
- no complete authoritative completed-order refund/chargeback evidence-to-CLUB correction RPC is implemented;
- the existing wallet refund compatibility shape permits only one refund row per order, so multiple partial refunds need a separate append-only evidence/event model and must not be forced through the existing one-refund-per-order wallet row;
- no production award/correction function or schema is enabled.

Therefore this contract is a design/test boundary. Do not enable points, add production tables/functions/triggers, or change existing refund, wallet, checkout, finance, or HomsCard flows until the evidence source, atomic correction function, concurrency tests, and independent review are complete.
