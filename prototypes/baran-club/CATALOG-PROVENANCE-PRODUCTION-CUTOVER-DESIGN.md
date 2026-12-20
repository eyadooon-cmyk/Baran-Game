# BARAN CLUB catalog provenance and production cutover design

Status: design only; not a production migration or release authorization.  
Date: 2026-12-20  
Project inspected read-only: `Baran-Game` (`yabpmdzsiuyxxkcqakfs`).

## 1. Why this is the next release blocker

Production `public.products` and `public.orders` do not currently contain a server-owned automatic/manual provenance field or an immutable order-time snapshot. The live HomsCard selected-order checkout and supplier finalizer are deployed and must remain unchanged until a separately reviewed cutover is prepared. The new BARAN CLUB schema and award RPCs are not deployed. The existing legacy loyalty award trigger is installed but disabled; the completed-order finance trigger remains enabled.

An award engine cannot infer eligibility from product category, catalog group alone, later supplier assignment, or a customer-supplied value. Category must remain analytics only so new automatic categories and future suppliers are not accidentally excluded.

## 2. Read-only production catalog evidence

The live catalog query returned 58 products, grouped as follows:

| Existing catalog group | Products | Active preferred HomsCard mappings | Active + visible |
|---|---:|---:|---:|
| `homscard_fixed` | 54 | 54 | 52 |
| `homscard_variable` | 1 | 1 | 1 |
| `homscard_wallet` | 3 | 3 | 0 |
| **Total** | **58** | **58** | **53** |

All 58 rows had a preferred mapping to an active HomsCard supplier. The 3 HomsCard wallet products are currently hidden from the storefront. No product rows with a separate legacy manual catalog group were found in the prior read-only audit. This is a snapshot of the current catalog, not a permanent assumption or a rule that all future rows are automatic.

## 3. Proposed authoritative classification

Use a constrained text field on the catalog record with exactly three states:

- `automatic_supplier`: deliberately configured by a trusted server/admin workflow for automatic supplier fulfillment.
- `manual_only`: intentionally manual and never eligible for CLUB earning.
- `review_required`: missing, unknown, newly imported, or not yet reviewed; fail closed.

The catalog field should be NOT NULL with a default of `review_required`. Never default a newly inserted or imported product to automatic. A trusted catalog approval workflow may set `automatic_supplier` only after it verifies an active preferred supplier-product mapping and the supplier route is enabled for automatic fulfillment. The decision must not be derived from category. Keep this supplier-agnostic so a future approved automatic supplier can qualify without category allowlists.

## 4. Order-time immutable snapshot

Add the same constrained classification to `public.orders`, also defaulting to `review_required`. In every trusted checkout RPC, read the classification from the authoritative product row while locking/validating the product, require `automatic_supplier` for the automatic checkout path, and copy it to the new order in the same transaction as the existing order creation. Do not add a client argument for this field.

Protect the order snapshot against later UPDATE, including privileged application roles, with a narrow database guard. Product classification may change for future orders; existing order snapshots must never be rewritten. Missing, NULL, or unknown values are ineligible. The private award function itself—not only its wrapper or trigger—must require the order snapshot to equal `automatic_supplier`.

The isolated checkout contract already models server-derived classification, client RPC ACLs, snapshot immutability, product changes after checkout, and rejection before wallet debit. The isolated finalizer contract now additionally tests that both `manual_only` and `review_required` orders are rejected even when they have otherwise-valid completed supplier fulfillment and cost evidence.

## 5. Safe backfill policy for the current catalog

A future migration may classify the 58 current product rows as `automatic_supplier` only after rechecking, inside the migration transaction, all of these conditions for each row:

1. Existing catalog group is one of the currently supported HomsCard groups: `homscard_fixed`, `homscard_variable`, or `homscard_wallet`.
2. Exactly one preferred mapping resolves to an active supplier and an active supplier-product mapping.
3. That supplier's automatic execution route is enabled and the product has a non-empty supplier SKU.
4. The product is not an explicitly retired/manual item and is not in an ambiguous duplicate-mapping state.

