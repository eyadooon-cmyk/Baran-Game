# Unified catalog mutation rehearsal — implementation status

Date: 2026-12-20

## Verified on the current fixture

The disposable PostgreSQL test `tests/baran-club/sql/catalog-mutation-jwt-atomic.integration.sql` now combines several previously separate concerns in one SECURITY DEFINER model function:

- actor identity comes from the simulated `auth.uid()`; a non-admin JWT is rejected;
- the function serializes actor/request retries with a transaction advisory lock before receipt lookup;
- identical request payloads replay the stored result; changed payloads under the same request key are rejected;
- the model creates one product, one preferred HomsCard mapping, one product-scope control, and checks store + supplier + product control scopes and supplier readiness before assigning server-computed `automatic_supplier`;
- actor-bound control event, audit event, and request receipt are written;
- injected exceptions after product, mapping, control, provenance, audit, and receipt are checked against before/after snapshots;
- authenticated can execute the function but cannot directly access the protected model tables; anon and service_role cannot execute it;
- the disposable price-floor trigger preserves the existing price against a later decrease.

Initial unified-fixture validation on commit `b823fa2e741cd388962f52a1339e052d4cab7e7b` completed all seven workflows successfully. The later status-guard assertion briefly failed because the test expected a phrase split by Markdown emphasis; the assertion was narrowed to the durable term `implementation-ready`. The corrected current PR head `0024d870912e5e4b1efc9689e0fe4394341cd91d` then completed all seven required workflows successfully: isolated unit tests, Master Engineering Control, HomsCard live-cost PostgreSQL integration, admin prototype browser tests, BARAN CLUB PostgreSQL integration, Release Safety, and CodeQL. The combined fixture itself remains the same first-pass create/link model described above.

## What this does not prove yet

This is a combined **first-pass model**, not completion of the full acceptance contract in section 20 of `BARAN-CATALOG-MUTATION-RPC-CONTRACT.md`.

The fixture currently models a new-product + new-mapping path only. It does not yet model or prove:

1. locking/revalidating an existing product, mapping, and supplier row for repair/update;
2. the exact production purchase-control event schema and all three control rows being locked in deterministic order (the model writes a product-scope event; store and supplier scopes are checked but not mutated);
3. product visibility-only changes, activation/deactivation, selected-SKU disable, or supplier-route disable/demotion;
4. `manual_only`, unsupported currency, missing/ambiguous mapping, multiple preferred mappings, and competing product-code/SKU uniqueness races within this combined function;
5. the actual production insert, mapping-cost sync, telecom 2% markup, and upward-only database price-trigger chain; the fixture has only a simplified product price-floor trigger;
6. preservation of unrelated mappings/products and protected Free Fire/PUBG sentinel rows;
7. full non-interference snapshots for orders, fulfillment, wallets, payment intents, supplier attempts, and dispatch logs;
8. the production handler migration or actual Supabase schema/RLS/function behavior.

The fixture also has a test-only failure-injection parameter and simulated JWT claim; neither is a proposed production RPC interface.

## Safe conclusion

The combined model now exercises JWT identity, atomic create/link and existing preferred-mapping repair, basic three-scope eligibility checks, actor-bound audit/receipt, rollback, replay, conflicting-payload rejection, protected Free Fire/PUBG sentinels, a simplified price floor, and before/after non-interference snapshots for orders, fulfillment, wallets, payment intents, supplier attempts, and dispatch logs across both injected-failure rollback cases and successful create/repair calls. A follow-on operation model also exercises visibility-only hide, independent activation/deactivation, and selected-SKU disable with targeted provenance demotion and unrelated SKU sentinels preserved. It does **not** make the catalog mutation RPC implementation-ready and does not satisfy all section 20 acceptance cases.

The repair path is intentionally narrow: it requires the existing product, one preferred HomsCard mapping, and the same SKU; it updates only that selected mapping and product. Hide, activation, SKU-disable, and supplier-route disable/demotion are isolated model operations; exact production control-event schema, all price-trigger paths, and other section 20 acceptance cases remain outstanding. The financial/shipping tables are disposable sentinels, not copies of production records, and prove only that this fixture invocation does not modify those modeled tables.

Keep PR #775 Draft/open. Do not deploy migrations/RPCs, change grants, or switch `baran-admin` / `baran-homscard-connector` handlers based on this fixture. The remaining section 20 cases must be implemented and tested before any implementation-ready claim; production cutover still requires separate schema-diff review and explicit owner approval.

