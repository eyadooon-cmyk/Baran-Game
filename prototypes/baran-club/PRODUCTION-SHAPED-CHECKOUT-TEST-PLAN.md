# BARAN CLUB — production-shaped checkout test plan

Status: design only. This document authorizes no production implementation, database change, deployment, or live purchase.

## 1. Purpose and boundary

The current `discounted-checkout.integration.sql` is an isolated contract model. It is not the production checkout RPC. The coupon-extended finalizer is also an isolated test harness. The next test increment should improve behavioral fidelity without changing production checkout, wallet, order, supplier, coupon, or refund paths.

All executable work must remain under `tests/baran-club/` and, where needed, `prototypes/baran-club/`. Run only against a disposable PostgreSQL 17 CI database. Never connect this suite to either Supabase project.

## 2. Source-of-truth capture before implementation

Before writing the harness, capture the exact current production definitions and dependencies read-only from the repository's tracked migrations/functions. Record:
- checkout RPC name, signature, grants, security-definer status, and search_path;
- order and fulfillment writes, wallet lock/debit and transaction ledger semantics;
- order_payment creation and amount/currency semantics;
- supplier-attempt creation and idempotency behavior;
- coupon reservation/finalization functions and event constraints;
- refund-on-verified-supplier-failure behavior;
- all relevant unique constraints, foreign keys, triggers, and RLS/grants.

Do not infer production behavior from an old migration alone. Reconcile migration history and current definitions first. If the authoritative current definition cannot be established, mark the corresponding scenario blocked rather than inventing a substitute.

## 3. Harness architecture

1. Build disposable fixtures from the minimum production-shaped table/constraint definitions needed by the captured functions.
2. Keep test-only helper functions in a clearly named test schema. Do not replace a production function name unless the harness explicitly labels the override and the test proves it is isolated.
3. Prefer invoking the captured production function body unchanged when its dependencies can be safely represented in fixtures.
4. Where a test-only adapter is unavoidable, document every divergence and test the adapter contract separately. Never label an adapter test as production RPC integration.
5. Give every checkout request a stable idempotency key and bind it to a canonical payload hash (customer, product/order snapshot, price, currency/rate, coupon/reservation, and relevant request fields).
6. Assert ledger/event rows and wallet balance together; a passing response alone is insufficient.

## 4. Required scenarios

| Scenario | Required assertions |
|---|---|
| Successful coupon checkout | One order, one wallet debit, one wallet transaction, one order_payment for exact net paid amount, one supplier attempt, one coupon reservation/redemption transition |
| Exact duplicate replay | Same order/result returned; no additional debit, payment, attempt, reservation, or event |
| Idempotency key reused with changed payload | Reject; no writes |
| Insufficient wallet | Reject; no order, debit, payment, supplier attempt, or coupon consumption |
| Coupon unavailable/expired/owned by another user | Reject; no debit or order |
| Coupon discount mismatch | Reject; no writes |
| Discount makes profit zero or negative | Reject; no writes |
| Concurrent use of the same coupon | At most one checkout succeeds; exactly one debit and reservation |
| Concurrent replay of the same request | One logical checkout; all replays resolve to the same order |
| Failure immediately after wallet debit | Transaction rollback restores wallet and removes all associated writes |
| Failure after order/payment insert | Entire transaction rolls back; no partial financial state |
| Failure after coupon reservation | Entire transaction rolls back or follows the explicitly captured production compensation contract; never leave an orphan reservation |
| Failure during supplier-attempt creation | No partial debit/order/payment/coupon state |
| Supplier result unknown | Do not refund or release coupon while settlement is unresolved; preserve retry/reconciliation state |
| Verified supplier failure | Exact existing failure-refund path executes once; coupon release is atomic with the verified refund according to captured behavior |
| Successful supplier finalization | Coupon becomes redeemed once; replay is idempotent |
| Finalizer replay/conflicting result | Same terminal result is idempotent; a conflicting terminal transition is rejected |
| Customer isolation | Customer A cannot read, reserve, spend, or apply Customer B's coupon/wallet |
| Authorization boundary | Client role cannot call privileged checkout/finalizer helpers or write protected ledgers directly |

## 5. Atomicity and accounting invariants

