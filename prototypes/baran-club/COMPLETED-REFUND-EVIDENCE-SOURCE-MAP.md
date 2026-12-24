# BARAN CLUB — Completed Refund Evidence Source Map

**Status:** isolated design/evidence review only. No schema, RPC, Edge Function, checkout, supplier, wallet, point, coupon, or production behavior is changed or authorized by this document.

**Scope:** trace the existing repository contracts for (1) the original customer payment, (2) a possible customer refund, and (3) supplier-side cost recovery. This is a source-code and migration review, not proof that every historical production row is complete or that HomsCard offers an undocumented endpoint.

## 1. Customer payment evidence that already exists

### Wallet debit and order-payment transaction

The HomsCard fixed/variable order lifecycle records the customer debit as a `public.wallet_transactions` row with:
- `user_id`
- `order_id`
- positive `amount` and `currency` (USD/SYP)
- `transaction_type='order_payment'`
- transaction UUID and creation timestamp.

The migration `20261112162049_link_wallet_payments_and_gate_supplier_fulfillment.sql` installs an after-insert trigger that creates a private payment intent for each `order_payment` transaction. It records:
- `order_id`
- `provider_key='wallet'`
- `amount=abs(wallet_transactions.amount)`
- `currency`
- `status='paid'`
- deterministic idempotency key `wallet-order:<order_id>`
- `provider_transaction_id=wallet_transactions.id::text`
- `paid_at`
- metadata linking back to the wallet transaction.

The payment foundation migration defines `private.baran_payment_intents` with a unique idempotency key and a partial unique provider-transaction index, and defines `private.baran_payment_events` with unique `(provider_key, provider_event_id)`.

**What this proves:** there is an existing, strongly linked candidate source for the original internal wallet payment, including its amount, currency, order, user (on the wallet transaction), and transaction identity.

**What it does not prove:** that every historical order has a corresponding payment intent, that every payment method follows the same wallet-trigger path, or that a completed-order refund has been settled. A future implementation must reconcile the intent to the actual original wallet transaction and reject missing, mismatched, duplicated, or currency-inconsistent evidence. Do not infer a refund from the payment intent's status alone.

## 2. Existing customer refund evidence is narrower

The existing `baran_refund_failed_supplier_order` path is for confirmed supplier failure. It creates a BARAN wallet refund transaction for the full order amount and updates fulfillment refund state. The authorized wrapper in `supabase/sql/secure_supplier_order_refund.sql` delegates to that legacy routine after checking the admin actor.

This is not a general completed-order refund workflow:
- it is limited to failed supplier fulfillment;
- it is a full refund, not a series of independently settled partial refunds;
- the existing `wallet_transactions_one_order_refund` index permits one `order_refund` row per order;
- the current refund record is not a provider settlement event for a completed fulfilled order;
- the reviewed implementation derives the amount from the order snapshot rather than proving it against the original `order_payment` record first.

**Compatibility rule:** preserve `wallet_transactions_one_order_refund`. Do not weaken or drop it to model partial refunds. A separate append-only refund-event ledger would be required if BARAN later supports multiple partial completed-order refunds.

## 3. Supplier-side evidence currently found

The HomsCard integration contract currently documents:
- `POST /reseller/order.php` to submit an order;
- `/check.php` to reconcile the same persisted supplier UUID after an uncertain response;
- `/profile.php` for account profile/balance reads.

The order gateway treats confirmed supplier rejection as a failed/refunded order through the existing idempotent failure-finalization path. Ambiguous supplier outcomes remain pending and are not blindly resent or automatically refunded.

The local fulfillment record stores supplier identifiers/reference and cost snapshots, including `supplier_total_cost`, `supplier_cost_currency`, and related exchange-rate information. These are cost evidence at order time, not evidence that HomsCard later credited BARAN.

The repository review did not identify a documented HomsCard credit-note, supplier refund, cancellation-credit, or order-linked supplier-recovery endpoint/ledger. Aggregate profile balance snapshots are not attributable to a particular order. A generic `baran_supplier_events.event_type='refund'` event in the existing failure path records the BARAN customer-wallet refund; it does not prove a supplier-side credit.

**Supplier recovery conclusion:** currently unknown/unproven. Do not infer it from the customer's refund amount, a supplier order status, a profile balance change, a support message, or the BARAN refund event.

