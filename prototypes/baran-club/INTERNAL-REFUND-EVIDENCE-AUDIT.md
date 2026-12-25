# BARAN CLUB — internal refund evidence audit (store-only path)

**Status:** read-only source audit and production aggregate only. No production writes or changes to wallet/refund behavior.

## What BARAN already records

The original customer wallet payment is represented by `wallet_transactions.transaction_type='order_payment'`, linked by `order_id`, with customer, amount, currency, transaction ID and timestamp. The store-only qualification preview requires exactly one such row and checks its customer, currency and amount against the order snapshot.

The existing customer refund implementation is narrower:
- `baran_refund_failed_supplier_order_authorized` verifies the admin actor and delegates to the existing failed-supplier refund routine.
- The underlying routine is for a confirmed failed supplier fulfillment; it rejects orders already marked completed.
- It credits the customer's BARAN wallet for the full order amount, inserts one `order_refund` transaction linked to the order, and records the refund transaction ID on fulfillment.
- The existing unique index `wallet_transactions_one_order_refund` allows only one `order_refund` row per order. Preserve it.
- This is not a completed-order or partial-refund workflow. Do not treat it as one.

## Production read-only snapshot (2026-12-24)

An aggregate-only SELECT over production `orders` left-joined to `order_fulfillment` returned:
- Completed orders: 13
- Refund state `not_required`: 13
- Refund state `pending`, `completed`, or `blocked`: 0
- Null refund state: 0
- Non-null fulfillment refund transaction ID: 0
- Dispatch state `refunded`: 0

No customer identifiers, order IDs, or wallet balances were selected in this aggregate. This is a snapshot, not proof that future refund cases cannot occur.

## Safe internal policy

1. For completed, successfully fulfilled orders, use the immutable per-order supplier cost and FX snapshots already recorded by BARAN. No HomsCard credit-note lookup is required to validate that original cost snapshot.
2. Require the exact linked customer payment evidence and explicit local no-refund state before a candidate can proceed.
3. Any order with `order_refund`, a fulfillment refund transaction ID, refund state other than `not_required`, dispatch state other than `succeeded`, missing evidence, or mismatched payment is excluded for reconciliation.
4. The current failed-supplier full-refund path remains excluded from completed-order qualification; it must not be used to infer supplier recovery.
5. BARAN currently has no general completed-order or partial-refund event flow in the reviewed implementation. If such a feature is introduced later, it needs its own append-only, idempotent refund-event ledger tied to the original payment. Do not invent a refund event or loosen the existing unique index.
6. Supplier recovery remains separate and unknown for failed/cancelled orders or later cost corrections. Never infer it from customer refund amount or aggregate supplier balance.

## What this audit does not authorize

No profit posting, points, tier qualification, refund feature, schema migration, RPC, Edge Function, trigger, supplier API call, wallet movement, or production activation. The SQL preview remains SELECT-only and candidate classification only. BARAN CLUB and points remain disabled.
