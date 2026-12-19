# BARAN CLUB — completed refund implementation blockers

Status: isolated engineering finding only. No production migration, RPC, wallet movement, supplier action, points correction, or customer-facing behavior is implemented or authorized here.

## Confirmed compatibility blocker: one refund row per order

The production-shaped settlement contract creates the existing partial unique index:

`wallet_transactions_one_order_refund` on `public.wallet_transactions(order_id)` where `transaction_type='order_refund'`.

This means the current wallet transaction representation permits at most one `order_refund` row for an order. It is compatible with the reviewed failed-supplier path, which refunds the whole captured order amount, but it cannot represent multiple independent partial refunds for one completed order.

Do not drop or weaken this index as a shortcut. It protects the existing failed-supplier refund contract and duplicate-refund safety.

Before supporting partial completed-order refunds, the design needs a separate append-only refund-event ledger with:
- one immutable event per settled provider refund reference;
- an idempotency key unique per provider event, not merely per order;
- cumulative refund bounds against the original captured amount and currency;
- exact linkage to the order, user, original payment, refund transaction, and settlement evidence;
- deterministic handling of duplicate webhooks and concurrent partial refunds.

Any later production migration must reconcile the exact applied migration history and preserve the existing failed-supplier path.

## Supplier recovery is a separate missing evidence source

The reviewed production-shaped contract and current supplier dispatch/refund path prove customer wallet refunds for failed supplier fulfillment. They do not establish an authoritative post-completion supplier credit/recovery event or a line-level allocation of such a credit to a completed order.

A supplier promise, support conversation, balance estimate, or unconfirmed credit note must not be counted as recovered supplier cost. Until a verifiable supplier-side receipt/credit source and its immutable reference are identified, supplier recovery remains zero/unknown for the profit correction.

Do not create a callable correction function that accepts arbitrary `customer_refund_usd` or `supplier_recovery_usd` values from an admin/client and treats them as proof.

## Repository evidence review: what the existing supplier `refund` event means

The historical supplier failure-refund implementation was inspected. Its `private.baran_supplier_events.event_type='refund'` event is written after the BARAN wallet refund transaction is created. Its `details` contain the BARAN wallet `transaction_id`, currency, and amount. The event message explicitly describes returning the customer's order amount after confirmed supplier failure.

That event is therefore evidence of a **customer wallet refund**, not evidence that HomsCard credited BARAN or returned supplier cost. Reusing this event as supplier recovery would double-count an unproven amount.

The repository search also found no supplier-credit/credit-note ledger, no order-linked supplier recovery reference, and no documented HomsCard supplier-refund endpoint. Supplier balance snapshots are aggregate account balances, not order-level recovery evidence. Keep supplier recovery unknown/zero until an authoritative provider-side transaction/credit record and unique reference are available.

## Production read-only trace: customer refund source and its limits

The live `public.baran_refund_failed_supplier_order(uuid,text)` function was inspected through a read-only database definition query.

What it does in the existing failed-supplier path:
- locks the order and its `order_fulfillment` row;
- requires the fulfillment status to be `failed` and rejects an order already marked `completed`;
- calculates a full refund from `orders.total_price_usd` or `orders.total_price_syp`, selected by `orders.payment_currency`;
- credits the corresponding customer wallet currency;
- inserts one `wallet_transactions` row with `transaction_type='order_refund'` and the same `order_id`;
- records `order_fulfillment.refund_transaction_id` and a supplier event whose details reference that BARAN wallet transaction.

This establishes an internal BARAN wallet-credit record for the existing failed-supplier refund flow. It is not a provider-side cash settlement record and it does not prove supplier recovery.

Important limitations before reusing this as a general customer-refund evidence contract:
1. The function derives the refund amount from the order snapshot; it does not first load and verify the original `order_payment` wallet transaction, its amount, currency, and user as the source-of-funds record.
2. It supports a full failed-supplier refund only; it rejects completed orders and has no partial-refund event identity.
3. The current unique index permits only one `order_refund` row per order.
4. The supplier event written by this function references the customer wallet refund transaction only; it contains no supplier credit receipt or supplier-side settlement reference.

Therefore, the current `order_refund` row can be used as evidence that BARAN credited the customer's internal wallet in this narrow existing path, but it must not be promoted into a generic completed-order refund API without stronger linkage to the original payment and a separate append-only event model. Do not modify this existing function or its caller as part of this design-only work.

## Required safe sequence

1. Identify and document the authoritative customer refund settlement source for completed orders, starting with exact linkage to the original `order_payment` row and the actual wallet credit/debit currency.
2. Identify an authoritative supplier credit/recovery source, including currency, finality, reference uniqueness, and order/line allocation.
3. Add a dedicated append-only refund-event ledger; do not overload the current one-refund-per-order wallet row.
4. Define currency conversion from immutable original transaction snapshots and verify partial refund totals never exceed captured sale.
5. Define supplier recovery separately; never infer it from customer refund amount.
6. Only then add a single atomic, idempotent correction operation that appends profit correction, reward reversal, and any points-recovery-due event under a stable lock order.
7. Test duplicates, concurrent partial refunds, late supplier credits, over-refunds, currency mismatch, missing evidence, rollback, and unchanged failed-supplier refund behavior in disposable PostgreSQL.

## Disposable PostgreSQL evidence

`tests/baran-club/sql/completed-refund-compatibility.integration.sql` asserts that the existing production-shaped one-refund-per-order index rejects a second refund row for the same order. This test documents the current limit; it does not change or relax the index and does not implement partial refunds.

## Release boundary

- No completed/partial-refund correction RPC exists in the isolated BARAN CLUB draft.
- No production refund behavior or old failed-supplier refund behavior was changed.
- No production schema, data, wallet, supplier, points, coupon, or order state was modified.
- BARAN CLUB remains an unmerged Draft prototype.
