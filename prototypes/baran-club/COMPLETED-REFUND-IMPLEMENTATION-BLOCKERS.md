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

## Required safe sequence

1. Identify and document the authoritative customer refund settlement source for completed orders.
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
