# BARAN CLUB — coupon lifecycle design draft

Status: isolated design proposal only. No schema has been installed and no customer coupon has been issued. Monetary values, point conversion, expiry duration, eligible products and discount caps remain policy decisions.

## 1. Why CLUB coupons must be separate

Production currently has `public.store_coupons` and `public.coupon_redemptions` for general store promotions. The redemption table is linked by FK to `store_coupons` and records coupon/user/order/discount/currency/time; it has no reservation, expiry, cancellation, or settlement lifecycle. Do not attach BARAN CLUB coupon instances to this general promotion system or its existing redemption table.

BARAN CLUB needs a customer-owned coupon instance and an append-only event history. It must not expose internal coupon ownership or allow the browser to mutate coupon state.

## 2. Suggested coupon instance model

A dedicated private table can hold the current projection:

- `id`, `user_id`, unique public-safe coupon code/hash;
- `points_spent` and `policy_version` used when issued;
- `face_value_usd` (or another explicitly approved currency model);
- `status`: `available`, `reserved`, `redeemed`, `cancelled`, `expired`;
- `created_at`, `expires_at`;
- nullable `reserved_order_id`, `reservation_expires_at`;
- nullable `redeemed_order_id`, `redeemed_at`;
- timestamps and reason codes for state changes.

Keep an append-only `coupon_events` ledger for issued, reserved, reservation_released, redeemed, cancelled, expired, and recovery events. Enforce unique idempotency keys and prevent updates/deletes to the event ledger. The instance row is a projection; the event ledger is the audit source.

Do not store raw bearer secrets in logs. Coupon codes should be high entropy, shown only to the owner, and stored as a secure hash if code-based redemption is needed.

## 3. State machine

- `available -> reserved`: checkout temporarily claims the coupon for one order.
- `reserved -> available`: checkout expires or is cancelled before settlement; release is idempotent.
- `reserved -> redeemed`: only after the authoritative order/payment settlement event says the coupon discount was actually applied.
- `available -> expired`: expiry worker marks it unusable; expired coupons cannot be reserved.
- `available/reserved -> cancelled`: authorized cancellation with an audited reason; a reserved coupon must first be detached from the order safely.
- `redeemed -> recovery`: not a direct state flip. Requires a verified refund event and the separately approved refund-recovery policy. This is currently blocked because production has no verified completed-order refund record.

Never mark a coupon redeemed merely because checkout started or an order row was created.

## 4. Atomic checkout and settlement rules

1. Lock the order and coupon instance in a documented, consistent lock order.
2. Verify owner, status, expiry, product eligibility, order state, and that the coupon is not already attached to another live order.
3. Recalculate discount and post-discount economics on the server from authoritative order/product/cost data. Reject if discount exceeds the approved cap or makes verified expected gross profit non-positive.
4. Reserve the coupon with a deterministic event key and short reservation expiry in the same transaction as the checkout association.
5. On authoritative settlement, lock again and transition reserved -> redeemed exactly once; record the actual applied discount, currency, and exchange-rate snapshot.
6. If settlement fails or times out, release reservation only after verifying no payment/settlement succeeded.
7. Replays return the original result. Concurrent checkout attempts must never reserve the same coupon twice.

Do not assume the current order creation flow has a final settlement event suitable for step 5; inspect and identify it before implementing the RPC.

## 5. Point redemption / issuance transaction

When a customer exchanges points for a coupon:

- lock the customer account;
- validate available points and the active policy version;
- debit points and create the coupon instance plus `issued` event atomically;
- use a unique request idempotency key;
- return the coupon only after the transaction commits.

Issuance consumes points once. A reservation does not debit points again. A coupon cancellation/recovery must follow an explicit approved rule; never automatically return points and reactivate the same coupon simultaneously.

## 6. Refund and coupon recovery

A refunded order that used a redeemed CLUB coupon must have exactly one economic recovery outcome:
- restore the coupon value as a replacement coupon, or
- restore the corresponding points, or
- apply another explicitly approved recovery method.

Never restore both coupon value and points. Partial refunds require authoritative allocation of the discount across refunded items. Since current production has no verified completed-order refund event or partial refund allocation, redeemed-coupon recovery must remain disabled until that data model exists.

## 7. Required disposable integration tests

- Issue coupon with insufficient points: rejected, no ledger or coupon row.
- Duplicate issuance request: exactly one debit and one coupon.
- Two concurrent issue attempts against same balance: no overspend.
- Two concurrent checkouts for one coupon: one reservation only.
- Expired coupon: reservation rejected.
- Duplicate checkout/settlement events: one state transition and one redemption event.
- Reservation timeout racing with settlement: exactly one wins under row lock.
- Failed checkout releases reservation but does not restore already-spent points.
- Discount calculation cannot create a zero/negative verified margin.
- Coupon belongs to one customer and cannot be used by another.
- Coupon redemption is linked to exactly one order; no double use.
- Client roles cannot read other customers' coupons or write coupon state/events.
- Reconciliation proves coupon state matches its append-only events and order settlement.
- Refund recovery is rejected until a verified completed-order refund record and policy exist.

## 8. Explicit non-goals

This draft does not choose the points-to-dollar conversion, coupon face value, expiry period, tier benefit, product exclusions, discount cap, or refund restoration policy. Those remain configurable policy decisions and are not approved for production. No existing store coupon, order, wallet, price, customer points, or production schema is changed.
