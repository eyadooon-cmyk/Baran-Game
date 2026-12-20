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
