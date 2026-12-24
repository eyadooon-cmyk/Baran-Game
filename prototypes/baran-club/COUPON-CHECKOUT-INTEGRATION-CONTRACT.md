# BARAN CLUB — coupon checkout integration contract

Status: isolated design contract only. This document does not authorize a production migration, checkout change, coupon redemption, wallet movement, supplier request, or deployment.

## 1. Verified current boundary

The active Supabase project was inspected through read-only PostgreSQL catalog queries and the deployed Edge Function source on 2026-12-20. No database writes, migrations, purchases, supplier calls, or secret retrieval were performed.

Confirmed production facts:

- Active Edge Function `baran-order-gateway` is version 85. Its selected HomsCard create route calls `public.baran_create_homscard_selected_order` with seven named arguments, including `p_verified_supplier_unit_cost` from the live HomsCard product response.
- Supabase production migration history records version `20261214165425` named `homscard_live_cost_checkout_contract_20261214` as applied. The exact versioned migration file is not present under the repository's normal `supabase/migrations` path; the matching transformation is represented by `supabase/migration-recovery/candidates/20261214120000_homscard_live_cost_checkout_contract.sql`, which is explicitly labelled candidate-only. The deployed definitions and grants are confirmed directly, but this source-file/history mismatch remains a migration-provenance documentation gap to reconcile before future schema changes. Do not reapply the candidate script.
- Production contains both selected-checkout overloads:
  - six arguments: `(uuid, text, integer, text, text, uuid)`;
  - seven arguments: `(uuid, text, integer, text, text, uuid, numeric)`.
- The active version-85 gateway call passes all seven names and therefore resolves to the seven-argument overload. That function validates the supplied live cost as present, positive, and finite; uses it for the sale-floor calculation; and passes it into `public.baran_supplier_prepare_order(order_id, verified_cost)`.
- Production contains both supplier-preparation overloads: `(uuid)` and `(uuid, numeric)`. The seven-argument checkout calls the two-argument overload, which validates the supplied cost and uses it in the supplier-balance estimate. The one-argument overload remains used by the six-argument checkout overload.
- All four inspected functions are `SECURITY DEFINER`. Read-only privilege checks showed `service_role` can execute them; `anon` and `authenticated` cannot execute them directly.
- The six-argument selected-checkout overload remains installed and service-role-callable, but it is not the overload called by the active version-85 gateway route.
- The selected-checkout definitions do not contain BARAN CLUB coupon or discount handling. Production checkout is still coupon-unaware and charges the ordinary order amount.

This resolves the previous uncertainty: the seven-argument live-cost overload is installed in production, not merely present as a recovery candidate. The earlier statement that its installation was unverified is superseded by this direct read-only production evidence.

The repository's `tests/baran-club/sql/discounted-checkout.integration.sql` remains a disposable contract model. It does not invoke the deployed checkout RPC. The coupon-extended finalizer is also a test harness override, not a production finalizer.

Safety boundary: this verification only read `pg_proc`, function definitions, execution privileges, and the deployed Edge Function source. It did not alter production. Any future coupon integration must be designed against the confirmed seven-argument checkout and two-argument supplier-preparation chain, preserve current live-cost and supplier checks, and be proven in disposable PostgreSQL before a separately approved production change.

## 2. Production trigger and settlement dependencies confirmed read-only
### Legacy loyalty trigger state — installed but currently disabled

Read-only production catalog inspection found the legacy AFTER UPDATE trigger `public.orders.baran_award_order_loyalty_points` is still installed, but its `pg_trigger.tgenabled` value is **`D` (disabled)**. Its SECURITY DEFINER function remains defined. If re-enabled, it would award into legacy `public.loyalty_transactions` and `public.customer_loyalty` for eligible game/AI/VPN/app orders, using the old formula (10 points per sale USD, capped by 50 points per realized-profit USD, with lifetime-earned multipliers at 1,000 / 5,000 / 15,000 points). This differs from the new BARAN CLUB draft. The percentage values found in isolated simulation files are unapproved test inputs, not an approved earning formula or customer promise. The only approved numeric tier threshold is Silver at 10,000 new SYP; upper-tier thresholds and reward rates remain unset.