Rows that fail any condition remain `review_required`; do not force them to `manual_only` or `automatic_supplier` without review. The current read-only evidence shows 58 preferred active HomsCard mappings, but it does not replace the migration-time validation of execution controls and SKU completeness.

Do not backfill historical orders to automatic. Existing orders predate the immutable provenance snapshot and their catalog origin cannot be reconstructed safely from current product state. Set historical orders to `review_required` (or leave NULL treated as ineligible if schema compatibility requires) and exclude them from CLUB award until independent order-origin evidence is available. This avoids retroactive point grants.

## 6. Checkout/finalizer integration boundaries

- Preserve the active seven-argument HomsCard checkout RPC and its live supplier-cost validation chain.
- Integrate the server-side classification read/snapshot into the checkout function transaction without changing payment amounts, wallet debit, FX, supplier SKU, cost validation, idempotency, or dispatch behavior.
- Keep the supplier finalizer and completed-order finance trigger behavior intact. The CLUB award call must be a separate, idempotent post-finalization action after finance and fulfillment evidence are valid, and must not suppress or replace existing finance posting.
- Ensure all trusted automatic supplier checkout paths (including future suppliers) set the same immutable snapshot; manual-only workflows must never be able to set automatic classification through client input.
- Keep the legacy loyalty award trigger disabled or formally retire it in the same separately approved cutover before enabling the new award trigger. Prove one order cannot create both legacy and CLUB awards.
- Do not use current catalog price, current FX, aggregate supplier balance, customer refund, or ShamCash deposit webhook as historical cost/payment/refund evidence.

## 7. Rollback and staged release

1. **Preparation:** add fields with fail-closed defaults and constraints; no points award trigger enabled. Verify product/order client write ACLs remain denied.
2. **Backfill:** classify only rows that pass the trusted mapping/route/SKU checks. Persist a report of automatic/manual/review-required counts and product IDs.
3. **Checkout rollout:** deploy the trusted checkout code that writes immutable snapshots. Keep CLUB earning disabled. Run shadow eligibility checks and compare expected counts.
4. **Award rollout:** only after schema/RPC, refund evidence, supplier evidence, finance compatibility, legacy exclusivity, and full regression gates pass; enable award through a separately approved release.
5. **Rollback:** disable only the new CLUB award trigger/RPC entry point; retain classification fields and immutable historical snapshots. Never delete ledger events or rewrite old orders. Do not roll back by re-enabling legacy points.

## 8. Required tests before proposing production DDL

- Every eligible existing product mapping is uniquely preferred, active, execution-enabled, and has supplier SKU.
- Duplicate, inactive, disabled, missing, or ambiguous mappings remain `review_required`.
- Client cannot submit or directly update classification; trusted checkout derives it from product state.
- Order snapshot immutable after checkout even when product classification changes.
- Future/unknown category + approved automatic supplier remains eligible.
- `manual_only`, `review_required`, NULL, and unknown values fail closed inside the core award RPC even with valid supplier evidence.
- Hidden HomsCard wallet products remain non-customer-visible; eligibility is not inferred from visibility alone.
- Historical orders receive no retroactive award.
- Existing wallet debit, payment intent, HomsCard supplier prep, cost validation, finalizer, finance trigger, refund index, notifications, and referrals remain unchanged.
- Legacy trigger exclusivity and no dual award.
- Migration runs against a disposable copy of the exact captured production definitions and has a reviewed rollback plan.

## 9. Explicit non-goals and current status

This document does not implement a production migration, alter a production function, grant, trigger, product, order, wallet, price, or supplier configuration. It does not activate points or coupons. Completed-order refund settlement ingestion and order-linked HomsCard supplier-credit evidence remain separate unresolved blockers. Legacy manual subsystem removal is deferred until the BARAN CLUB work is finished, as previously directed.

