# HomsCard checkout / Free Fire launch lock-order review

**Status: investigation only — no production SQL or migration proposed for application.**  
**Reviewed against PR #775 head:** `0fc2bec3b177c2b8c7d7adf588986536db92df1a`  
**Database boundary:** production schema, migration ledger, orders, wallets, supplier state, prices, and purchase-control values were not changed.

## Executive finding

The captured selected-checkout function and the Free Fire launch/stop function acquire the HomsCard supplier-config and product locks in opposite order.

- Selected checkout currently locks the selected product (`FOR SHARE`), then its preferred supplier mapping (`FOR SHARE`), evaluates purchase controls, and only later locks `private.baran_supplier_api_configs` (`FOR UPDATE`).
- `baran_admin_set_freefire_launch` first locks the HomsCard config row (`FOR UPDATE`), then updates the seven Free Fire product rows, and then locks/updates the corresponding game and product purchase-control rows.
- A two-session PostgreSQL test using the captured selected-checkout RPC reproduced the inverted-order deadlock. A separate disposable phase serialized both sessions when the supplier-config lock was acquired first.

This is evidence of a lock-order hazard, not proof that production has been repaired.

## Relevant production definitions reviewed

1. `supabase/migrations/20261202193000_allow_homscard_telecom_phone_checkout.sql`
   - Defines `baran_create_homscard_selected_order`.
   - The checkout function locks the product and mapping before its later supplier-config lock.
   - The purchase-control helper call is currently a read/check, not a row-lock acquisition.
2. `supabase/migrations/20261208193000_isolate_freefire_launch_controls.sql`
   - Defines the current isolated Free Fire launch/stop routine.
   - Locks HomsCard config first, then product rows, then the Free Fire/game and SKU control rows.
   - It deliberately does not toggle the store, HomsCard supplier, PUBG, or Jawaker switches.
3. `supabase/migrations/20261208190000_homscard_selected_checkout_safety_gates.sql`
   - Defines the current read-only `STABLE` purchase-eligibility helper, including store, supplier, exact product, and game-scope checks plus health/balance freshness.
   - The helper is also used by quote/admin/connector paths. It must not casually be converted into a locking helper because that would change the semantics and blocking behavior of those read paths.
4. `supabase/migrations/20261202193000_allow_homscard_telecom_phone_checkout.sql`
   - Defines the service-only single-scope purchase-control setter, which locks and updates one control row and records its audit event.

## Candidate lock protocol to validate

The compatible order for the two principal transaction paths is:

1. HomsCard supplier API config row.
2. Selected local product row.
3. Preferred supplier-product mapping row.
4. The exact applicable purchase-control rows, locked in an explicit deterministic scope order.
5. Existing order/wallet/fulfillment work, preserving the existing idempotency, cost, price-floor, payment, and supplier-preparation checks.

For Free Fire launch/stop, retain its existing order:

1. HomsCard supplier API config row.
2. The seven selected product rows.
3. The Free Fire game control and seven corresponding product controls, in a deterministic order.

The purchase-control setter locks only its target control row and does not then acquire config/product locks, so it does not introduce the reverse edge in this protocol.

### Important implementation caveats

- The exact game control must still be derived fail-closed from the selected local product and the latest successful supplier audit. Do not lock PUBG, Jawaker, or unrelated game controls as a shortcut.
- The current read-only eligibility helper must retain its read-only contract for quote, admin, and connector callers. If checkout needs row locks on controls, those locks should be acquired explicitly in the checkout transaction (or through a narrowly scoped private helper used only by checkout), then the existing read-only eligibility result should still be checked.
- The checkout transaction must keep the config lock through supplier preparation/dispatch setup. Do not release it between the initial gate and wallet/order work.
- Preserve the existing Free Fire/PUBG/telecom/variable-quantity eligibility and pricing rules. No pricing, cost, balance-threshold, supplier, or purchase-control values may be changed as part of lock-order work.
- Review every remaining HomsCard checkout/dispatch path and catalog mutation path for its own row-lock order before declaring the protocol global. Older fixed/variable checkout definitions are historical; verify they remain retired in production rather than reviving them.

## Test evidence and limits

The disposable PostgreSQL workflow on commit `0fc2bec3b177c2b8c7d7adf588986536db92df1a` passed:

- captured selected-checkout RPC versus launch-style config/product lock inversion;
- config-first serialization with both transactions completing;
- captured checkout versus purchase-control disable serialization;
- route-disable versus concurrent product creation;
- atomic catalog-promotion rollback and two-session idempotency tests;
- isolated coupon/refund lifecycle tests.

The launch-side session in the lock-order test reproduces the observed launch lock sequence; it is not the complete captured launch RPC. The checkout side uses the captured production checkout definition. The test-only gate helper is an override in the disposable database, not the live production helper. Therefore the passing test proves the hazard and the candidate transaction ordering in that harness, but does not establish that the candidate has been implemented or that all production paths are deadlock-free.

## Hard blocker before any migration

The repository's `docs/engineering/MIGRATION_RECONCILIATION.md` records an active migration freeze: the recovered production migration ledger is not a complete clean-install history because the pre-ledger bootstrap schema is missing. The document explicitly prohibits production DDL, `db push`, or migration-ledger repair until the baseline is reconciled.

Accordingly:

- Do not add this candidate to `supabase/migrations` yet.
- Do not run `db push`, `migration repair`, or any production DDL.
- Do not modify the live checkout or launch function, supplier config, controls, orders, wallets, or prices.
- First finish the pre-ledger bootstrap/baseline reconciliation and verify the exact production function definitions and ACLs.
- Only then prepare a uniquely versioned migration, test it on a clean isolated clone of the reconciled baseline, add tests against both full captured functions, and submit it for explicit review before any deployment decision.

## Current PR state

PR #775 remains a draft and unmerged. This review document is evidence/design only; it is not an executable migration and does not authorize production changes.

---

## Second-pass review — connector, purchase-control RPC, and catalog sync

Reviewed on the same draft branch after the first lock-order note. This section refines the transaction-boundary analysis; it does not change production code.

### Important distinction: workflow order is not always transaction lock order

The HomsCard connector uses multiple separate Supabase/PostgREST requests. Each request commits independently; the sequence of HTTP calls does not retain PostgreSQL row locks across the whole connector action.

- SKU disable: baran_set_purchase_control(... enabled=false) commits first; the connector then reads mappings and separately updates local products to hide them.
- Existing SKU activation: the connector separately updates the local product, separately updates the supplier mapping cost/schema, then calls the purchase-control setter to enable the SKU.
- New SKU intake: the connector inserts the local product, inserts its supplier mapping, then enables its product purchase-control row only after the eligibility checks.
- Catalog sync separately upserts cache rows, reconciles absent cache entries, and updates eligible preferred supplier_products cost rows. It does not update local product rows in the same SQL transaction as the mapping-cost update.

Therefore these HTTP sequences must not be described as one database transaction holding all those locks. Their main risks are intermediate-state visibility and stale authorization windows, not a single multi-row deadlock cycle across the entire HTTP sequence.

### Purchase-control setter contract

public.baran_set_purchase_control(text,text,boolean,text,uuid) locks only the exact target row in private.baran_purchase_controls using FOR UPDATE, updates it, and appends its audit event in the same function transaction. It does not then acquire the supplier-config, product, or supplier-mapping rows.

That setter can safely serialize against a checkout that takes a shared lock on the same control row, provided checkout keeps that lock until its transaction commits. The checkout must then evaluate the enabled value after obtaining the lock; a prior unlocked read is not sufficient.

### Refined lock-order conclusion

The principal deadlock cycle remains the one already reproduced:

- Checkout: product/mapping first, supplier config later.
- Free Fire launch/stop: supplier config first, then product rows.

The first common lock must be the HomsCard supplier-config row. After that, preserve the existing launch order for product rows and exact control rows, and keep checkout's product/mapping/control validation within that supplier-config lock's transaction lifetime. Checkout must acquire the exact control rows it relies on with shared locks and check their values after locking. The read-only public eligibility helper remains unchanged for quote/admin/connector callers.

The connector's product-control setter is a separate transaction and only locks its one control row; it does not create a retained reverse lock edge with the later product-hide request. The catalog sync's mapping-cost update is also a separate mapping-row operation. Still, both need concurrency tests against checkout because either can change evidence used by a purchase decision.

### Activation safety window to test