**Current-state correction:** because the trigger is disabled, it is not currently executing and there is no evidence from this trigger of simultaneous legacy + new CLUB awards. It is a latent legacy path, not an active production blocker today. Keep it disabled during future CLUB integration; if any migration or operator enables it, the new release must fail closed until the legacy trigger is retired/replaced. No production trigger was enabled, disabled, or otherwise changed during this inspection.

A disposable release-gate test `tests/baran-club/sql/legacy-loyalty-exclusivity.integration.sql` simulates the legacy trigger name and proves the proposed guard rejects an enabled trigger and passes only after it is disabled. This test does not alter production.



Additional production definitions were inspected without writes:

- `public.orders` has a BEFORE INSERT `orders_set_price_snapshot` trigger. It reads the active product price and store FX settings, then fills unit prices, exchange rate, and gross order totals. A future coupon path must preserve this immutable pre-discount snapshot separately before making the charged/net amount authoritative.
- `public.wallet_transactions` has AFTER INSERT trigger `baran_wallet_order_payment_record`, which calls `private.baran_record_wallet_order_payment()`. For `order_payment`, it creates a `private.baran_payment_intents` row with provider `wallet`, status `paid`, exact absolute transaction amount/currency, idempotency key `wallet-order:<order_id>`, and the wallet transaction ID as provider transaction ID.
- `public.order_fulfillment` has BEFORE INSERT/UPDATE trigger `baran_require_paid_order_before_fulfillment`. It rejects queued/sending/awaiting/succeeded/failed/refunded dispatch states unless a trusted `wallet`, `sham_cash`, or `manual` payment intent is `paid` or `refunded`.
- `public.baran_sync_completed_order_finance()` runs BEFORE order status updates to `completed`. It requires a supplier cost snapshot and uses `orders.total_price_usd` and `orders.total_price_syp` as sale revenue when posting realized finance entries. A discounted order must therefore make those totals represent the actual net sale for realized-profit/tier calculations, while separately preserving its gross pre-discount amount and coupon discount for audit/refund allocation. Do not silently overwrite or lose the gross snapshot.
- `public.baran_supplier_prepare_order(order_id, verified_cost)` validates live cost and recent supplier balance, creates a prepared supplier attempt, and marks fulfillment queued. It does **not** make the external HomsCard HTTP call. The Edge Function dispatches externally after the database RPC returns.
- `public.baran_supplier_finalize_order(...)` handles succeeded/failed/unknown results. Unknown remains awaiting result without refund. Failed calls `public.baran_refund_failed_supplier_order()`; that refund routine uses the order's stored payment-currency total, credits the wallet, inserts one `order_refund` transaction, and rejects completed orders. Succeeded writes supplier cost and completes the order, invoking the finance trigger above.
- The production finalizer currently has no coupon transition. A future implementation must couple coupon redemption/release to the same finalizer transaction and must not introduce a parallel customer refund routine.

These are material integration requirements. The combined coupon/live-cost fixture models the BEFORE INSERT gross price snapshot and stores gross, discount, net, FX and verified live-cost evidence in a separate append-only coupon allocation record; it then makes the order total net so the existing payment/refund/finance semantics can use the amount actually charged. This is the preferred design direction because production `orders` currently has no coupon/gross/discount columns. The proposed allocation table is still test-only and no production schema decision or migration is authorized.

The disposable `production-finalizer-contract.integration.sql` now also includes the captured production finalizer/refund function definitions and a copy of the completed-order finance trigger. It verifies a discounted successful order posts net revenue ($4 / 60,000 SYP) and verified supplier cost to finance while retaining gross ($5) and discount ($1) in the separate allocation evidence. It verifies a failed discounted order refunds exactly the net paid $4 rather than the pre-discount gross $5. The coupon-extended finalizer harness now runs after those definitions in the same disposable PostgreSQL job. It verifies coupon redeem/release/unknown transitions while also asserting that successful discounted orders post net finance values, retain gross/discount allocation evidence, failed orders refund net paid value, unknown orders post neither refund nor finance, and a rejected margin rolls back the attempted finance posting.

