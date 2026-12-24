# BARAN CLUB — store-only evidence alternative

**Status:** design/test-only, SELECT-only preview. No production migration, RPC, ledger, award engine, points calculation, or supplier interaction is authorized or implemented by this document.

## Decision

BARAN can classify a completed order for *local evidence review* without requiring a separate HomsCard credit-note record, provided the order was successfully fulfilled and BARAN's own records are internally consistent.

The rationale is narrow: supplier recovery evidence concerns a supplier-side credit or cost reversal. A successfully fulfilled completed order is not a failed/cancelled supplier order, so a supplier credit is not a prerequisite for its original cost snapshot. This does not claim that supplier recovery never matters; it remains a separate unresolved path for failed/cancelled orders and any later cost correction.

## Local evidence required

For a store-only candidate, BARAN must have:

1. Immutable club activation timestamp, with order created at or after activation. No backfill.
2. Completed BARAN order and a matched automatic-store product, regardless of category or supplier.
3. Exactly one linked `order_payment` wallet transaction, matching customer, currency, and exact order amount.
4. Matching fulfillment row with terminal `dispatch_state = 'succeeded'`.
5. Fulfillment refund state explicitly `not_required`, no fulfillment refund transaction ID, and no linked BARAN `order_refund` transaction.
6. Positive supplier cost snapshot and one reconciled SYP finance-ledger snapshot. SYP is the canonical BARAN CLUB accounting currency: use the persisted SYP sale and SYP supplier-cost amounts in `admin_finance_entries`. For USD supplier costs, retain the original USD fulfillment cost and order-time FX rate as audit evidence and require the SYP cost snapshot to reconcile to them. For SYP supplier costs, reconcile the SYP finance cost directly to the fulfillment SYP amount. Never recalculate historical orders using today's FX rate.
7. No null, duplicate, mismatch, unsupported currency, or ambiguous state. Any uncertainty fails closed.

## What this solves — and what it does not

- Removes the unnecessary supplier-credit dependency from the original-cost qualification of a successfully delivered completed order.\n- Product eligibility is universal across automatic-store categories and suppliers; category labels never exclude otherwise valid orders.
- Keeps all supplier costs based on the immutable per-order cost snapshot stored by BARAN; never uses current catalog price or current supplier balance as a substitute.
- Does not infer any supplier refund from an aggregate balance.
- Does not handle a completed-order customer refund if BARAN has no authoritative local refund event path. Such an order must remain excluded until the store's refund/reversal evidence is made complete.
- SYP is the only currency used for BARAN CLUB profit qualification and tier progress. The persisted SYP sale and SYP cost snapshots are the accounting inputs.
- USD supplier amounts are retained only to audit/reconcile the original supplier price and the order-time conversion. A historical SYP cost snapshot must match the original USD cost × its stored order-time rate; no current or nearby FX rate is substituted.\n- Does not calculate realized net profit, points, tier qualification, or reward liability. Those require the separately approved accounting policy, rounding rules, append-only ledgers, and correction/reversal tests.
- Does not touch catalog, pricing, checkout, wallet, fulfillment, supplier integration, or production controls.

## Current production sample

The previously verified 13 completed orders all predate the immutable club activation timestamp, which is currently null. Therefore they remain permanently excluded by the no-backfill launch rule. The alternative does not change that result.

## Release boundary

This query is a read-only candidate preview. Before any production qualification ledger is built, independently verify that every customer refund/reversal path is recorded against the original BARAN order and cannot bypass the evidence gate. Keep club and points disabled until a separately reviewed implementation is approved.


## Finance-ledger reconciliation (read-only)
- The 13 completed orders each have exactly one USD and one SYP finance sale entry.
- All 13 SYP sale and supplier-cost values reconcile exactly with the corresponding order and fulfillment snapshots; the paired USD entries also reconcile as source/audit evidence.
- The finance ledger has zero order-linked expense rows; one USD expense is unlinked. This does not prove there were no direct costs. Net-profit qualification stays blocked until direct-cost completeness is governed or costs are allocated with evidence.
- SYP is the canonical accounting currency. The SYP sale and cost snapshots are already present and reconcile for the 13 reviewed orders; USD is retained as supplier-source/audit evidence, not the qualification currency.


## Supplier submission estimate is not the final cost
A read-only cross-check found one `order_submit` event for each of the 13 reviewed completed orders. Its `details.estimated_cost` differs from the final `order_fulfillment.supplier_total_cost` for all 13; currencies match. The submit estimate is therefore not a valid substitute for the final supplier-cost snapshot and is not an extra expense. The qualification preview uses the final fulfillment cost only. The sample contains 12 game orders and 1 telecom order, all currently in `homscard_fixed`; it cannot establish a universal no-additional-cost rule for future product types or suppliers.


## Owner decision: SYP accounting
- BARAN CLUB's profit and tier qualification are denominated in Syrian pounds, consistent with customer product pricing and the margin included in the product sale price.
- Order margin starts from the immutable SYP sale snapshot less the immutable SYP supplier-cost snapshot. Separately verified order-linked direct costs are deducted only under the approved completeness policy.
- Points, if later separately approved, are based only on positive verified SYP net profit, never order amount or purchase frequency.