The design is intentionally conservative: no production changes until the migration is reconstructed from the exact deployed function definitions and migration history, the above tests pass, and the production cutover is separately approved.


## 10. Disposable migration and rollback rehearsal

A separate SQL rehearsal, `tests/baran-club/sql/catalog-provenance-migration-rehearsal.integration.sql`, was added to the PostgreSQL CI workflow. It uses TEMP tables only and does not alter the production-shaped public tables.

The synthetic cohort includes 54 fixed, 1 variable, and 3 wallet HomsCard products. Following the live purchase-route audit, the rehearsal now models 53 route-allowed rows and five product-control-blocked rows (two fixed Jawaker products and three wallet products). It requires exactly 53 to backfill as `automatic_supplier`; the five currently blocked rows remain `review_required`. Storefront visibility is deliberately not used as a gate. Additional negative fixtures verify that missing mappings, missing SKU, genuinely duplicate preferred active mappings, inactive supplier, and disabled supplier route remain `review_required`. An explicitly retired manual fixture remains `manual_only`.

The rehearsal also verifies historical orders retain the fail-closed `review_required` default, a newly created order keeps its order-time snapshot after later catalog classification changes, and rollback disables only the new award entry point without rewriting the snapshot. This is a migration-policy rehearsal with synthetic data aligned to the latest read-only live route counts, not a production schema migration or a guarantee that any live row will pass the migration-time recheck.


## 11. Immutable snapshot enforcement in the disposable rehearsal

The migration rehearsal was strengthened to install a TEMP-table trigger that rejects any UPDATE changing an existing order's `catalog_fulfillment_class`. The test explicitly attempts to rewrite a newly created order snapshot and requires the exact fail-closed exception; it separately confirms that changing the product's current classification does not rewrite the order snapshot. The rollback rehearsal then confirms the snapshot remains unchanged.