A cross-boundary end-to-end contract case was added to that harness. In one disposable DO transaction it calls the coupon/live-cost checkout model (gross $8.80, discount $0.20, net $8.60, live supplier cost $4 × 2), mirrors those server-calculated values into the isolated public settlement fixtures, then runs the coupon-extended supplier finalizer. It asserts the net wallet debit/order/payment amount, supplier cost $8, finance sale $8.60 / 129,000 SYP, coupon redemption exactly once, and 12 awarded points. This is a composed **contract model**, not execution of the deployed checkout RPC: the checkout portion is a test adapter, and the finalizer is overridden only inside the isolated test database. It must not be described as a production coupon integration.

The integrated checkout test remains a contract model, not a call to the deployed checkout RPC. It models the payment-intent trigger and paid-fulfillment guard but uses isolated test tables/adapters. No production DDL/DML, RPC, grants, or supplier calls were performed. Remaining before production-shaped implementation: replace the checkout adapter in the composed contract model with a faithful isolated copy of the captured seven-argument production checkout RPC and its dependencies, then run the coupon transition against the unmodified captured production finalizer body (not the coupon-extended override). Reconcile the migration-provenance gap and obtain explicit production-change approval before any production schema or function change.

## 3. Coupon-aware interface and contract-test scope

The active production RPC has exactly seven arguments and accepts no coupon identity. The deployed Edge Function currently sends only those seven values. Therefore coupon support cannot be added by changing browser-side totals or by pretending the current RPC already accepts a coupon.

A future server-side interface must introduce a coupon-aware overload or versioned RPC while preserving the existing seven-argument no-coupon path. The isolated contract test models an eighth argument as a server-resolved coupon code hash (`bytea`), not a client-supplied coupon ID, face value, discount amount, cost, or profit. The Edge Function must derive that hash from the submitted opaque code and bind it to the authenticated user; the database must lock and revalidate the coupon, calculate the discount from the verified live cost, and atomically reserve it with the order. The exact production API/interface remains a future design decision, not an implemented RPC.

The new disposable integration test `tests/baran-club/sql/coupon-live-cost-checkout-contract.integration.sql` exercises the combined behavior against the same seven-argument checkout call shape plus the two-argument supplier-preparation shape, with a separate coupon-aware eight-argument test overload. It verifies:
- unchanged no-coupon checkout amount and the existing seven-argument call shape;
- coupon lookup by owner-bound hash and server-side reservation;
- discount cap based on the verified live supplier cost, not cached mapped cost;
- exact gross/discount/net reconciliation across order, wallet debit, wallet transaction and payment intent;
- passing the same live cost to supplier preparation;
- idempotent replay and changed-payload rejection;
- rollback of order, wallet, payment intent, coupon reservation and supplier attempt when supplier preparation fails;
- rejection when the live cost raises the sale floor above the current sale price.

This remains a **contract model**, not an execution of the deployed production RPC body. It uses isolated test tables and adapters for the production payment-intent and paid-fulfillment guards. It does not call Supabase, HomsCard, or any production function, and does not authorize a production change.

### Captured production checkout clone — passing disposable PostgreSQL contract

`tests/baran-club/sql/production-checkout-rpc-contract.integration.sql` now embeds the exact read-only `pg_get_functiondef` output for the deployed seven-argument `public.baran_create_homscard_selected_order`, its two-argument `public.baran_supplier_prepare_order`, and the deployed price-snapshot, wallet-payment-intent and paid-fulfillment guard trigger functions. The file supplies only disposable schema/table fixtures and temporary triggers; all temporary triggers are dropped after the assertions.

Verified in CI:
- USD and SYP selected checkout both create the expected order snapshot and debit only the matching wallet currency.
- The wallet `order_payment` transaction creates a paid payment intent; fulfillment cannot enter the supplier queue without that paid intent.
- The verified live supplier unit cost is passed through to supplier preparation; the prepared supplier attempt has its local UUID and idempotency key.
- Replaying the same client request returns the same order and does not create a second debit; a conflicting payload is rejected.
- A sale price below the verified-cost floor and a zero/missing verified cost are rejected before charge.
- An insufficient supplier-balance snapshot causes the checkout transaction to roll back without order, wallet, payment-intent or fulfillment residue.

