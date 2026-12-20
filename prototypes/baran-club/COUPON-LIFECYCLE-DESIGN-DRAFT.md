# BARAN CLUB — coupon lifecycle design draft

Status: design plus isolated implementation/test harness on PR #775. No production schema has been installed, no customer coupon has been issued, and no production checkout/finalizer has been changed. Conservative policy defaults below are engineering/test choices only, not customer-facing promises.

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
- `reserved -> available`: the current isolated RPC permits this only after verified supplier failure and a matching full wallet refund. Pre-dispatch no-charge cancellation is not implemented until a durable authoritative proof contract exists. A timer alone never releases a reservation while settlement is unresolved.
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
6. If settlement is unknown or merely timed out, keep the reservation held and trigger reconciliation. The current reference RPC releases only after a durable verified supplier failure and matching full refund; no-charge cancellation remains unsupported pending an authoritative proof contract.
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
- Reservation timeout racing with settlement: timeout triggers reconciliation only; a verified settlement wins under row lock, and no timer-only release is allowed.
- Failed checkout releases reservation but does not restore already-spent points.
- Discount calculation cannot create a zero/negative verified margin.
- Coupon belongs to one customer and cannot be used by another.
- Coupon redemption is linked to exactly one order; no double use.
- Client roles cannot read other customers' coupons or write coupon state/events.
- Reconciliation proves coupon state matches its append-only events and order settlement.
- Refund recovery is rejected until a verified completed-order refund record and policy exist.

## 8. Explicit non-goals and conservative release defaults

- No point-to-coupon conversion or customer redemption promise in the first release; the earlier `1000 points = $1` value remains simulation-only.
- No expiry for earned points at launch. Future issued coupons use a visible 30-calendar-day validity window.
- One CLUB coupon per order; no stacking with another CLUB coupon.
- Eligible products must be automatic HomsCard products with verified supplier cost and positive pre-discount realized/expected gross profit. Retired manual BARO products, uncosted products and pending/refund-review orders are excluded.
- Actual discount is the lesser of coupon face value and 25% of verified pre-discount gross profit, and must leave strictly positive profit. Therefore actual applied discount may be lower than nominal face value.
- USD discount arithmetic floors to cents. SYP coupon face conversion and the 25%-profit cap floor to whole SYP using the immutable order FX snapshot. The finalizer records and redeems the actual allocation, not nominal coupon face value.
- Full settled customer refund may issue one replacement coupon for the actual applied discount, rounded down to cents. Spent points are not restored. Partial refund replacement remains blocked until authoritative line-level allocation exists.
- Supplier recovery is independent and remains unknown without supplier-issued credit evidence.

These are isolated design/test defaults only. They are not active customer policy and do not authorize production changes. No point-to-coupon conversion is implemented for launch. No existing store coupon, order, wallet, price, customer points, or production schema is changed.


## 9. Verified BARAN automatic-order lifecycle — 2026-12-18

The current HomsCard selected-order path has now been inspected in source. This resolves the earlier open question for this specific path; it does not yet prove every other product checkout path has the same contract.

### 9.1 Checkout and wallet charge

In `public.baran_create_homscard_selected_order(...)` (migration `20261206203003_fix_homscard_telecom_checkout_markup_2_percent.sql`):

- The function validates the authenticated caller's server-supplied identity at its caller boundary, request idempotency, product, HomsCard mapping, supplier readiness, current audited cost, price floor and input contract.
- Within one PostgreSQL transaction it creates the order, locks and checks the customer's wallet, deducts the exact payment-currency amount, writes one `wallet_transactions` row of type `order_payment`, creates the fulfillment row, prepares the supplier attempt, and records the supplier UUID.
- It returns the order as `awaiting_supplier`. Therefore the wallet charge happens at checkout, before supplier completion; it is not the final supplier-success event.
- Any exception in this function rolls back the transaction, including order creation and wallet debit. A duplicate request returns the existing order and does not create another charge.

### 9.2 Authoritative supplier-success event