No production schema, data, function, grant, trigger, handler, price, order, wallet, supplier state, or live purchase path was changed.


## Previously verified head before non-interference extension — 2026-12-20

Previously verified PR head: `5e8fd7f75203589886ce7b52ae1db78da872649c` (the subsequent non-interference extension is a newer commit and must pass CI independently).

All seven required workflows completed successfully on this exact head:
- BARAN CLUB isolated unit tests — run `50649673045`
- BARAN master engineering control — run `50649673042`
- HomsCard live-cost PostgreSQL integration — run `50649673039`
- BARAN CLUB admin prototype browser tests — run `50649673018`
- CodeQL security analysis — run `50649673074`
- Release safety gates — run `50649673046`
- BARAN CLUB PostgreSQL integration — run `50649673023`

The mobile job completed public storefront responsive/accessibility checks and isolated inspection of all 24 admin panels. Authenticated live-admin inspection was skipped because no protected admin session was configured. PR #775 remains Draft/open/unmerged. This evidence does not authorize production cutover.


## Operation-separation extension — pending CI

The unified disposable function now accepts four additional operations:
- `hide`: changes only product visibility; it leaves activation, purchase control, and provenance unchanged.
- `set_active`: changes only the active flag; visibility, purchase control, and provenance remain unchanged.
- `disable_sku`: disables only the selected product/SKU control, records an actor-bound control event, and demotes only products mapped to that supplier SKU to `review_required`; unrelated Free Fire/PUBG SKU controls are asserted unchanged.

The fixture asserts audit and receipt creation for each operation. The supplier-route operation uses an isolated second supplier and two mapped products, closes its supplier control, demotes both mapped products to `review_required`, and preserves unrelated HomsCard Free Fire/PUBG controls and provenance. Financial/shipping sentinel snapshots are also compared across this route-disable operation. This is a model of the intended separation, not evidence that production handlers have been migrated. Validation for the SQL and static-contract changes is recorded below.


## Supplier-route disable extension — verified 2026-12-20

The unified disposable JWT-bound mutation model now also accepts `disable_supplier_route`. The test uses a separate synthetic supplier (not the live HomsCard supplier) with two mapped products and verifies that the operation:

- locks the supplier, its mappings, and affected products;
- disables the supplier's automatic route and supplier-scope purchase control;
- demotes every product mapped to that supplier to `review_required`;
- writes one supplier control event, per-product audit events, and one idempotency receipt;
- leaves unrelated HomsCard Free Fire/PUBG product provenance and SKU controls unchanged;
- leaves the modeled orders, fulfillment, wallets, payment intents, supplier attempts, and dispatch logs byte-for-byte equivalent in the before/after JSON snapshots.

Validation evidence:
- SQL integration commit `bc4181ea31f3b2a16ce4d308d3414c754e4cf248`: BARAN CLUB PostgreSQL integration run `50651664915` completed successfully; all 43 steps passed, including the unified JWT-bound atomic mutation fixture.
- Static contract commit `bcd36d318a235516eb2c553a026fc306f4cb9bd1`: isolated unit tests run `50651670110` completed successfully.
- The full seven-workflow validation on the preceding code head `9ab6f7e58d8608e13b044067330fc189e0fda5d9` had already passed. The intervening code changes are limited to the disposable SQL rehearsal and its static assertions; the final PR-head commit `a90409910ad8c876e6edd567e5ecfecf5aff23c2` updates documentation only.

This remains a disposable contract model. It does not prove production RPC, production purchase-control event schema, handler migration, or production supplier-route behavior. PR #775 remains Draft/open/unmerged; no production state was changed.


## Three-scope locking and verified-cost rejection — validation pending

The unified disposable mutation function now applies the same deterministic control-lock sequence to both create and repair:
1. selected product (for repair), then selected mapping;
2. HomsCard supplier row;
3. store/checkout, supplier/HomsCard, and product/SKU controls ordered by `scope, scope_key`.

It requires all three control rows to exist and refuses to promote provenance if the store or supplier gate is disabled. Missing/blank/non-positive verified cost is rejected before writes; an explicitly supplied currency other than USD is rejected. Blank cost parsing is normalized to NULL rather than throwing an unclassified cast error.

This extends the SQL model only. The static assertions and PostgreSQL integration must pass on the resulting head before this increment is considered verified. The model still does not establish a production RPC or prove production handler migration.