For every scenario, assert:
- wallet balance delta equals exactly one net customer payment on success and zero on rollback/rejection;
- wallet transaction amount and `order_payment` amount/currency match the actual net paid amount exactly;
- no duplicate order, payment, debit, supplier attempt, coupon event, or redemption is created by replay;
- coupon reservation and order linkage are consistent, with no dangling reservation;
- supplier-attempt identity is tied to the same order and fulfillment record;
- unknown supplier outcome is not treated as failure or success;
- failure refund follows the existing verified supplier-failure contract and cannot run twice;
- all monetary arithmetic uses fixed-precision numeric values, not floating point;
- every injected failure point leaves either the fully committed valid state or the fully rolled-back state.

## 6. Concurrency and fault injection

Use independent database sessions for races. Do not simulate concurrency with sequential calls. Cover:
- two customers racing for one coupon;
- duplicate requests racing on one idempotency key;
- two finalizer calls racing for the same order;
- replay racing with supplier finalization.

Inject deterministic exceptions after each write boundary. Verify both the database state and the returned error. Use bounded timeouts to detect deadlocks; document lock order and assert no deadlock under the defined race cases.

## 7. Explicit non-goals

This test plan does not implement:
- customer-facing loyalty activation or point redemption;
- completed-order or partial customer refund processing;
- supplier-cost recovery or points-recovery debt;
- changes to current failed-supplier refund behavior;
- production coupon checkout integration;
- production migrations, grants, RLS, triggers, or RPC changes;
- real supplier calls, live orders, wallet movements, or customer data access.

## 8. Acceptance gates

Do not call the suite production-RPC integration until the captured production checkout RPC is invoked unchanged in the disposable fixture and the test proves the scenarios above. If any dependency must be mocked or overridden, report the exact gap and retain the narrower label.

Required checks: PostgreSQL 17 disposable integration, concurrency tests, rollback/fault-injection tests, existing reward and ledger guards, full regression/syntax, JavaScript/TypeScript analysis, Master Engineering Control, and real mobile smoke if UI files change.

Before any future production proposal, separately obtain an explicit owner decision and perform a read-only production migration-history reconciliation. Passing this isolated suite is not approval to merge, deploy, or enable BARAN CLUB.


## 9. Repository source reconnaissance (read-only; not live-schema proof)

Inspection of the tracked `main` branch files found these boundaries. They are repository evidence only; they do not prove the currently deployed Supabase definitions or migration-history state.

- The selected HomsCard checkout RPC is `public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid)`, invoked by `supabase/functions/baran-order-gateway/index.ts`. The current tracked migration `20261202170000_remove_legacy_homscard_checkout_rpcs.sql` explicitly drops the old `baran_create_homscard_fixed_order` and `baran_create_homscard_variable_order` RPCs. Do not build the new harness around those retired functions.
- The selected-order implementation is successively replaced by later migrations, including telecom and pricing adjustments. The test must capture the final deployed function definition and its dependent helpers from the authoritative production schema before treating any migration body as current.
- Wallet payment is recorded as `wallet_transactions.transaction_type='order_payment'`. The repository ledger audit identifies the `baran_wallet_order_payment_record` AFTER INSERT trigger on `public.wallet_transactions`, which creates the associated private payment-intent record. The harness must include this trigger behavior or explicitly mark it as a fixture divergence.
- Supplier finalization/refund definitions appear in tracked migration-recovery archives as well as migrations. Recovery copies are historical evidence, not proof of the current live definition. The exact deployed finalizer and refund function, grants, trigger chain, and constraints must be read from production metadata through an authorized read-only channel before reusing them.
- No production coupon reservation/finalization integration was identified in the selected HomsCard checkout path inspected so far. The coupon checkout test therefore remains a proposed future contract until the owner-approved production integration exists; do not imply coupons are currently accepted by checkout.
- The repository contains a separate `baran_order_preflight` read-only readiness RPC. It must not be mistaken for an order-creation or wallet-debit RPC.

### Test implementation gate

Do not write a production-shaped checkout fixture from the old generic contract model yet. First obtain the exact current deployed definitions for the selected checkout RPC, its helpers, wallet-payment trigger, supplier preparation/finalization/refund functions, and relevant table constraints. If deployed definitions cannot be retrieved read-only, continue only with source-level contract tests and label them as such. No live order, customer wallet, supplier API, or Supabase write is permitted.

## 10. Additional source-level signature mismatch (2026-12-19; read-only)

A cross-check of the tracked main branch gateway, migrations, and recovery candidate found a material contract mismatch. This is repository evidence only, not proof of the deployed Supabase function signature.