In `public.baran_supplier_finalize_order(...)` (migration `20261127190000_homscard_settlement_after_disable.sql`):

- The function locks the order and fulfillment rows, then verifies that the latest recorded supplier attempt UUID exactly matches the fulfillment UUID.
- On `p_result='succeeded'`, it records the attempt as succeeded, writes verified supplier reference/cost/currency/FX snapshot, sets fulfillment to `supplier_status='completed'`, `dispatch_state='succeeded'`, `refund_status='not_required'`, updates `orders.status='completed'`, and appends the `order_status_events` row in the same transaction.
- Both the immediate order gateway and the read-only HomsCard reconciliation worker call this same RPC after validating the supplier's response. The reconciliation worker also checks the returned quantity against the original order before calling it.
- Repeated calls after the order is completed return a duplicate-success result. Unknown supplier outcomes remain `awaiting_result`; they do not refund or resend. Confirmed supplier failure enters the existing failed-supplier refund routine.

**Conclusion:** for this inspected HomsCard path, the authoritative CLUB coupon redemption point is the successful `baran_supplier_finalize_order` transaction that changes the order to completed and fulfillment to succeeded—not order creation, wallet debit, supplier HTTP acceptance, delivery text being stored, or a client-side status update.

### 9.3 Required integration contract before implementation

1. Coupon validation, discount calculation, and reservation must occur server-side in the same checkout transaction that creates the order and charges the wallet. The final discounted amount must be the amount written to the order and charged; never debit first and apply a coupon later.
2. The coupon reservation must be tied to the exact order ID and idempotency key. A duplicate checkout replay must return the original order/reservation and must not reserve or charge again.
3. The successful branch of `baran_supplier_finalize_order` must redeem the matching reservation atomically with the completed/succeeded transition, using the exact order ID and verified actual discount. Duplicate success callbacks must be no-ops.
4. The confirmed-failure branch must release the reservation only as part of the confirmed refund transaction/outcome. The unknown branch must keep the reservation held while the supplier result is unresolved; elapsed time alone is not proof that payment or supplier settlement failed.
5. The existing checkout function and finalize RPC are financially critical. Do not edit them as part of a design-only change. Any future integration requires isolated fixtures, concurrency/replay tests, failure/unknown/refund tests, and full purchase/wallet/supplier regression on every affected checkout path.
6. The selected-product HomsCard RPC is the managed checkout path for both fixed and quantity products; the legacy fixed and variable checkout RPCs were explicitly dropped by migration `20261202170000_remove_legacy_homscard_checkout_rpcs.sql`. Therefore the managed Free Fire fixed-product checkout uses this selected-product path rather than a separate active fixed-order RPC. Other non-HomsCard or manual checkout paths still require separate tracing before claiming a universal store-wide contract.

No production function, order, wallet, coupon, points balance, price, or database schema was changed by this source inspection.


### 9.4 Checkout-path scope correction

The repository's migration `20261202170000_remove_legacy_homscard_checkout_rpcs.sql` explicitly drops the old `baran_create_homscard_fixed_order` and `baran_create_homscard_variable_order` RPCs and states that all managed HomsCard fixed/quantity products use `baran_create_homscard_selected_order`. The selected-product function is introduced in `20261202065022_20261202100000_homscard_selected_product_checkout.sql` and later amended by subsequent checkout migrations/recovery patches. Thus the source-level contract above also covers the managed HomsCard Free Fire fixed-product checkout; it does not mean that legacy Free Fire RPC remains active. Any checkout path outside managed HomsCard still needs its own trace before store-wide coupon integration.


## 10. Read-only production verification — 2026-12-18

This section supersedes any source-only uncertainty about the selected HomsCard checkout overload. It records read-only inspection of the live production database; no rows, functions, grants, or schema were changed.

### 10.1 Checkout overload and permissions

The live `pg_proc` catalog contains both signatures:

- `baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid)`
- `baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric)`, with final argument `p_verified_supplier_unit_cost`.

