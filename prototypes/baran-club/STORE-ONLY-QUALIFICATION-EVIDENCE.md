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
6. Positive supplier cost snapshot and currency. USD sale and USD supplier cost use their persisted USD amounts directly, without conversion. SYP supplier costs require the exact immutable FX snapshot ID, source, rate, and capture timestamp; the current fulfillment row does not store that source link, so SYP-cost orders remain excluded.
7. No null, duplicate, mismatch, unsupported currency, or ambiguous state. Any uncertainty fails closed.

## What this solves — and what it does not

- Removes the unnecessary supplier-credit dependency from the original-cost qualification of a successfully delivered completed order.\n- Product eligibility is universal across automatic-store categories and suppliers; category labels never exclude otherwise valid orders.
- Keeps all supplier costs based on the immutable per-order cost snapshot stored by BARAN; never uses current catalog price or current supplier balance as a substitute.
- Does not infer any supplier refund from an aggregate balance.
- Does not handle a completed-order customer refund if BARAN has no authoritative local refund event path. Such an order must remain excluded until the store's refund/reversal evidence is made complete.
- For USD supplier costs, the sale USD amount and supplier USD cost are already stored per order, so no FX conversion is performed. The order also retains its sale exchange-rate snapshot for audit.
- SYP supplier-cost orders remain quarantined as `missing_immutable_cost_fx_provenance` until the exact source FX snapshot is linked. No nearby or current rate is substituted.\n- Does not calculate realized net profit, points, tier qualification, or reward liability. Those require the separately approved accounting policy, rounding/currency decisions, append-only ledgers, and correction/reversal tests.
- Does not touch catalog, pricing, checkout, wallet, fulfillment, supplier integration, or production controls.

## Current production sample

The previously verified 13 completed orders all predate the immutable club activation timestamp, which is currently null. Therefore they remain permanently excluded by the no-backfill launch rule. The alternative does not change that result.

## Release boundary

This query is a read-only candidate preview. Before any production qualification ledger is built, independently verify that every customer refund/reversal path is recorded against the original BARAN order and cannot bypass the evidence gate. Keep club and points disabled until a separately reviewed implementation is approved.


## Finance-ledger reconciliation (read-only)
- The 13 completed orders each have exactly one USD and one SYP finance sale entry.
- All 13 USD/SYP sale and supplier-cost values reconcile exactly with the corresponding order and fulfillment snapshots.
- The finance ledger has zero order-linked expense rows; one USD expense is unlinked. This does not prove there were no direct costs. Net-profit qualification stays blocked until direct-cost completeness is governed or costs are allocated with evidence.
- SYP supplier-cost orders still need exact source-FX provenance. USD supplier costs can be compared using the stored USD snapshots directly.


## Supplier submission estimate is not the final cost
A read-only cross-check found one `order_submit` event for each of the 13 reviewed completed orders. Its `details.estimated_cost` differs from the final `order_fulfillment.supplier_total_cost` for all 13; currencies match. The submit estimate is therefore not a valid substitute for the final supplier-cost snapshot and is not an extra expense. The qualification preview uses the final fulfillment cost only. The sample contains 12 game orders and 1 telecom order, all currently in `homscard_fixed`; it cannot establish a universal no-additional-cost rule for future product types or suppliers.