This proves the isolated copy of the captured production checkout path, not a live production invocation. The Edge Function's external HomsCard HTTP dispatch is intentionally not called. The copied seven-argument function contains no coupon logic. The disposable eight-argument overload now extends this exact seven-argument body with coupon hash validation, actual-discount calculation, reservation and allocation. No production overload was changed.

### Coupon-aware overload on the captured production body — passing

The same disposable SQL file also defines an eight-argument overload based on the exact captured seven-argument production function. The eighth parameter is a 32-byte coupon-code hash; the database reads and locks the coupon owned by the authenticated user. It never accepts a coupon face value or discount amount from the browser.

The isolated extension:
- applies `min(coupon face value, 25% of verified pre-discount gross profit)`;
- for USD checkout, floors the discount to cents and calculates the corresponding SYP display total from the persisted FX snapshot;
- for SYP checkout, floors both the converted coupon face cap and the 25%-profit cap to whole SYP, then derives the USD-equivalent net amount from the same FX snapshot;
- records gross, actual discount, net, FX, coupon ID/hash, face value and reservation token in the immutable order-discount allocation;
- reserves the coupon in the same transaction before wallet debit, payment-intent creation, fulfillment queueing and supplier preparation;
- binds idempotent request replay to the same coupon hash.

The end-to-end disposable PostgreSQL test passed with a $0.25 coupon face value capped to a $0.20 actual discount: gross $8.80, discount $0.20, net $8.60; at FX 159.75, SYP gross 1,406, discount 32, net 1,374. It also passed duplicate replay, different-coupon replay rejection, and supplier-balance failure rollback with no order, payment, wallet, allocation or coupon-reservation residue.

The coupon-extended finalizer harness then redeemed the actual $0.20 allocation (not the $0.25 face value), posted net sale and supplier cost, and awarded 12 points. The trusted full-refund replacement test then issued a replacement coupon of $0.20, and the concurrent replay test confirmed exactly one replacement issuance.

All of this runs only in disposable PostgreSQL with synthetic coupons, orders and supplier fixtures. It does not call production, invoke HomsCard HTTP, deploy the overload, or alter production schema/state.

## 4. Required request boundary

A future gateway request may carry a coupon code, but the browser must never be authoritative for:
- coupon owner, status, face value, expiry, or reservation state;
- discount amount or currency conversion;
- supplier cost, realized profit, or margin cap;
- net payable amount, wallet debit, or payment amount;
- redemption/finalization state.

The server must resolve the coupon by an unguessable code hash, bind it to the authenticated customer, and lock the coupon row before calculating or reserving it. Do not reveal whether another customer's coupon exists.

The checkout idempotency identity must include a canonical payload digest covering at least customer, product/SKU, quantity, required product inputs, selected payment currency, coupon identity (or explicit no-coupon), and the immutable pricing/cost/FX snapshot used for the order. Reusing the same request ID with a different digest must fail without writes.

## 5. Price, currency, and margin calculation

Use the same authoritative live supplier quote and verified supplier unit cost already required by the active checkout. Never use a cached catalog cost as a substitute for the live cost where the current checkout requires the live quote.

For a coupon-eligible order:
1. Recompute the ordinary pre-discount sale amount from the authoritative server-side checkout inputs and current approved pricing policy.
2. Resolve the coupon's approved face value from the private server-side record.
3. Convert the coupon face value into the order's payment currency only using the exact FX snapshot selected and persisted by the checkout transaction. Do not use a later/current FX value to rewrite an existing order.
4. Calculate verified pre-discount gross profit using the same cost and FX snapshot as the ordinary checkout.
5. Apply no more than the lesser of the approved coupon face value and 25% of verified pre-discount gross profit.
6. Require strictly positive verified post-discount gross profit. If cost, FX, currency, or profit cannot be established exactly, reject coupon application without changing the existing ordinary checkout behavior.
7. Round only at explicitly defined currency-minor-unit boundaries. Persist enough precision and the exact conversion snapshot to reconcile the displayed discount, charged amount, wallet transaction, and payment intent.