It also contains both `baran_supplier_prepare_order(uuid)` and the live-cost overload `baran_supplier_prepare_order(uuid,numeric)`. The seven-argument checkout and two-argument preparation overload are SECURITY DEFINER, owned by postgres, executable by `service_role`, and not executable by `anon` or `authenticated`.

The production migration history includes version `20261214165425`, named `homscard_live_cost_checkout_contract_20261214`. This explains why the live database has the overload even though the original selected-checkout migration file in the main source tree still shows the six-argument version. The earlier source-only concern that the current production gateway's seventh argument had no matching function is therefore **not a live production mismatch**.

### 10.2 Actual coupon integration blocker

The live checkout and finalization functions were inspected by signature and function definition. The checkout function uses the supplied live HomsCard cost for sale-margin validation and passes it to the supplier-preparation overload. The finalization function records supplier success, verified cost and currency, `supplier_status='completed'`, `dispatch_state='succeeded'`, `refund_status='not_required'`, `orders.status='completed'`, and the order status event.

The gateway and reconciliation worker both call `baran_supplier_finalize_order` after validating the supplier result. The successful finalization transaction is therefore the authoritative completion point for the inspected HomsCard path. The delivery text is stored separately before the finalization RPC and is not itself the settlement signal.

However, production has **no coupon or discount columns** on `orders`, `order_fulfillment`, or `wallet_transactions`. The live checkout and finalization function definitions contain no coupon or discount handling. The checkout currently charges the order total produced by the existing order snapshot; the finalizer cannot retroactively change that charged amount.

Consequently, a future coupon implementation must not merely redeem a coupon at finalization. It must first validate and reserve the coupon server-side during checkout, calculate the discounted sale amount and wallet debit atomically, persist an immutable discount snapshot tied to the order, then redeem the reservation exactly once during successful finalization. Confirmed failure must release/recover it only in coordination with the refund transaction; unknown supplier results must keep it reserved. This requires a dedicated schema and carefully reviewed checkout/finalization integration, with isolated concurrency, replay, failure, unknown-result, and refund tests.

### 10.3 Current test coverage boundary

The PostgreSQL suite has three distinct layers and they must not be conflated:

1. `tests/baran-club/sql/discounted-checkout.integration.sql` defines its own `baran_club_test.create_discounted_order` and synthetic supplier-attempt table. It validates the intended atomicity contract only; it does **not** call production checkout or finalization.
2. The separate HomsCard live-cost workflow loads captured production checkout/preparation definitions for the verified-cost overloads (`baran_create_homscard_selected_order(..., numeric)` and `baran_supplier_prepare_order(uuid,numeric)`). A read-only production signature audit on 2026-12-18 also found the legacy six-argument checkout and one-argument prepare overloads, so do not claim every overload is covered by that workflow.
3. `tests/baran-club/sql/production-finalizer-contract.integration.sql` now runs the live production definitions captured with read-only `pg_get_functiondef()` on 2026-12-18 for `baran_supplier_finalize_order(uuid,text,text,numeric,text,text)` and `baran_refund_failed_supplier_order(uuid,text)` inside disposable PostgreSQL. It checks success and cost precision, unknown outcome without refund, verified failure/refund, duplicate callback idempotency, successful-attempt reversal rejection, supplier UUID mismatch rejection, and service-role-only execution.

This third layer validates the existing production settlement/refund behavior; it still does **not** integrate coupon reserve/redeem/release into those production functions. Coupon checkout remains a separate future integration task. Never describe these tests as a completed end-to-end BARAN CLUB checkout.

### 10.4 Release status

PR #775 remains Draft and unmerged. No production schema, checkout/finalization function, order, wallet, price, coupon, or points balance was changed during this verification. Keep coupon checkout disabled until the separate integration work and its financial regression gates are complete.


### 10.5 Existing loyalty coupon objects — additional read-only finding