## 4. Evidence contract required before a completed-order correction can be implemented

### Customer refund event

A future immutable event must be traceable to:
- order ID and customer ID;
- original payment-intent ID and original wallet transaction ID (or a separately verified payment provider settlement);
- unique refund settlement/provider event reference;
- actual refunded amount and currency;
- final settled status and settlement timestamp;
- resulting BARAN refund transaction ID, where the refund is an internal wallet credit;
- immutable source payload digest or equivalent audit evidence;
- deterministic idempotency key unique per refund event.

For partial refunds, cumulative settled refund amount must be bounded by the original captured amount in the original currency. A pending, failed, cancelled, or review-required payment/refund event is not a completed refund.

### Supplier recovery event

If a supplier cost credit is claimed, it must independently identify:
- supplier ID and provider-side credit/refund transaction or credit-note reference;
- original supplier order UUID/reference and BARAN order ID mapping;
- final settled credit amount and currency;
- finality/status and timestamp;
- immutable evidence digest and verification provenance;
- unique provider event key for replay protection.

If HomsCard cannot provide a verifiable order-linked credit record, supplier recovery remains unknown; do not fabricate a zero-loss or recovered-cost entry.

## 5. Calculation and accounting boundaries

- Never use the customer refund amount as a proxy for supplier recovery.
- Never subtract the full original supplier cost merely because a customer refund occurred; use an actual supplier credit only when evidenced.
- Recompute the affected order's realized profit from the original immutable sale/payment and cost snapshots plus independently settled refund/credit events, using the policy version that governed the original earning.
- Do not use current catalog price, current FX, current supplier balance, or current markup to rewrite a historical order.
- Any point reversal must reference the original earning event, be append-only and idempotent, and never exceed the original earned points after prior reversals.
- Point reversal and recovery-due creation must be atomic. Spendable points must never become negative.
- Coupon restoration and point restoration must be mutually exclusive for the same economic value.

The exact refund-to-profit and refund-to-points calculation remains blocked until the business defines the completed-order refund model and the authoritative evidence sources are available.

## 6. Required isolated test cases before implementation approval

1. Original wallet payment intent exactly matches order, user, wallet transaction, amount, and currency.
2. Missing payment intent, wrong user/order, wrong currency, amount mismatch, or duplicate source transaction is rejected.
3. Full settled refund is accepted once; replay of the same provider event is a no-op.
4. Pending/failed/cancelled/review-required refund cannot create a profit correction or point reversal.
5. Multiple partial refunds are accepted only in a dedicated event ledger; cumulative amount cannot exceed original captured amount.
6. Concurrent distinct partial refunds serialize and cannot exceed the captured amount.
7. Customer refund with no supplier credit preserves supplier recovery as unknown; no guessed credit is created.
8. Supplier credit with missing/ambiguous order mapping is quarantined and cannot alter realized profit.
9. Duplicate supplier credit event is idempotent; cumulative supplier recovery cannot exceed the attributable cost without explicit exception evidence.
10. Currency mismatch and missing FX snapshot fail closed; no current FX rate is substituted.
11. Point reversal is bounded by the original earning and is atomic with any recovery-due event.
12. Coupon and points cannot both be restored for the same value.
13. Existing failed-supplier full-refund path and its one-refund-per-order index remain unchanged.
14. No client role can submit or mutate refund evidence, supplier credit evidence, profit corrections, or point reversals.

## 7. Decision and stop conditions

The existing wallet payment intent is a useful original-payment link for wallet-paid orders. The existing failure refund is a narrow customer-wallet compensation path. Neither creates a general completed-order refund settlement ledger. HomsCard order submission/status lookup and aggregate balance snapshots do not establish supplier credit recovery.

Therefore:
- do not implement a completed-order refund RPC yet;
- do not create points recovery due from an admin-entered amount;
- do not reuse supplier `refund` events as supplier credits;
- do not change the existing failed-supplier refund routine or unique index;
- do not add production migrations, RPCs, cron jobs, or supplier API calls as part of this design review.

**Release boundary:** BARAN CLUB remains a draft prototype. This source map changes documentation on the isolated PR branch only. Production database, customer records, purchases, supplier execution, prices, wallet balances, points, and coupons remain untouched.
