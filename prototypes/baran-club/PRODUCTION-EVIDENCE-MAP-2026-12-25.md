# BARAN CLUB — production evidence map (read-only, 2026-12-25)

**Scope:** read-only inspection of the live BARAN database schema and aggregate evidence, plus repository implementation review. This document does not authorize or implement any production change.

## 1. Original customer payment — evidence exists and reconciles

Live schema confirms:
- `public.wallet_transactions`: transaction ID, user ID, order ID, amount, currency, type, timestamp.
- `private.baran_payment_intents`: order ID, provider key, amount, currency, status, idempotency key, provider transaction ID/reference, paid timestamp, metadata.
- `private.baran_payment_events`: provider event identity, event type, intent link, processing status, payload digest, timestamps and safe details.

Read-only aggregate result:
- Orders: 13.
- Successfully completed supplier fulfillments: 13.
- `order_payment` wallet transactions: 13.
- Matching wallet payment intents: 13.
- Exact matching paid wallet intents (same order, transaction ID, amount, currency, provider key and paid status): 13.
- Missing matching wallet payment intents: 0.

**Boundary:** this is a current aggregate over the existing 13 orders, not a guarantee about future payment methods. A future candidate must continue to verify the exact original payment row and intent, not just an order status.

## 2. Customer refund — no completed-order refund evidence currently present

Live aggregate result:
- `order_refund` wallet transactions: 0.
- Fulfillment refund transaction links: 0.
- Fulfillment refund states other than `not_required`: 0.

The existing code path remains limited to full refunds for confirmed failed supplier orders. It rejects completed orders and is protected by the existing one-refund-per-order unique index. It does not implement partial refunds for completed orders.

**Decision:** do not broaden or weaken the existing refund path/index. Any future completed-order or partial refund feature needs a separate append-only, idempotent refund-event ledger tied to the exact original payment and settled refund evidence.

## 3. Supplier-side recovery — no authoritative credit source found

Live schema confirms `private.baran_supplier_events` contains supplier/order-linked event records. Its current event-type aggregate contains:
- `balance_check`: 2,347
- `configuration`: 2
- `health_check`: 31
- `order_submit`: 13
- `supplier_topup_evidence`: 3

No supplier-credit, credit-note, supplier-refund, or recovery event type appeared in this live aggregate. The top-up evidence events document funds added to the supplier account; they are not credits returned by the supplier for a specific order.

The repository supplier integration documents order submission, order-status reconciliation and profile/balance reads. No documented HomsCard order-linked credit-note or supplier-recovery endpoint was identified in the reviewed integration contract.

**Decision:** supplier recovery is not evidenced. Do not infer it from a customer refund, a supplier order status, a balance check, an aggregate balance movement, or a supplier top-up record. Any future recovery must have a provider-side unique reference, supplier/order mapping, final settled amount/currency, timestamp and immutable evidence.

## 4. Direct costs and immutable FX — critical legacy gap found

The live `public.order_fulfillment` table stores supplier cost amount/currency and a legacy fulfillment-level exchange-rate field. The live `public.orders` table also has the newer immutable supplier-cost FX snapshot fields and source snapshot references.

Read-only aggregate result for the 13 successfully completed orders:
- Supplier cost amount and currency present: 13/13.
- Supplier cost currency: USD for all 13.
- Legacy `order_fulfillment.supplier_cost_exchange_rate` field present: 13/13.
- Complete newer order-level FX evidence (snapshot rate + both source IDs + captured timestamp): 0/13.
- All 13 orders were created between 2026-12-01 01:17 UTC and 2026-12-24 13:56 UTC, before the new order-level FX snapshot migration dated 2026-12-24 22:15 UTC.

**Important:** the legacy fulfillment-level rate is not a substitute for the newer immutable order-time FX evidence. These 13 historical orders are legacy for supplier-cost FX qualification. Do not backfill them using today's rate, a current supplier balance, or an assumed historical rate. Keep them out of the membership profit ledger unless a separately approved, independently verifiable historical source is found and a formal reconciliation policy is approved.

Current owner-confirmed accounting policy (2026-12-25): there are no additional direct order costs on the automatic order path beyond the supplier cost already captured. General overhead remains general and is not allocated to orders.

For orders created after the new snapshot gate, require the order-level snapshot, both source references and capture timestamp, and validate their time/source consistency. If a new order-linked direct cost is introduced later, require its own verified evidence and order reference before it can affect realized profit.

## 5. Membership-ledger candidate rule

The 13 current orders have exact original wallet-payment evidence and successful supplier completion, with no refund markers. However, **none of the 13 has the newer immutable order-level supplier-cost FX snapshot**. Therefore, the current dataset does not provide complete evidence for membership-profit posting under the approved FX policy.

Before any future production posting, the implementation must still apply the already-approved policy:
- club activation timestamp bounds the qualification window;
- only successful, fully reconciled orders qualify;
- exactly one matching original wallet payment is required;
- supplier cost and the newer immutable order-level FX snapshot must be valid;
- any refund, ambiguous status, mismatch, missing evidence or later correction quarantines/reconciles the order;
- legacy orders without the required snapshot are not retroactively assigned a rate;
- general overhead is not allocated;
- phase one is tiers only, with no points, rewards, coupons or redemption.

## 6. Explicit non-actions

This audit performed SELECT-only database inspection and repository reads. It did not:
- insert/update/delete production data;
- create a production schema object, migration, trigger or RPC;
- call HomsCard or initiate any supplier order/top-up/refund;
- change customer wallets, finance entries, prices, orders or fulfillment;
- enable BARAN CLUB or points.

**Release boundary:** BARAN CLUB remains disabled. This map is evidence documentation only, not a launch approval.