Production does already contain `public.loyalty_coupons`; it is not an empty schema. Its current columns are limited to owner, code, fixed `discount_amount_usd=1.00`, fixed `points_spent=1000`, status, creation time, and redeemed order metadata. It has no coupon expiry, reservation expiry, reservation token, or append-only coupon event ledger. Its current status constraint allows `active`, `reserved`, `redeemed`, and `cancelled`; the legacy `reserved` constraint is tied to a non-automatic order type and does not model the required automatic HomsCard checkout reservation.

The existing `redeem_loyalty_coupon()` RPC is executable by authenticated users. It locks the caller's `customer_loyalty` row, deducts 1,000 points, creates a fixed $1 coupon, and writes a positive `redeem` transaction. `get_my_loyalty_coupons()` filters by `auth.uid()`; direct client table access to `loyalty_coupons` is denied. Separately, `coupon_redemptions.coupon_id` references `store_coupons(id)`, not `loyalty_coupons(id)`.

Read-only row counts at verification time: 7 customer loyalty accounts, 0 loyalty transactions, 0 loyalty coupons, 0 coupon redemptions, and 0 accounts with nonzero points or lifetime earned. No coupon was issued and no points were spent.

Conclusion: retain these existing objects untouched. They are evidence of an older fixed-value issuance flow, not a complete BARAN CLUB automatic-order coupon lifecycle. Do not reuse the existing redemption table or call the current redemption RPC as part of the new checkout design.


### 10.6 Reservation timeout hardening — 2026-12-18

A state-machine review found that the earlier prototype could expire or cancel a reserved coupon solely because its timer elapsed, even while the supplier result remained unknown. That could detach a discount from an order that later completes successfully.

The isolated reference model now enforces:

- Reservation timeout triggers reconciliation only; it does not release or expire a coupon while its order outcome is unresolved.
- A matching verified successful settlement may redeem the reservation even if the reservation timer elapsed while the supplier result was pending.
- Release requires a verified `cancelled` or `failed` outcome and a non-empty proof reference.
- An authorized manual cancellation cannot clear a reserved coupon; it must pass through the verified release path.
- An unused coupon may expire normally once its own expiry date passes.

The updated GitHub Actions unit suite passed **39/39 tests** on commit `369d45f4ff4a0793c207ffb4e9b0cbaa045bb611`. This is still a pure isolated state-machine test, not a live checkout integration. No production coupon, order, wallet, or points data was changed.


### 10.7 Disposable PostgreSQL coupon RPC model — 2026-12-18

Added isolated SECURITY DEFINER reference RPCs to `prototypes/baran-club/sql/001_isolated_schema_draft.sql`:

- `reserve_coupon`: locks the order before the coupon, verifies owner and checkout state, and reserves one coupon to one order/token.
- `redeem_coupon`: locks order → fulfillment → coupon, requires completed order plus `supplier_status=completed`, `dispatch_state=succeeded`, and `refund_status=not_required`; derives supplier cost from the authoritative fulfillment USD cost or recorded SYP/FX conversion; checks that the discounted sale snapshot matches the order total and leaves strictly positive realized profit; requires a settlement proof identifier.
- `release_coupon`: currently permits only the verified supplier-failure/refund path. Production's `baran_refund_failed_supplier_order` sets `orders.status='rejected'` (not `refunded'`), while `order_fulfillment` records `supplier_status='failed'`, `dispatch_state='refunded'`, `refund_status='completed'`, and the exact `refund_transaction_id`. The RPC also requires a matching `wallet_transactions` refund row and full refund totals matching all order-payment totals. Pre-dispatch cancellation release is deliberately blocked until a durable no-charge or refund proof contract is confirmed. A reservation timeout alone cannot release a coupon.
- `expire_coupon`: never expires a reserved coupon while settlement remains unresolved.

All four RPCs are granted to `service_role` only. Coupon events remain append-only. Lock ordering is order → fulfillment → coupon for settlement/release to match the production finalizer's lock direction and reduce deadlock risk. Conflicting replay proofs are rejected; matching retries are idempotent.

Added `tests/baran-club/sql/coupon-lifecycle.integration.sql` and wired it into the disposable PostgreSQL 17 workflow. Its assertions cover same-order reservation replay, a second order being blocked, timeout hold, non-positive post-discount profit rejection, verified redemption and matching replay, conflicting settlement replay rejection, release without proof rejection, verified supplier-failure refund release with exact wallet transaction and amount matching, rejection of the not-yet-supported cancellation release path, expired coupon hold, append-only event protection, and service-role-only RPC access.

**Verification status (2026-12-18):** PostgreSQL 17 integration passed on commit `c2ac8284afa15ecfe458eef4470e5cd6b3ded518` (run `50339979929`), including coupon lifecycle, ledger guards, concurrent duplicate earning, and concurrent one-winner coupon reservation. Isolated unit tests passed 43/43 (run `50339979725`); Master Engineering Control passed (run `50339979744`); CodeQL passed (run `50339979804`). The Release Safety Gates run was later cancelled before completion, so full regression/syntax and mobile smoke are **not passed**. Do not treat this reference model as production checkout integration: the production checkout RPC still has no coupon reservation, discount snapshot, or discounted wallet-debit contract. No production or Supabase test project was modified.


### 10.8 Confirmed production checkout and settlement contract — 2026-12-18

Read-only inspection of the current production-shaped checkout and finalization SQL confirms:

1. `baran_create_homscard_selected_order(...)` is the authoritative selected-product checkout transaction. It creates the order, calculates the charge from the order snapshot, locks and debits the wallet, inserts the `order_payment` wallet transaction, creates the fulfillment row, and queues the supplier attempt in one PostgreSQL transaction. Any raised error rolls the transaction back, including order and wallet debit.
2. Successful supplier settlement is finalized by `baran_supplier_finalize_order(p_result='succeeded')`. In the same database transaction it locks the order and fulfillment, verifies the exact supplier attempt UUID, writes the attempt as succeeded, stores supplier cost/currency/FX snapshot, sets fulfillment to `supplier_status='completed'`, `dispatch_state='succeeded'`, `refund_status='not_required'`, updates `orders.status='completed'`, and inserts the order status event. This committed transition is the authoritative success event; the browser response or supplier HTTP response alone is not.
3. Supplier failure calls `baran_refund_failed_supplier_order` inside the same finalization transaction. It records the refund, sets `orders.status='rejected'`, and marks fulfillment `refund_status='completed'` and `dispatch_state='refunded'`. This is the verified failure/refund path, not a generic customer cancellation path.

**Critical integration consequence:** the current isolated coupon RPCs demonstrate reservation/redemption guards, but they do not yet implement a real discounted checkout. Reserving a coupon after the order is created or after the wallet is debited is too late. A future production integration must extend the authoritative checkout transaction so it atomically:
- locks and validates the customer's coupon;
- calculates and snapshots the discount and discounted payable amount;
- creates the order with the discounted customer amount while preserving the undiscounted product/supplier economics needed for profit checks;
- debits exactly that discounted amount and writes the matching `order_payment` ledger row;
- reserves the coupon against that order before the supplier queue is committed.

The coupon must remain **reserved**, not consumed, while supplier execution is pending or unknown. On the confirmed successful finalizer transition, the same database transaction should mark it redeemed and append its event. On confirmed supplier failure, the full refund must match the exact discounted payment debit; only then may the reserved coupon be released (or an explicitly approved alternate compensation policy applied). If checkout fails before commit, the entire order, debit, and reservation must roll back together.

No customer cancellation release is supported by current production evidence. Do not release a coupon merely because a timer elapsed, a client reports checkout cancellation, or a request failed at the edge. A durable, authoritative no-charge/refund outcome is required.

**Release gate:** do not connect these draft RPCs to production until the checkout SQL and success/failure finalizer are integrated in an isolated branch, all existing purchase-path regression tests pass, and concurrent checkout/reservation/refund tests prove exactly-once wallet debit, exactly-once coupon state transition, and correct refund amount. No production schema, prices, wallet balances, orders, points, or coupons were changed during this inspection.


### 10.9 Discount accounting and reward basis

The current production checkout RPC has no coupon parameter or coupon-table integration. It creates the order snapshot, reads the amount from `orders.total_price_usd` / `total_price_syp`, debits exactly that amount, and writes the matching `order_payment` transaction. Therefore the current coupon RPC draft is not a usable production checkout discount.

A future checkout extension must persist three distinct USD values (and corresponding payment-currency values where applicable):
- `list_amount`: the undiscounted catalog amount at checkout;
- `discount_amount`: the exact coupon discount granted and snapshotted;
- `net_paid_amount`: the amount actually debited from the customer's wallet, with the invariant `net_paid_amount = list_amount - discount_amount`.

Do not overwrite product catalog price, supplier cost, or supplier settlement snapshots to represent a coupon. The wallet debit and `order_payment` ledger row must both equal `net_paid_amount`. The order and coupon reservation must commit atomically.

For BARAN CLUB reward calculation, revenue means `net_paid_amount`, not list amount. Realized profit is `net_paid_amount_usd - verified_supplier_cost_usd`. Points are calculated only from positive realized profit after discount. A coupon that reduces profit to zero or below must be rejected before checkout; no points are awarded on such an order. The pure reward calculator now validates that list amount less discount exactly equals net sale revenue when those snapshots are provided.

The existing isolated reward calculator tests include a discounted sale and reject mismatched snapshots and discounts that consume all margin. This is a calculation-level guard only; it does not mean production order rows or checkout currently store coupon discounts.


## 11. Owner-delegated conservative defaults — 2026-12-20

For isolated design and tests, use these defaults when a future policy-enabled coupon flow is implemented:

- Coupon validity: 30 calendar days from issuance; show the exact expiry to the customer.
- Redemption: one CLUB coupon per order; no CLUB coupon stacking.
- Margin ceiling: discount <= min(approved coupon face value, 25% of verified pre-discount gross profit), with strictly positive post-discount verified gross profit.
- Eligibility: automatic-store products only, with verified supplier cost and positive profit; exclude manual-retired catalog items and unresolved fulfillment/refund states.
- Settlement: reserve atomically during checkout; redeem only on authoritative successful supplier finalization; release only on confirmed failure with matching refund evidence. Unknown settlement stays reserved for reconciliation.
- Recovery: never return both points and coupon value for the same discount. Full/partial recovery remains disabled until authoritative refund settlement and discount allocation exist.
- First release: point-to-coupon issuance and checkout redemption remain disabled. No conversion rate or minimum redemption is a customer promise.

These defaults do not authorize a production migration, checkout modification, coupon issuance, or activation. The existing managed HomsCard checkout/finalization path is financially critical and remains untouched.


## 12. Owner-delegated completed-refund coupon restoration baseline — 2026-12-20

For isolated design and tests, use this conservative replacement policy:

- A coupon already redeemed on a successfully completed order is **not** changed back to available and its original event is never edited. If the entire order is later fully refunded, issue one new replacement coupon as a separately audited event.
- Eligibility requires authoritative, final customer-refund settlement whose cumulative settled amount equals the original captured **net paid** amount in the original payment currency. A refund request, pending/failed event, wallet balance delta, supplier status, or admin-entered amount is not proof.
- The replacement face value equals the exact discount actually applied to that order, not the original coupon's unused face value. It is one-use, non-cash, non-transferable, cannot stack with another CLUB coupon, and expires 30 calendar days after replacement issuance.
- Never return the points used to issue the original coupon when issuing this replacement. The replacement coupon is the sole restoration of that coupon-funded benefit; do not also issue points or another coupon for the same discount.
- Enforce one replacement per original redeemed coupon/order/refund-settlement identity with deterministic idempotency. Duplicate or concurrent settlement events return the same replacement; they never create a second one.
- Partial refunds do not trigger coupon restoration. If multiple settled partial refunds cumulatively reach the full original net-paid amount, the one replacement may be issued once at that point. If line-level allocation or cumulative settlement cannot be proven, restoration stays pending and no coupon is issued.
- This rule applies only to a redeemed coupon on a completed order. The existing verified failed-supplier path continues to release its reserved coupon under its existing matching-refund contract; do not route that case through this replacement rule.
- Supplier cost recovery is not a prerequisite for restoring the customer's coupon, but it remains a separate unknown unless independently confirmed by supplier-side evidence. Coupon restoration must not be used as evidence of supplier recovery or profit correction.

This is a design/test default only. It does not activate completed-order refunds, coupon replacement, points reversal, or production behavior.

## 13. Owner-delegated conservative coupon policy baseline — 2026-12-20

This section supersedes the earlier open-policy wording in sections 1, 6, and 8 for isolated design and testing. It does not authorize production activation.

- No points expiry at launch. The tier remains based on the rolling 365-day verified net-realized-profit window; no separate grace period is added.
- Do not launch points-to-coupon redemption in the first release. Do not promise 1,000 points = $1; that remains a simulation-only sensitivity.
- Tier benefit in the first release design is limited to the owner-confirmed reward-rate schedule. No free-product or support-service promises are included.
- If CLUB coupons are introduced in a later separately approved phase, each issued coupon is valid for 30 calendar days from issuance, with an explicit expiry timestamp and an audited replacement event rather than mutation of an expired/redeemed coupon.
- At most one CLUB coupon may be applied to an order. CLUB coupons do not stack with another CLUB coupon. Compatibility with general store promotions must be separately tested and approved.
- Discount ceiling: the lesser of the approved coupon face value and 25% of the order's verified pre-discount gross profit. Post-discount verified gross profit must remain strictly positive. Reject if reliable supplier cost or FX evidence is missing.
- Eligibility covers all BARAN automatic-store products, independent of category or supplier, only when supplier cost is verified and pre-discount profit is positive. Exclude retired manual flows, uncosted items, and unresolved fulfillment/refund states. Do not introduce category allowlists.
- Never restore both coupon value and points for the same discount. Completed-order replacement remains limited to the fully settled full-refund evidence contract in the refund design; partial refunds remain blocked pending authoritative allocation. The existing verified failed-supplier release path remains separate and unchanged.
- These defaults are conservative design decisions only. They do not authorize a coupon issuance system, redemption checkout integration, migration, production RPC, or customer-facing promise. The first release still requires a separate production decision and implementation review.



## 10. Isolated checkout integration status — 2026-12-20

- The exact captured seven-argument production HomsCard checkout function, its two-argument supplier-preparation function, and the production price snapshot, wallet-payment-intent and paid-fulfillment guards are copied into disposable PostgreSQL.
- An eight-argument test-only overload extends that captured function with coupon hash ownership checks, coupon row locking, the discount cap, immutable gross/discount/net allocation, coupon reservation, wallet debit and the same verified live-cost supplier-preparation path.
- Verified end-to-end in disposable PostgreSQL for USD coupon checkout: nominal face $0.25 was capped to actual discount $0.20 because 25% of verified gross profit was lower. Gross $8.80, discount $0.20, net $8.60; at FX 159.75 the SYP snapshot was gross 1,406, discount 32, net 1,374.
- Duplicate checkout replay does not debit twice; a different coupon hash on the same request is rejected. Supplier-balance failure rolls back the order, allocation, reservation, wallet debit and payment-intent effects.
- The isolated finalizer redeems the actual $0.20 allocation, posts net finance/cost and awards 12 points. Full-refund evidence then issues a replacement coupon of $0.20; the concurrent test proves one replacement only.
- Arithmetic coverage includes SYP floor conversion, but a dedicated end-to-end SYP coupon checkout case is still outstanding.
- The replacement evidence fixtures are synthetic. Production still lacks a verified completed-order refund ingestion source and supplier-credit evidence source; the isolated refund test is not a production refund integration.
- Production checkout remains coupon-unaware. The eight-argument overload, coupon tables, allocation, finalizer harness and refund evidence are not deployed. PR #775 remains draft/unmerged; no production data or shipping path was changed.