The current coupon draft stores face value in USD. Conservative isolated design rule for SYP checkout: convert the USD face value using the exact transaction FX snapshot (SYP per USD), apply the 25% verified-profit cap in the same SYP calculation basis, then round the final allowed discount **down** to the nearest whole SYP before persisting and charging. Never round up: rounding must not increase the discount beyond the coupon face value or the margin cap. For USD checkout, round down to the nearest USD cent. Persist the unrounded intermediate, FX snapshot, currency, rounding mode, rounded discount, and resulting net amount for reconciliation. If the currency's supported minor-unit rule is not explicit or the conversion cannot be reconciled, reject coupon application. This is a conservative prototype default only; it is not a customer promise or production authorization.

Required rounding tests before any production-shaped implementation:
- SYP face value conversion with fractional result rounds down (e.g. USD 1.00 at 159.75 SYP/USD yields at most 159 SYP, never 160).
- The rounded discount remains at or below both converted coupon face value and the 25% verified-profit cap.
- A value just below/above a whole-SYP boundary does not round upward.
- USD checkout rounds down to cents and never exceeds the approved face value.
- Persisted net payable equals gross minus the exact persisted rounded discount; wallet debit, wallet transaction and payment intent match it exactly.
- Replaying with the same idempotency key and FX snapshot returns the same amounts; a changed FX snapshot with the same key is rejected.

## 6. Atomic checkout transaction

The future implementation must reserve the coupon and create the discounted order in one database transaction. A successful transaction must commit all of the following together:
- one order whose immutable gross amount, discount amount, net payable amount, payment currency, and FX snapshot reconcile;
- one wallet debit for exactly the net payable amount;
- one `wallet_transactions` `order_payment` row for exactly that same net amount and currency;
- the existing payment-intent trigger's matching paid intent, reconciled to that wallet transaction and order;
- one fulfillment record and one supplier attempt using the existing live-cost contract;
- one coupon reservation event bound to that customer, order, reservation token, and checkout idempotency identity.

If any step fails, the entire transaction must roll back. There must be no partial wallet debit, order, payment intent, fulfillment, supplier attempt, coupon reservation, or event.

A no-coupon checkout must continue through the existing behavior unchanged. The coupon path must not weaken or bypass the live-cost validation, sale-floor, supplier-balance sufficiency, paid-order fulfillment guard, or checkout idempotency.

## 7. Supplier settlement lifecycle

- **Queued / processing / unknown:** coupon remains reserved and bound to the order. Expiry must not release a reservation while supplier outcome is unresolved.
- **Verified success:** the existing server-side finalizer writes authoritative successful fulfillment and cost data; within that same transaction, the coupon transitions from reserved to redeemed exactly once. If redemption validation fails, the finalizer transaction must roll back rather than leave a completed order with an inconsistent coupon.
- **Verified supplier failure:** preserve the existing failed-supplier refund routine and its exact net-payment amount. Coupon release must be atomic with that verified refund and must reference the actual refund transaction ID. Do not create a second refund path or alter the existing unique one-refund-per-order guard.
- **Conflicting terminal result:** reject and alert; never reverse a succeeded attempt or issue both a refund and redemption.
- **Replay:** repeated gateway/finalizer delivery returns the existing terminal result without another debit, refund, reservation, redemption, or event.

A customer completed-order refund is a different future workflow. The existing failed-supplier refund function rejects completed orders. Do not route completed-order refunds through the failed-supplier path.

## 8. Required race and failure tests

Use separate PostgreSQL sessions, not sequential calls, for concurrency tests.