The existing-SKU activation path currently updates the local product to active/visible before it updates the supplier mapping cost/schema, and only afterwards enables the SKU purchase-control row. For a previously disabled SKU, the control remains the fail-closed gate during this interval. However, the code must explicitly prove that an existing SKU cannot enter this path while its product control is already enabled, or temporarily disable the product control before changing the product/mapping and re-enable it only after both are verified. If an intermediate update fails, the safe state is disabled/manual review, not a best-effort rollback that might reopen purchase using stale mapping data.

For new SKU intake, the order is safer by construction only if missing/disabled product-control state is guaranteed to reject checkout until the final enable operation. Keep that invariant explicit in tests.

### Additional required isolated tests before any production change

1. Capture the full current Free Fire launch/stop function, not only its modeled lock sequence, and run it against the captured checkout RPC in a disposable database.
2. Race checkout against SKU disable: if disable wins the control-row lock, checkout must reject before wallet/order writes; if checkout wins, disable must wait until the transaction commits.
3. Race checkout against existing-SKU activation with a pre-enabled control row; prove there is no interval in which the product becomes purchasable with stale/mismatched mapping cost or input schema.
4. Race checkout against catalog-sync cost refresh. Checkout must use one coherent mapping/cost snapshot and reject mismatched or unavailable cost without charging.
5. Exercise the connector's partial-failure paths. A failure after disabling a control must leave the SKU disabled; a failure during activation must not leave a purchasable product with incomplete mapping.
6. Verify all control rows are locked in deterministic order if a checkout ever needs more than one; never use an unordered multi-row lock query.
7. Assert protected order, wallet, fulfillment, supplier-attempt, and price sentinels remain unchanged for every rejected race.

### Scope correction

The earlier proposed checkout order (supplier config → product → preferred mapping → exact purchase-control rows → existing order/wallet/fulfillment work) remains a candidate for the selected checkout, not a global lock protocol. It must be validated against the complete captured launch function, supplier preparation function, all catalog mutation paths, and the above race tests. Do not treat this review as implementation approval.


## Critical additional finding — catalog cost trigger has a reverse row-lock edge

The source review found a second concrete lock-order inversion, separate from the Free Fire launch path:

- The selected checkout RPC locks the local product row first and then the preferred supplier_products mapping row.
- The production trigger function public.sync_homscard_product_usd_price() is attached AFTER INSERT OR UPDATE OF unit_cost, currency, is_preferred, supplier_id, product_id on public.supplier_products.
- That trigger updates public.products for the mapping's product_id to preserve the upward-only retail price floor and synchronize eligible HomsCard game/app/telecom prices.
- The scheduled catalog sync updates supplier_products.unit_cost. Therefore its transaction can lock the mapping row first and then, through the trigger, wait for the local product row.

This creates a second possible cycle:

1. Checkout holds product row and waits for mapping row.
2. Catalog sync holds mapping row and its AFTER trigger waits for product row.
3. PostgreSQL may detect a deadlock and abort one transaction.

This is source-level lock-order evidence, not yet a reproduced failure. It is materially important because the cost-sync trigger must remain active to preserve the approved upward-only pricing behavior. Do not disable or bypass it as a workaround.

### Required follow-up

- Add a disposable two-session PostgreSQL test using the captured selected-checkout RPC and the actual production cost-sync trigger function body.
- Pause checkout after it locks product but before it locks mapping; run the supplier_products cost update in the second session and prove whether the trigger waits on product while checkout waits on mapping.
- Then test a safe candidate ordering or serialization mechanism without changing the pricing trigger's upward-only semantics.
- Verify unchanged USD/SYP customer price floors, existing markup rules, and exact supplier-cost evidence.
- Assert no order, wallet, fulfillment, supplier-attempt, or dispatch residue on the rejected/deadlock-aborted checkout.
- Include this trigger edge in the global lock inventory alongside Free Fire launch/stop and purchase-control updates.

The current candidate protocol is therefore incomplete until this trigger interaction has been tested. The migration freeze remains active; no production change is authorized.


## Cost-sync / checkout concurrency test result — 2026-12-20

Validated on draft head `6f4a6391f87428d493c490349fe464d13d4b1496`:

- PostgreSQL integration passed on both push and pull-request runs.
- The captured seven-argument production selected-checkout RPC passed the purchase-control disable serialization test.
- The mapping-first cost-sync race reproduced a PostgreSQL deadlock. PostgreSQL selected the cost-sync transaction as the victim; the captured checkout completed, the order was present, and the failed cost update left the previous supplier mapping cost intact.
- The product-first candidate serialization phase passed: the product lock was acquired before the mapping update, the trigger's upward-only USD floor was preserved, the mapping cost committed, and the subsequent checkout completed without a deadlock.
- The separate captured-checkout / launch-lock-order test also passed both its inverted-order reproduction and supplier-config-first serialization phase.
- All 35 PostgreSQL workflow steps passed, including coupon/refund and concurrent idempotency tests. Full regression/syntax, real mobile browser smoke, CodeQL, master engineering, admin prototype browser coverage, and disposable live-cost checkout checks also passed on this head.

### Exactness boundary

The checkout side executes the captured production RPC definition in a disposable PostgreSQL database. The cost-sync trigger in the race fixture is a test-only copy of the production `sync_homscard_product_usd_price()` function body, with only a session-controlled `pg_sleep` added to make the mapping-to-product lock interval deterministic. Its HomsCard eligibility checks, USD price-floor expression, target product filter, and trigger event columns match the reviewed production migration. It is not the deployed trigger object itself. The launch-side concurrency test still models the observed config/product lock sequence rather than executing the complete captured launch RPC.

### Interpretation and next gate

This result validates the reproduced lock hazard and the candidate product-first serialization behavior in the disposable harness. It does **not** implement or prove a production fix. No production function, trigger, migration, price, supplier setting, order, wallet, or purchase-control value was changed.

The migration freeze in `MIGRATION_RECONCILIATION.md` remains an absolute blocker. Continue only with read-only source review, isolated test improvements, and preparation of a reviewable design. Do not add a production migration, run `db push` / `migration repair`, deploy an Edge Function, or alter live checkout until the pre-ledger bootstrap baseline is recovered and reconciled, and the full launch/stop RPC plus remaining catalog/activation races are covered.


## Captured Free Fire launch/stop RPC race — 2026-12-20

Validated on draft head `9cfc02cc8d8a5088e7324f455620abdacb58d664`:

- Both PostgreSQL integration runs (pull request and push) completed successfully, with **63/63 steps passing** in each run.
- The test now executes the full captured production `baran_admin_set_freefire_launch(boolean,uuid,text)` definition alongside the captured production selected-checkout RPC in a disposable PostgreSQL database.
- The inverted lock order reproduced a deadlock, and the test verifies the transaction rollback leaves the seven product rows and eight Free Fire purchase-control rows in a consistent all-enabled or all-disabled state.
- The supplier-config-first serialization phase completed both captured RPC transactions without a deadlock: checkout completed first, then the stop RPC disabled all seven products and all eight controls.
- The eight controls are `game/freefire` and `product/95`, `product/96`, `product/92`, `product/93`, `product/94`, `product/483`, and `product/484`.
- Purchase-control disable serialization, cost-sync/checkout lock tests, catalog promotion, coupon/refund lifecycle, and concurrent idempotency tests also passed in the same PostgreSQL workflow.
- Release safety gates, admin prototype browser tests, CodeQL, master engineering control, HomsCard live-cost PostgreSQL integration, and isolated unit tests completed successfully on the same head.

### Exactness boundary

The selected-checkout and Free Fire launch/stop functions are captured from their reviewed production migration definitions and executed in the disposable test database. The test-only purchase-control gate helper is an override used only to make the lock interval deterministic; it is not the deployed production helper. The separate cost-sync trigger race uses a test-only copy of the reviewed production trigger function body with a controlled pause, not the live trigger object. The candidate supplier-config-first checkout lock is acquired by the disposable transaction wrapper before calling the unchanged captured checkout RPC. Therefore these results reproduce the production lock inversion and validate a candidate serialization order in the harness; they do **not** mean the production checkout function has been changed or that production is already deadlock-free.

### Decision

This is a passing concurrency proof in an isolated harness, not a production repair. No production SQL, migration, trigger, Edge Function, supplier setting, price, purchase-control value, order, or wallet was changed. PR #775 remains draft and unmerged.

The migration freeze remains active because the pre-ledger bootstrap schema has not been recovered and reconciled. Do not add or apply a production migration, run `db push` / `migration repair`, or deploy a lock-order change. The next valid engineering step is to finish the bootstrap/migration baseline reconciliation, then prepare a separately reviewed migration and rehearse it against a clean isolated clone with the complete captured RPC and trigger tests.