- supabase/functions/baran-order-gateway/index.ts calls baran_create_homscard_selected_order with six established arguments plus p_verified_supplier_unit_cost (a seventh named argument).
- The tracked selected-checkout migration chain inspected (20261202065022_20261202100000_homscard_selected_product_checkout.sql, 20261202193000_allow_homscard_telecom_phone_checkout.sql, and 20261206203003_fix_homscard_telecom_checkout_markup_2_percent.sql) defines the selected checkout RPC with six arguments and no p_verified_supplier_unit_cost parameter. The later 20261206203125_fix_homscard_telecom_markup_fallback_2_percent.sql edits the existing definition dynamically but does not add that parameter.
- The seven-argument checkout and preparation overloads appear in supabase/migration-recovery/candidates/20261214120000_homscard_live_cost_checkout_contract.sql, whose header explicitly labels it candidate-only and not a deployable migration. It is not under supabase/migrations/.
- The candidate also changes supplier-balance sufficiency to use the verified live unit cost. Its existence does not establish that either overload was applied to production.
- The retired fixed/variable RPCs are explicitly dropped by tracked migration 20261202170000_remove_legacy_homscard_checkout_rpcs.sql; they are not an acceptable fallback for this mismatch.

### Required resolution before claiming checkout integration

1. Read the exact deployed overloads from authorized, read-only production metadata (pg_proc/pg_get_functiondef), including argument names/types and grants, for both baran_create_homscard_selected_order and baran_supplier_prepare_order.
2. Reconcile the deployed migration history against the tracked migrations and the candidate's provenance.
3. Confirm whether the seven-argument overload exists and whether the gateway's named argument resolves to it. Do not execute a purchase to test this.
4. If the deployed overload is absent, report a blocking gateway/RPC contract mismatch. Do not silently remove the live-cost argument, call the six-argument overload, change cost mappings, or alter the checkout path as a workaround.
5. Keep the disposable test harness blocked from claiming production-RPC fidelity until the exact deployed definitions and dependency chain have been captured.

No production function, migration, order, wallet, supplier state, or customer data was changed or accessed by this repository-only inspection.
## 11. Authoritative production read-only capture (2026-12-19)

The owner authorized read-only inspection of the Supabase project named Baran-Game. The following observations were captured from the active project database and deployed Edge Function metadata. No SQL writes, migrations, purchases, supplier API calls, or customer-row reads were performed.

- The active project was identified by its exact Supabase project name, Baran-Game. The separate Baran-Restore-Test project was not queried.
- The deployed Edge Function baran-order-gateway is ACTIVE at version 85, verify_jwt=true. Its deployed source obtains a live HomsCard quote from /products.php?products_id=<SKU>, validates the returned SKU, availability, product type, quantity bounds, and required Player ID parameter, then passes that live price as p_verified_supplier_unit_cost to baran_create_homscard_selected_order.
- Production PostgreSQL contains both selected-checkout overloads: the six-argument legacy signature and the seven-argument signature with p_verified_supplier_unit_cost numeric. The seven-argument overload validates the supplied cost as positive and finite, uses it as v_cost for the sale-floor and markup calculation, and calls baran_supplier_prepare_order(order_id, p_verified_supplier_unit_cost).
- Production PostgreSQL contains both supplier-preparation overloads: the one-argument legacy signature and the two-argument signature with p_verified_supplier_unit_cost numeric. The two-argument overload validates the live cost and uses it to calculate estimated supplier balance sufficiency.
- The selected-checkout seven-argument overload and supplier-preparation two-argument overload are executable by service_role only; anon and authenticated have no EXECUTE privilege. The six-argument and one-argument legacy overloads are also service_role-only. Do not remove the legacy overloads until all service-role callsites and dependencies have been audited.
- Applied migration history includes version 20261214165425 named homscard_live_cost_checkout_contract_20261214. This is the production migration corresponding to the live-cost contract that was only a recovery candidate in the tracked repository view previously inspected.
- The wallet_transactions AFTER INSERT trigger baran_wallet_order_payment_record invokes private.baran_record_wallet_order_payment(). For order_payment rows with an order_id, it creates the private wallet payment-intent record with status paid and an idempotency key derived from the order ID.
- The order_fulfillment BEFORE INSERT/dispatch_state UPDATE guard private.baran_require_paid_order_before_fulfillment() requires a trusted payment intent in paid/refunded status before queued/sending/awaiting_result/succeeded/failed/refunded dispatch states.
- The deployed finalizer baran_supplier_finalize_order(...) is executable by service_role only. Its failed path calls baran_refund_failed_supplier_order(...), which is not directly executable by anon, authenticated, or service_role; it is invoked internally from the SECURITY DEFINER finalizer. The refund function rejects completed orders and requires supplier_status='failed'.