1. Two customers race to redeem one coupon: at most one checkout commits.
2. Same customer submits the same idempotency key concurrently: exactly one logical order and debit.
3. Same idempotency key with changed coupon, currency, quantity, SKU, or required input: reject with no additional writes.
4. Coupon expires or is revoked while checkout waits for the row lock: checkout rechecks status/expiry after acquiring the lock and rejects.
5. Two finalizer calls race: one terminal coupon transition and one matching order terminal state.
6. Finalizer success races with a stale failure result: never both redeem and refund.
7. Inject failure after each write boundary (order, wallet debit, wallet transaction/payment intent, fulfillment, supplier attempt, coupon event): all-or-nothing rollback.
8. Supplier outcome unknown followed by delayed success: reservation stays intact until success; then redeem once.
9. Supplier outcome unknown followed by verified failure: exact net refund and coupon release occur once.
10. Missing/mismatched live cost, invalid FX, zero/negative post-discount profit, or missing payment currency: fail closed with no writes.
11. Insufficient wallet: no order, payment, supplier attempt, or coupon reservation.
12. Cross-customer attempts: no coupon existence leak and no ability to read/reserve/redeem another customer's coupon.
13. Assert wallet balance, wallet transaction, payment intent, order snapshot, supplier attempt, fulfillment and coupon event ledgers together for every case.

## 9. Mandatory proof before production-shaped implementation

Before replacing the current test-only checkout model with a production-shaped disposable reproduction, capture from the active project through authorized read-only inspection:
- exact production definitions and signatures for both the six-argument selected-checkout function and any seven-argument live-cost overload, plus the supplier-preparation function; explicitly verify whether the candidate overload is installed, its grants, and which overload the gateway resolves;
- exact wallet payment-intent trigger/function and fulfillment paid-order guard;
- exact deployed supplier finalizer and failed-supplier refund definitions;
- grants, RLS, triggers, unique constraints, indexes and all called dependencies;
- the applied migration artifact/provenance, including the already documented 20261214 migration provenance gap.

Install only reviewed copies of those definitions and dependencies into disposable PostgreSQL 17. Do not connect the test suite to either Supabase project. If any dependency is represented by an adapter or stub, list the divergence and keep the result labeled a contract reproduction, not production-RPC integration.

The deployed production functions must remain untouched. No real purchase or supplier call is permitted as a test.

## 10. Explicitly out of scope

- Points-to-coupon redemption in the first release.
- Any customer-facing coupon redemption toggle before production approval.
- Coupon stacking with another CLUB coupon.
- Completed-order or partial customer refund execution.
- Supplier credit/recovery assumptions.
- Changes to existing HomsCard shipping, wallet, payment, pricing, supplier or refund paths.
- Production DDL/DML, migration, RPC, trigger, grants, or deployment.
- Any claim that passing isolated tests authorizes merge or launch.

## 11. Current implementation status

- Existing coupon lifecycle, reservation, redemption, and refund-replacement models are isolated prototypes and tests.
- Existing discounted-checkout SQL is a test-only function, not the deployed checkout RPC.
- Existing coupon-finalizer SQL replaces the production finalizer only inside disposable CI fixtures.
- Production HomsCard checkout has no BARAN CLUB coupon integration.
- Therefore coupon checkout remains unavailable to customers and this contract is a design/test boundary only.


## Supplier settlement evidence lifecycle — unresolved release gate

This is a release requirement, not an implemented production schema or RPC. Supplier fulfillment success, a supplier balance snapshot, and a supplier settlement are different facts and must never be treated as interchangeable.

Before BARAN CLUB awards can be activated, the implementation review must define and test:

1. **Evidence source and identity:** retain the authoritative supplier settlement/credit-note reference, supplier account identity, settlement currency and amount, event timestamp, and a stable source-event identifier. For imported evidence, retain a payload hash and ingestion/source metadata so the evidence can be audited without trusting client input.
2. **Order allocation:** support explicit allocation of a settlement batch across one or more supplier orders. Do not assume one supplier payment maps to one order, and do not infer per-order settlement from a balance decrease or balance snapshot.
3. **Append-only lifecycle:** represent at least pending, settled, and reversed/chargeback outcomes as linked events. A correction must reference the prior evidence/event; do not overwrite or delete the original evidence.
4. **Idempotency and replay:** enforce a unique supplier/source-event key and deterministic allocation key so webhook retries, polling overlap, or manual re-import cannot create duplicate settlement or correction events.
5. **Unknown is not settled:** missing, ambiguous, delayed, or conflicting evidence remains unresolved. It must not be promoted to settled merely because the supplier reported fulfillment success or because the supplier balance changed.
6. **Reversal handling:** define a bounded, idempotent CLUB correction linked to the original order award and settlement allocation. A reversal must not silently mutate historical points or create duplicate negative entries; customer debt/hold behavior must be explicitly approved before activation.
7. **Separation of concerns:** settlement evidence must not call supplier dispatch, create purchases, alter wallet balances, or rewrite the existing live-cost checkout/finalizer/finance path.
8. **Award-engine enforcement:** the private award engine must require a settled allocation row matching the exact order ID, supplier account, supplier order reference, settlement source-event key, allocated amount, and cost currency recorded by the verified fulfillment. A settled batch for another order, supplier, amount, or currency is not evidence for this order. The check must occur inside the same transaction and after locking the order/fulfillment rows; the caller must not be able to pass a boolean or proof ID that bypasses server-side lookup.
9. **Fail-closed test matrix:** invoke the core award entrypoint directly with (a) no allocation, (b) pending allocation, (c) allocation for another order, (d) wrong supplier, (e) wrong supplier-order reference, (f) under/over-allocated amount, (g) wrong currency, (h) reversed allocation, and (i) one exact settled allocation. Cases (a)–(h) must leave both the points ledger and realized-profit ledger unchanged; only (i) may proceed. Replay must remain idempotent after success.


Until these conditions have an authoritative source, reviewed allocation model, reversal policy, and disposable PostgreSQL replay/concurrency tests, completed-order awards remain blocked from production activation. No such settlement lifecycle is currently claimed to exist in production, and no production supplier, finance, order, or wallet state is changed by this design note.

### Isolated evidence-contract test status — 2026-12-24

A disposable PostgreSQL fixture now exercises a proposed append-only supplier evidence lifecycle with explicit batch-to-order allocations, pending → settled → reversed links, exact allocation preservation, immutable evidence rows, duplicate terminal-transition rejection, and conflicting idempotency-payload rejection. The fixture serializes identical source-event keys with a transaction-scoped advisory lock and rejects blank batch/source keys. The test passed on commit `19c9c220600976ef89c9657411c53a78aff4878d`; a follow-up hardening commit `8d73764b0e948f18cf918835c4d15566d01762d4` adds concurrent-replay serialization and blank-key validation and is awaiting CI.

**Important boundary:** this fixture is not connected to `award_completed_order()`, the production finalizer, a supplier webhook/importer, or a live HomsCard settlement source. It proves only the internal contract model. It does not establish that an order has actually been settled by HomsCard, and it does not remove the production award release gate above. BARAN CLUB awards remain disabled until an authoritative evidence source and order-allocation integration are implemented and independently validated.



## 12. BARAN CLUB earning basis — supplier cash settlement is not a gate

The approved earning basis for BARAN CLUB is the order's verified realized profit, not the timing of BARAN's cash settlement with HomsCard or another supplier.

For an eligible automatic-supplier order, the award engine may record the realized-profit event and calculate points only after all of the following are true: the order is completed; supplier fulfillment is confirmed succeeded; refund status is not required; and the immutable supplier cost and its currency/FX basis are present and valid. The engine calculates signed realized profit from the actual net sale amount minus that verified supplier cost. Positive profit may earn points under the active approved policy; zero or negative profit records the verified result but does not earn positive points.

A supplier payable, transfer, invoice settlement, or batch payment being pending does **not** delay or block the order's CLUB earning event. Supplier cash settlement remains a separate BARAN finance/reconciliation process. The isolated supplier-settlement evidence lifecycle test is not a prerequisite or input to `award_completed_order`, tier qualification, or rolling-365-day realized-profit totals.

If a later customer refund, chargeback, supplier-cost correction, or other authoritative reversal changes the realized economics, a separate idempotent correction/reversal workflow must adjust the original profit and related points. Do not model a pending supplier payment as a loss, a reversal, or missing order-cost evidence.

This policy clarification applies to the isolated CLUB design only. It does not authorize production schema/function changes, enabling awards, changing HomsCard, or altering existing checkout/finalizer/finance flows. The current isolated `award_completed_order` already checks completed order + successful fulfillment + verified supplier cost and does not query the supplier cash-settlement evidence fixture; keep that separation in future integration work.