Validation on commit `fd9307a9316d56564aebaf8e1894db0ee21b1823`:
- BARAN CLUB isolated unit tests: success (run #846).
- BARAN CLUB PostgreSQL integration: success (run #836), including all 31 steps; the catalog provenance migration/rollback rehearsal and the new immutable-snapshot mutation rejection both passed.

These results apply only to the isolated branch test harness. They do not prove a production trigger exists or authorize a production migration.


## 12. NULL provenance rejection in the core award engine

The disposable finalizer contract fixture now temporarily relaxes the test-only order column's NOT NULL constraint solely to construct a legacy order with a NULL provenance snapshot. The test gives that order otherwise-valid completed status and supplier fulfillment/cost evidence, then calls the core award function through a test-only SECURITY DEFINER probe that bypasses the normal wrapper. The core engine rejects it with the same fail-closed classification error and creates neither a CLUB earning row nor a realized-profit event.

Validation on code commit `af954d6bc3cfe7d0fdc3ca9eb27ca12960a2e175`:
- BARAN CLUB PostgreSQL integration — run #840, success; all 31 steps completed.
- BARAN CLUB isolated unit tests — run #850, success.

The NULL column relaxation exists only inside the disposable fixture. The proposed production schema remains NOT NULL with a `review_required` default. This test does not alter production.


## 13. Production purchase-route eligibility cross-check — read-only

A second read-only query on 2026-12-20 evaluated the actual `public.baran_homscard_selected_purchase_allows(supplier_sku)` function for every preferred active HomsCard mapping, in addition to checking supplier mapping and SKU completeness.

Results:
- All 58 mapped products have exactly one preferred active HomsCard mapping and a non-empty supplier SKU.
- HomsCard supplier config is active, integration-enabled, execution-enabled, connection status `ready`, with the expected `/order.php` and `/check.php` paths and a configured secret-name reference.
- Store checkout and HomsCard supplier purchase controls are enabled.
- Actual per-SKU purchase-route gate returns allowed for 53 products: 52 `homscard_fixed` and 1 `homscard_variable`.
- Five products are explicitly blocked by product-level purchase controls: two fixed Jawaker Premium products (SKUs 1289 and 1290) and all three hidden wallet products (SKUs 1217, 1218, 1219). Their product rows remain active but `catalog_visible=false`; the route gate is false because the per-product control is disabled/missing.
- No purchase controls were changed and no supplier call was made.

Therefore the previous 58-row TEMP-table rehearsal is only the positive synthetic case. It must not be interpreted as permission to backfill all 58 live products. Under the proposed conservative cutover, the five currently blocked SKUs remain `review_required` unless a separately approved policy review establishes a different trusted classification. The 53 currently route-allowed rows are candidates only; migration-time checks must still verify mapping uniqueness, route status, SKU, and any other required evidence in the same transaction. The function check is a current-state snapshot and can change later.


## 14. Updated rehearsal reflects the five live product-control blocks

The TEMP-table migration rehearsal was updated after the production route audit. It now marks two fixed Jawaker fixtures and all three wallet fixtures as `purchase_allowed=false`, matching the five live per-product control blocks. The migration backfill model must therefore classify 53 of the 58 base catalog fixtures as `automatic_supplier`, keep those five `review_required`, and separately retain the five unsafe mapping/route fixtures as `review_required` plus one explicit `manual_only` fixture. This is a synthetic policy regression, not a change to any live product control.


## 15. Ongoing eligibility for products added or activated after cutover

The CLUB policy is catalog-wide and dynamic, not a one-time list of today's 53 route-allowed SKUs. Any product created later, or an existing product activated later, can become eligible when the trusted server-side catalog workflow verifies all required provenance conditions: approved automatic supplier class, exactly one preferred active supplier mapping, active supplier and mapping, non-empty supplier SKU, enabled supplier execution route, allowed product-level purchase control, non-retired state, and verified order-time cost/fulfillment evidence at award time. Storefront visibility is not an eligibility condition.

New or reactivated products default to `review_required`. A server-owned eligibility refresh must run after product activation and after changes to supplier mapping, route configuration, or product purchase controls. It can promote a product to `automatic_supplier` only when all checks pass; any missing, conflicting, blocked, or unknown state remains `review_required`. No client-supplied classification or static SKU/category allowlist is trusted. The checkout transaction snapshots the approved class onto the order, and the core award function independently requires that immutable order snapshot plus completed fulfillment, reliable cost, and positive realized profit.

The TEMP-table rehearsal now tests this future lifecycle: a newly inserted inactive product stays `review_required`; after adding a valid HomsCard mapping and activating it, the server-owned refresh classifies it `automatic_supplier`. The rehearsal asserts 53 currently route-allowed baseline fixtures plus one future activated fixture, while preserving the five currently purchase-blocked products and the unsafe negative fixtures as review-only. This is a policy test only; no production trigger, RPC, catalog state, or purchase control was changed.

Implementation requirement before production: wire the trusted refresh into the actual catalog create/update/activation and supplier-mapping/control-change paths, and add an integration test proving those events update classification atomically. Until that is implemented and reviewed, newly added/activated products must remain review-required rather than being assumed eligible.


## 16. Event-driven refresh rehearsal

The disposable PostgreSQL rehearsal now attaches event triggers to its TEMP product, supplier-mapping, and supplier-readiness tables. Product activation, changes to the product-level purchase permission, supplier mapping insert/update/delete, and supplier active/automatic-route changes invoke the server-owned refresh automatically. The future-product test no longer calls the refresh function manually after activation; it asserts that activation itself promotes the product. It also verifies that disabling the product purchase control or supplier route demotes the product back to `review_required`.

This is stronger evidence for the intended event-driven contract, but it remains a TEMP-table model. Production wiring still requires carefully scoped triggers or trusted RPC calls on the real catalog and supplier-control paths, with the live HomsCard selected-purchase gate checked in the same transaction. The new production mechanism must not change current purchase-control values, supplier dispatch, pricing, or wallet behavior. Until those production hooks are separately reviewed and tested, the new/changed product remains `review_required`.


## 17. Checkout fail-closed regression for review-required products

The disposable reproduction of the captured seven-argument production HomsCard checkout was extended to include the third provenance state, `review_required`, alongside `automatic_supplier` and `manual_only`. It now attempts a checkout for a product with an otherwise valid HomsCard supplier mapping and verified live supplier unit cost while its classification is `review_required`. The checkout must reject before creating an order, wallet debit, or payment intent. The fixture then restores the approved automatic state and continues the existing USD/SYP and coupon checkout scenarios.

This closes a test gap in the checkout reproduction: both explicit manual-only and unreviewed/new catalog products are required to fail closed, not merely products marked manual-only. This remains a disposable reproduction, not the live production checkout implementation or a production migration. The production catalog still has no trusted provenance classification/snapshot fields, and the proposed migration must establish a `review_required` default for newly inserted rows before any automatic eligibility is assigned.

## 18. Actual catalog write-path inventory — read-only code audit

A read-only source audit of the current `baran-admin` Edge Function and HomsCard catalog-sync worker identified the concrete write entry points that a future trusted provenance refresh must cover:

1. `product_save`: creates a product or updates its category, price, active state, and other catalog fields.
2. `product_bulk_save`: creates products in batches; new rows may be active immediately.
3. `product_status`: activates or deactivates an existing product.
4. `supplier_product_save`: upserts the supplier/product mapping, supplier SKU, cost, currency, and preferred flag.
5. HomsCard connector has several distinct paths that must not be conflated:
   - `quick_intake` is read-only assessment: it stores audit evidence only and explicitly does not change mappings, purchase controls, orders, supplier dispatch, or wallet balances.
   - `prepare_link` is a real catalog write path. For an existing mapped product it may update product fields (including `is_active`, `catalog_visible`, and `catalog_group`), update supplier cost/input schema, and enable the product-level purchase control after its checks. For a new SKU it may insert a local `products` row, insert a preferred `supplier_products` mapping, and enable purchase control when its single-Player-ID contract passes. This path can therefore create and activate products.
   - `set_product_purchase` disables the product purchase control and hides locally mapped products; it does not itself change supplier mapping.
   - `catalog_snapshot` and monitor/audit actions update supplier cache or audit evidence, not the local product/mapping catalogue.
6. Generic admin actions `product_save`, `product_bulk_save`, `product_status`, and `supplier_product_save` remain separate direct write paths.

The current admin and connector handlers use the service-role client to write these tables directly. They do not yet call a BARAN CLUB provenance refresh RPC, and the live schema has no provenance columns or refresh function. Therefore the TEMP-table event-trigger rehearsal proves the desired state machine only; it does not prove that the real admin and HomsCard connector write paths trigger it today.

Required production integration, once the migration history is reconciled and a reviewed migration is authorized:
- New product rows must be initialized as `review_required`, including bulk-created rows, even if `is_active=true`.
- After `product_save`, `product_bulk_save`, and `product_status`, a trusted server-side database function must evaluate the changed product using the actual supplier mapping, supplier readiness, selected-purchase route gate, product-level purchase control, retirement/manual flags, and SKU completeness. It must not trust a client-provided classification.
- After `supplier_product_save`, refresh the affected product and reconcile any product whose preferred mapping actually changed under the database's mapping constraints; do not assume all supplier mappings are globally displaced. Enforce exactly one preferred active mapping before promotion.
- Catalog-sync cache updates and mapped-cost refreshes must not promote a product solely because a supplier item appeared or its price changed. They may request a re-evaluation only after the mapping and purchase-control state are transactionally checked.
- The refresh and product/mapping mutation must be atomic, or the refresh must fail closed until a retryable reconciliation job completes. A failed refresh must never leave a new/changed product implicitly eligible.
- Checkout must independently re-check the trusted classification and write the immutable order-time snapshot in the same transaction. The core award function continues to require that snapshot; a current product flag alone is insufficient.

Required tests before production:
- Exercise all five write paths above, including bulk insert, reactivation, deactivation, mapping replacement, preferred-flag collision, supplier route disablement, and product-control disablement.
- Prove that a new active product stays review-required until all gates pass, then becomes automatic only through the trusted server path.
- Prove that an upsert which changes the preferred mapping refreshes both the new target and the displaced former target.
- Prove rollback/refresh failure leaves the product review-required and creates no eligible order snapshot.
- Prove the catalog sync worker cannot directly promote products and does not change order snapshots.
- Prove no wallet debit, order creation, supplier dispatch, price mutation, or customer-facing product visibility change is caused by provenance refresh.

This audit was source inspection only. No admin Edge Function, SQL migration, production catalog row, supplier mapping, purchase control, or deployment was changed.

### Correction to the initial write-path inventory

The HomsCard connector is not merely a cache synchronizer. Its `prepare_link` path can create a local product and supplier mapping or reactivate/update an existing mapped product, and can enable a product purchase control. Any production provenance design must integrate this path as well as the generic admin actions. The prior wording that the connector does not create/activate local products or mappings is superseded by this correction.

## 19. Source-level regression coverage for all discovered write paths

Added `tests/baran-club/catalog-provenance-write-paths.test.js`, included automatically by the existing `node --test tests/baran-club/*.test.js` workflow. It asserts:
- Admin bulk product creation, single product create/update, activation/deactivation, and supplier mapping upsert remain explicitly inventoried.
- These generic admin actions do not accept a client-supplied provenance classification.
- HomsCard `quick_intake` remains read-only with respect to local products and supplier mappings.
- HomsCard `prepare_link` is recognized as a real product/mapping create/update and purchase-control path.
- HomsCard `set_product_purchase` is separately covered as a purchase-control and storefront-visibility mutation.

These are source-shape regression tests, not proof that the real handlers are already integrated with a trusted provenance refresh. That production integration remains absent until a reviewed migration and server-side function are designed, tested, and explicitly authorized.

## 20. `prepare_link` write atomicity audit — follow-up finding

A deeper read of the exact `baran-homscard-connector` source shows that provenance refresh is not the only integration gap. `prepare_link` currently performs several independent PostgREST operations; they are not one database transaction.

### Existing-mapping branch

The current sequence is:
1. Update the local `products` row (pricing, category, activation, visibility, catalog group).
2. Update the existing `supplier_products` row (verified cost, USD currency, input schema).
3. Enable the product-level purchase control.
4. Read the selected-purchase gate and return the status.

Failure compensation is best-effort rather than atomic:
- If step 2 fails, the handler attempts to restore the product row, but does not check whether that compensating update succeeded.
- If step 3 fails, the handler attempts to restore the product row, but the already-updated supplier mapping is not restored.
- A failure at the final selected-purchase read can still return a response where the local product and product-level control have been updated; the global purchase gates may keep actual checkout blocked.

### New-product branch

The current sequence is:
1. Insert the local product (possibly active/visible when the Player ID checks pass).
2. Insert the preferred supplier mapping.
3. Enable the product-level purchase control.
4. Read the selected-purchase gate.

The handler attempts compensating deletes when mapping/control creation fails, but these are separate requests, and a failed compensation can leave partial state. This is not equivalent to a transaction.

### Required production architecture

Do not solve this by adding another best-effort HTTP call after the existing writes. The durable design should move the coupled mutation into a narrowly scoped database transaction/RPC (or equivalent transactional database trigger contract) that:
- creates/updates the product and mapping together;
- evaluates the supplier route and product controls from authoritative DB state;
- writes `catalog_fulfillment_class` as `automatic_supplier` only after all trusted checks pass, otherwise `review_required`;
- refreshes only the product being created or repaired; it must not demote or rewrite unrelated products' preferred HomsCard mappings;
- updates the product purchase control and provenance classification atomically with the mapping/product change;
- leaves the whole prior state unchanged on any error;
- does not accept a provenance class from the browser or Edge Function caller;
- leaves wallet, orders, supplier dispatch, pricing policy, and master purchase controls untouched.

The same transactional contract must cover the existing-mapping and new-product branches. Generic admin product writes need an equivalent server-owned transaction. Checkout must independently re-check current route eligibility and write the immutable order-time class snapshot in its own transaction. A later catalogue change must not rewrite that order snapshot.

### Validation status

This is a source audit and design correction only. No live Edge Function, migration, database RPC, mapping, purchase control, product, order, wallet, or supplier state was changed. The new source-level regression tests identify the real write paths and their current boundaries; they do not prove transactionality or provenance refresh exists. Keep this gap as a hard pre-production blocker until a disposable PostgreSQL implementation proves rollback across each injected failure point.

## 21. Atomic catalogue write rehearsal added (disposable PostgreSQL)

Added `tests/baran-club/sql/catalog-provenance-atomic-write.integration.sql` and wired it into the BARAN CLUB PostgreSQL workflow.

The rehearsal models the coupled database mutation in one PL/pgSQL function, using TEMP tables only. It injects failures after:
- product create/update;
- supplier mapping upsert scoped to that product;
- purchase-control update;
- provenance refresh.

For each injected failure it snapshots and compares the entire product and mapping state, requiring exact rollback. The success path checks that a new product starts as `review_required`, is promoted only after the trusted mapping/route/cost/control checks, and that other products' HomsCard mappings and eligibility remain unchanged. It also checks existing-product repair scope, route-disable demotion, manual-only non-promotion, and historical order snapshot independence.

This is deliberately a transactional contract rehearsal, not yet a production implementation or an exact execution of the Edge Function handlers. The current `prepare_link` handler still performs independent PostgREST calls. Before any live cutover, the transaction must be implemented as a narrowly scoped server-only database operation and the Edge Function must delegate to it; the four generic admin write actions need the same trusted transaction boundary. Checkout must continue to re-check eligibility and persist its immutable order snapshot in its own transaction.

The first rehearsal version contained an over-broad model of preferred-mapping displacement; it was corrected after re-reading the actual `prepare_link` handler. HomsCard mapping writes are scoped to the selected product, so the rehearsal now asserts that unrelated products' mappings and classes are untouched. The initial corrected syntax version passed PostgreSQL, but that is not the final test version; see section 23 for the updated scoped test and its pending CI.

## 22. Atomic write rehearsal — correction and successful PostgreSQL run

The first CI execution of the new atomic-write rehearsal failed before reaching its assertions because a declaration line break had been inserted as a literal `\\n` in the PL/pgSQL source. This was a test-file syntax defect, not a transaction-behavior failure. The declaration was corrected, and the fixture was improved so `new-c` does not exist before the test: each injected failure now exercises rollback of an actual product INSERT, mapping write, purchase-control update, and provenance refresh.

On code commit `0f0717787b3178472815608a8877d2bf58793f28`, the BARAN CLUB PostgreSQL integration workflow completed successfully. The final job had 35 successful steps and no failed steps, including:
- all prior ledger, reward, checkout, finalizer, refund, and concurrency checks;
- legacy loyalty exclusivity gate;
- catalog provenance migration/rollback rehearsal;
- the new atomic catalogue/supplier-link mutation rollback rehearsal.

The isolated unit-test workflow and Master Engineering Control also completed successfully on this code commit. Release safety, CodeQL, HomsCard live-cost integration, and admin browser checks were still running at the time of this note and must be checked separately before describing the full gate set as green.

This confirms only the disposable PostgreSQL contract rehearsal. It does not mean the production Edge Function handlers have been converted to a transaction, and it does not authorize or perform a production migration, deploy, purchase, or supplier action.

## 23. Scope correction after re-reading the live HomsCard connector

A final source re-check of `supabase/functions/baran-homscard-connector/index.ts` showed that `prepare_link` updates the one selected product and its one selected HomsCard mapping. It does **not** globally displace other products' preferred mappings. The previous rehearsal model that demoted all other products for the same supplier was therefore too broad and has been removed.

The rehearsal now checks:
- a genuinely new product INSERT is rolled back at every injected failure point;
- the new product's mapping, product-level purchase control, and provenance classification roll back together;
- creating a new SKU leaves the existing `old-a` and `old-b` products, their preferred HomsCard mappings, and their automatic classifications untouched;
- repairing an existing product updates only that product's mapping and leaves the other product unchanged;
- route-disable demotion, manual-only protection, and immutable historical order snapshot remain covered.

Updated SQL test commit: `2b38d41c1ca916652f839968f50a165e8a11d2f1`. Its PostgreSQL CI must pass before this revised test is considered validated. The earlier successful run on `0f07177` applies to the earlier, broader model only and must not be used as evidence for this corrected scope.

## 24. Purchase-disable provenance transaction coverage

The atomic-write rehearsal now also models the HomsCard connector's `set_product_purchase` disable path. This path first disables the product-level purchase control and then hides the locally mapped product; in the live handler these are separate database requests, and it currently has no BARAN CLUB provenance refresh.

The disposable test adds `catalog_visible` and an `atomic_set_purchase` transaction model. It injects a failure immediately after the control is disabled and asserts that both product state and supplier mapping state roll back. The successful path requires all three outcomes together: purchase disabled, storefront visibility false, and provenance demoted to `review_required`. It then re-prepares through the trusted link path to ensure the positive path remains covered.

This does not change the live handler. Before production cutover, the disable action must be moved into the same server-owned transaction as the purchase-control and visibility changes, with provenance demotion committed atomically. No live purchase control or storefront visibility was changed by this work.


## 24. Visual/mobile acceptance review — 2026-12-20

Release Safety run `50637296172` on commit `2fe05afe6a9de17beb06737adb8cd2eb48275e42` completed successfully. The public mobile smoke test passed (HTTP 200, 390x844 viewport); no horizontal overflow, no broken images, zero axe violations, and no page errors. Public storefront responsive/accessibility tests passed (mobile and desktop). All 24 admin panels were inspected in isolated Chromium; authenticated live-admin inspection was skipped because no protected session was configured. This is not authenticated admin acceptance.

The visual comparison used the successful main baseline at commit `970eb6b0b1e7085a0946ad3dd94f13d939134fea`: 24 baseline and 24 current screenshots compared, no missing screenshots, no invalid PNGs, and three screenshots with pixel differences (331,532 changed pixels total). The differences were manually inspected:

- `loyalty.png`: the large intentional change is the legacy BARAN CLUB administration panel being replaced by the explicit safe-disabled notice for the retired legacy loyalty system while the new BARAN CLUB remains in preparation. This removes old points-editing/member/coupon controls from the prototype route; it does not activate the new loyalty system or wire production data. Keep this as an intentional safety change, not an unexplained visual regression.
- `recovery.png`: 1,016 changed pixels; visual inspection shows the same recovery screen and controls, with a small icon/rendering difference only.
- `security.png`: 5,827 changed pixels; visual inspection shows the same security/deposit screen and controls, with minor sticky bottom-navigation positioning/rendering differences only.

The remaining 21 panels are pixel-identical to the selected main baseline. This is a review record, not a blanket claim that all 24 screenshots are identical. The visual artifact is retained as workflow evidence. No production changes, live admin session, purchase, supplier call, wallet/order mutation, migration, or deployment were performed by this review.