### Reconciliation outcome

The previously documented gateway/RPC signature mismatch is resolved by authoritative production evidence: the deployed seven-argument checkout and two-argument preparation overloads exist, the active Edge Function version 85 calls the seven-argument overload with the live API price, and the applied 20261214 migration is present. The earlier mismatch was between the tracked main migration archive and the deployed database state, not a confirmed live checkout failure.

### Remaining cautions and next test gate

1. Keep the legacy six-argument checkout and one-argument preparation overloads intact until all service-role callsites are inventoried; their presence is not itself proof they are used by the active gateway.
2. A read-only schema capture proves the deployed contracts and grants, not end-to-end live purchase success. Do not perform a real purchase as a test.
3. The disposable PostgreSQL harness may now be advanced to model the captured production signatures, wallet-payment trigger, paid-order fulfillment guard, and finalizer/refund dependency chain. It must still be labeled as a disposable reproduction unless the exact deployed function bodies and all required dependencies are installed and executed in that disposable database.
4. The completed-order refund / loyalty correction design remains a separate, unimplemented future capability; the current failed-supplier refund explicitly rejects completed orders.
5. No production data rows, wallet balances, orders, customer records, supplier balances, or supplier API endpoints were read or changed during this capture.
## 12. Migration provenance qualification (2026-12-19)

The live database migration ledger reports version 20261214165425 with name homscard_live_cost_checkout_contract_20261214. A repository-wide GitHub code search for both the exact version and migration name returned no tracked file under supabase/migrations. The repository contains the matching transformation only at supabase/migration-recovery/candidates/20261214120000_homscard_live_cost_checkout_contract.sql, whose header labels it candidate-only.

Therefore, the production function signatures and bodies are authoritative and confirmed by pg_get_functiondef, and the live Edge Function call is confirmed. The migration-ledger row is authoritative evidence that a migration with that name/version is recorded as applied. However, the exact applied SQL artifact and its commit provenance are not yet reconciled to a tracked migration file. Do not state that the recovery candidate itself was proven to be the exact applied artifact. Preserve this as a migration-provenance gap and resolve it from the original migration artifact/backup or deployment record before any migration-history repair, rename, replay, or db push.

No migration history or production schema was changed during this inspection.
## 13. Coupon boundary confirmed against live checkout RPC (2026-12-19)

A read-only inspection of the deployed seven-argument selected-checkout definition confirms it writes wallet_transactions and calls supplier preparation, but contains no reference to coupon or baran_club objects. Therefore BARAN CLUB coupon reservation/redemption is not integrated into the current production HomsCard checkout RPC. The coupon checkout model and coupon-extended finalizer remain isolated test designs only; do not describe coupon checkout as live or expose coupon redemption in the customer UI until a separately reviewed, atomic production integration is designed and approved.
## 14. Live-cost checkout contract reproduction added (2026-12-19)

Added `tests/baran-club/sql/live-cost-checkout-contract.integration.sql` and wired it into `.github/workflows/baran-club-postgres-integration.yml`. This is an explicitly labeled disposable contract reproduction, not the production RPC body and not production-RPC integration.

The test models the captured deployed contract boundaries:
- a seven-argument-style checkout input carrying the verified live supplier unit cost;
- sale-floor calculation based on the verified live cost rather than the stored supplier mapping cost;
- supplier-balance sufficiency based on verified live unit cost multiplied by quantity;
- wallet debit and `order_payment` insertion;
- an AFTER INSERT payment-intent trigger and a fulfillment guard that requires a paid intent;
- supplier attempt creation only after the verified-cost balance check;
- transaction rollback if supplier preparation rejects after wallet/payment/fulfillment writes;
- exact replay without a second debit or supplier attempt;
- rejection of missing live cost and sale price below the live-cost floor.

Fixture scenarios: mapped cost USD 3.00 vs verified live cost USD 4.00, 10% sale margin, quantity 2, sale USD 4.40/unit. The exact live-cost floor succeeds; USD 4.39/unit is rejected; supplier balance USD 7.99 is rejected against USD 8.00 estimated cost and must roll back the simulated debit and all dependent rows.

Limitations are intentional: the fixture does not install or execute the full deployed `baran_create_homscard_selected_order` and `baran_supplier_prepare_order` bodies or every production dependency. It does not call HomsCard, Supabase, or any production database. Passing it proves only the modeled contract invariants. It must not be renamed or reported as production RPC integration.