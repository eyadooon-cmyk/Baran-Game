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

The unified fixture is substantially broader than the original create-only model, but it is still a **disposable contract model**, not an implementation-ready production RPC.

Verified in the combined fixture or its focused companion tests:
1. create and repair of a preferred HomsCard mapping, with product/mapping/supplier locks;
2. deterministic locking of all three purchase-control rows for create/repair: `store/checkout`, `supplier/homscard`, and `product/<SKU>`;
3. fail-closed rejection of missing/blank/non-positive cost, explicitly unsupported currency, missing preferred mapping, and multiple preferred mappings;
4. manual-only protection, independent hide and activation operations, selected-SKU disable, and supplier-route disable/demotion;
5. exact production-shaped purchase-control event columns, with a test-only request correlation sidecar rather than inventing production columns;
6. actor-bound audit and idempotency receipts, rollback injection, same-key replay, and payload-conflict rejection;
7. unrelated Free Fire/PUBG sentinels and modeled financial/shipping surfaces preserved;
8. separate focused fixtures for product-code/SKU/preferred-mapping uniqueness races and product-row activation/purchase-disable serialization.

Still outstanding:
1. the combined model accepts cost/currency as test input fields; it does not yet resolve them from a server-owned, independently verified HomsCard cost-evidence source. Production must never trust client-supplied cost, currency, supplier readiness, or provenance;
2. actual production insert pricing, mapping-cost sync, telecom 2% markup, and all existing upward-only price-trigger paths are not reproduced end-to-end in this combined fixture;
3. a single concurrency test that locks/rechecks the product, mapping, supplier, and all three control rows together is still needed; existing focused concurrency fixtures cover narrower cases;
4. the complete production event/audit/receipt implementation, RLS behavior, schema ownership, and Supabase function execution have not been deployed or verified against a candidate production migration;
5. the current Edge Function mutation handlers remain direct/sequential writes. `product_save`, `product_status`, `product_bulk_save`, `supplier_product_save`, `prepare_link`, and purchase-disable cutover is not implemented;
6. actual production catalog backfill, provenance snapshots, trusted product activation/review workflow, and rollback rehearsal against a versioned candidate migration remain outstanding.

The fixture also has a test-only failure-injection parameter and simulated JWT claim; neither is a proposed production RPC interface. Its financial/shipping rows are disposable sentinels, not production data.

## Safe conclusion

The combined model now tests JWT identity, atomic create/link and existing preferred-mapping repair, all three control-row locks in deterministic order, fail-closed cost/currency/mapping validation, exact purchase-control event columns, audit/receipt, rollback, replay, conflicting-payload rejection, protected Free Fire/PUBG sentinels, a simplified price floor, and before/after non-interference snapshots for orders, fulfillment, wallets, payment intents, supplier attempts, and dispatch logs. It also exercises hide, activation/deactivation, selected-SKU disable, and supplier-route disable/demotion.

This is strong test-contract progress, **not permission to implement or deploy the production RPC**. Keep PR #775 Draft/open. Do not deploy migrations/RPCs, change grants, or switch `baran-admin` / `baran-homscard-connector` handlers based on this fixture. Production cutover still requires a trusted cost-evidence design, full trigger/concurrency rehearsal, separate schema-diff review, handler migration plan, and explicit owner approval.

No production schema, data, function, grant, trigger, handler, price, order, wallet, supplier state, or live purchase path was changed.

## Latest validation — 2026-12-20

Validated PR head: `14d5e9be219b62406cacd3ed0854a5fafa3c9894`.

Completed successfully:
- BARAN CLUB isolated unit tests — run `50652304921`
- BARAN master engineering control — run `50652304920`
- HomsCard live-cost PostgreSQL integration — run `50652304943`
- BARAN CLUB admin prototype browser tests — run `50652304992`
- BARAN CLUB PostgreSQL integration — run `50652304916`
- Release Safety gates, including full regression/syntax and mobile smoke — run `50652304894`

Mobile coverage: public mobile smoke, storefront responsive/accessibility audit, and isolated Chromium inspection of all 24 admin panels passed. Authenticated protected-admin inspection was skipped because no protected admin session was configured. CodeQL run `50652304917` was still pending at the time this report was updated.

PR #775 remains Draft/open/unmerged. The green tests prove only the disposable fixtures and checks described here; they do not authorize production cutover.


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


## Latest validation — HomsCard trusted cost-evidence boundary — 2026-12-20

Validated PR head: `33a3431d9d31be33d62d9855ca6a3b4de3a02755`.

All seven PR workflows completed successfully on this exact head:
- BARAN CLUB isolated unit tests — run `50653332300`
- BARAN master engineering control — run `50653332310`
- HomsCard live-cost PostgreSQL integration — run `50653332330`
- BARAN CLUB admin prototype browser tests — run `50653332283`
- BARAN CLUB PostgreSQL integration, including the trusted HomsCard cost-evidence lifecycle fixture — run `50653332355`
- Release Safety gates, including full regression/syntax and real mobile browser smoke — run `50653332329`
- CodeQL security analysis — run `50653332281`

The new cost-evidence fixture passed its disposable PostgreSQL test. It rejects promotion while a sync is still running, creates immutable evidence only when the exact sync completes successfully, binds evidence to the exact completion timestamp and catalog digest, and rejects failed, stale, mismatched, invalid-cost, unsupported-currency, and unavailable-SKU cases. Mapping-cost changes do not rewrite historical evidence.

Mobile coverage: public storefront responsive/accessibility checks and isolated Chromium inspection of all 24 admin panels passed. Authenticated protected-admin inspection was skipped because no protected admin session was configured.

This remains a disposable contract fixture. It does not create a production evidence table, alter the HomsCard sync worker, or promote production catalog provenance. The production mutation handlers remain unmigrated. PR #775 remains Draft/open/unmerged; no production database, supplier, purchase, wallet, order, or price changes were made.


## Latest validation — immutable HomsCard cost and order snapshot boundary — 2026-12-20

Validated PR head: `b4c2a2ee9e34c3fa6f30187dceb3e6b0dcdc6864`.

All seven PR workflows completed successfully on this exact head:
- BARAN CLUB isolated unit tests — run `50653741538`
- BARAN master engineering control — run `50653741713`
- HomsCard live-cost PostgreSQL integration — run `50653741504`
- BARAN CLUB admin prototype browser tests — run `50653741530`
- BARAN CLUB PostgreSQL integration, including the trusted cost-evidence lifecycle and immutable order-cost snapshot fixture — run `50653741651`
- Release Safety gates, including full regression/syntax and real mobile browser smoke — run `50653741549`
- CodeQL security analysis — run `50653741605`

The cost-evidence PostgreSQL fixture verifies that a failed multi-mapping sync cannot promote evidence for either mapping; a successful completed run creates matching evidence; stale, mismatched, invalid, unavailable, non-finite, and unsupported-currency evidence is rejected; later catalog cost changes do not rewrite the historical order-cost snapshot; and the snapshot rejects direct UPDATE/DELETE attempts through its append-only guard.

Mobile coverage: public mobile smoke, storefront responsive/accessibility checks, and isolated Chromium inspection of all 24 admin panels passed. Authenticated protected-admin inspection was skipped because no protected admin session was configured.

This is still a disposable PostgreSQL contract model, not a production evidence ledger or worker implementation. No production migration, RPC, grant, Edge Function, catalog mapping, supplier request, purchase path, price, order, or wallet was changed. PR #775 remains Draft/open/unmerged.


## Latest validation — HomsCard cost-evidence event-log failure is fail-closed — 2026-12-20

Validated PR head: `86e31590cf44fc3938d7109dc5548e71d132affa`.

All seven PR workflows completed successfully on this exact head:
- BARAN CLUB isolated unit tests — run `50661221763`
- BARAN master engineering control — run `50661221685`
- HomsCard live-cost PostgreSQL integration — run `50661221683`
- BARAN CLUB admin prototype browser tests — run `50661221801`
- BARAN CLUB PostgreSQL integration — run `50661221695`
- Release Safety gates — run `50661221684`
- CodeQL security analysis — run `50661221786`

The PostgreSQL fixture now explicitly covers the production-source nuance that a HomsCard catalog sync can report `status='success'` even when change-event persistence failed. The fixture verifies that `change_events_saved=false` prevents verified cost-evidence creation and leaves the run failed/ineligible, even if the worker's general success flag is true. Evidence is created only when the sync's required success stages, including change-event persistence, are confirmed.

Release Safety completed both full regression/syntax checks and the real mobile browser smoke job. Public mobile smoke and storefront responsive/accessibility audits passed; all 24 admin panels were inspected in isolated Chromium. Authenticated protected-admin inspection was skipped because no protected session was configured.

PR #775 remains Draft/open/unmerged. This is disposable PostgreSQL test evidence and documentation only; it does not modify the production HomsCard sync worker, production schema, catalog mappings, supplier state, prices, orders, wallets, or purchase paths. No production cost evidence is being asserted from sync-run status alone.



## Latest validation — HomsCard five-stage cost-evidence attestations — 2026-12-20

Validated code head: `5061d87f30f190dfaaf10c70061fb24fe9a83126`.

All seven PR workflows completed successfully on this exact head:
- BARAN CLUB isolated unit tests — run `50663055793`
- BARAN master engineering control — run `50663055869`
- HomsCard live-cost PostgreSQL integration — run `50663055815`
- BARAN CLUB admin prototype browser tests — run `50663055749`
- BARAN CLUB PostgreSQL integration — run `50663055905`
- Release Safety gates — run `50663055763` (full regression/syntax and real mobile browser smoke both passed)
- CodeQL security analysis — run `50663055810`

The disposable HomsCard cost-evidence fixture now requires five successful, digest-bound stage attestations before a sync can produce verified cost evidence: supplier catalog validation, cache upsert completion, absent-item reconciliation, mapping-cost evaluation, and change-event persistence. A missing or failed stage blocks promotion. A successful change-event stage with zero rows is valid when there were no catalog changes. A generic sync success flag alone is insufficient.

The PostgreSQL run initially exposed malformed PL/pgSQL dollar-quote delimiters in the new test function. Both the function opening and closing delimiters were corrected; the final PostgreSQL integration run passed. This was a test-fixture correction, not a production worker fix.

Release Safety mobile coverage passed public storefront responsive/accessibility checks and isolated Chromium inspection of all 24 admin panels. Authenticated protected-admin inspection remains skipped because no protected session was configured.

This remains a disposable test model only. No production HomsCard worker, schema, evidence table, catalog mapping, supplier route, purchase flow, price, wallet, order, or refund path was changed. No production cost evidence is being asserted. PR #775 remains Draft/open/unmerged; do not merge or activate CLUB from these test results.



## Latest validation — append-only HomsCard stage attestations — 2026-12-20

Validated code head: `aefbb0fbab112c6a3b1dc76142851a92fc7712b0`.

All seven PR workflows completed successfully on this exact head:
- BARAN CLUB PostgreSQL integration — run `50663354696` (push duplicate: `50663347136`)
- BARAN CLUB isolated unit tests — run `50663352002` (push duplicate: `50663347225`)
- BARAN master engineering control — run `50663351960`
- HomsCard live-cost PostgreSQL integration — run `50663352005`
- BARAN CLUB admin prototype browser tests — run `50663352051`
- Release Safety gates — run `50663351951`
- CodeQL security analysis — run `50663351956`

The PostgreSQL fixture now also makes the five digest-bound sync-stage attestations append-only. It explicitly attempts both UPDATE and DELETE against a successful stage attestation; both operations are rejected and all five records remain present. The full integration workflow passed with these assertions.

Release Safety passed full regression/syntax checks and the real mobile browser smoke. Public storefront responsive/accessibility checks and isolated Chromium inspection of all 24 admin panels passed. Authenticated protected-admin inspection was skipped because no protected session was configured.

This is disposable PostgreSQL test coverage only. No production HomsCard worker, schema, evidence table, mapping, supplier route, purchase flow, price, wallet, order, or refund path was changed. PR #775 remains Draft/open/unmerged; these results do not authorize production cutover.



## Latest validation — atomic HomsCard promotion and two-session concurrency — 2026-12-20

Validated code head: `d72fc503fdd9648363faa20bba0330f3d55940fb`.

All seven PR workflows completed successfully on this exact head:
- BARAN CLUB PostgreSQL integration — run `50664169563`
- BARAN CLUB isolated unit tests — run `50664169587`
- BARAN master engineering control — run `50664169592`
- HomsCard live-cost PostgreSQL integration — run `50664169577`
- BARAN CLUB admin prototype browser tests — run `50664169634`
- Release Safety gates — run `50664169572` (full regression/syntax and real mobile browser smoke both passed)
- CodeQL security analysis — run `50664169596`

The disposable atomic-promotion PostgreSQL fixture passed its injected rollback cases, complete multi-chunk promotion, explicit zero-change run, digest/stage/chunk validation, stale or disabled supplier and mapping-conflict guards, idempotent replay, and protected-commerce non-interference assertions.

A separate real two-session PostgreSQL race test also passed. Two concurrent sessions attempted to promote the same run and digest; the assertions confirmed one complete cache/mapping/event/evidence result and one finalization receipt, with a conflicting digest rejected. The shell variable expansion in the race runner was corrected before this successful run.

Release Safety completed both required jobs: full regression/syntax checks and the real mobile browser smoke test. Both passed.

These are disposable PostgreSQL contract-model tests, not the production HomsCard worker, schema, or finalizer. They do not prove a production cutover is implemented. No production migration, RPC, grant, Edge Function, catalog mapping, supplier state, price, order, wallet, refund, or purchase path was changed. PR #775 remains Draft/open/unmerged; do not merge or activate CLUB from these results.


## Latest validation — documentation-head CI confirmation — 2026-12-20

Validated PR head: `9734520d7c9631932eaaf0280070eefb1b2deafc` (documentation-only commit after the atomic promotion and two-session concurrency code head `d72fc503fdd9648363faa20bba0330f3d55940fb`).

All seven PR workflows completed successfully on the exact documentation head:
- CodeQL security analysis — run `50664514415`
- BARAN CLUB admin prototype browser tests — run `50664514419`
- BARAN CLUB isolated unit tests — run `50664514418`
- BARAN CLUB PostgreSQL integration — run `50664514450`
- Release Safety gates — run `50664514421`
- HomsCard live-cost PostgreSQL integration — run `50664514603`
- BARAN master engineering control — run `50664514425`

The PR commit check suite also reported 10/10 completed checks successful, including Cloudflare Pages, disposable PostgreSQL live-cost checkout tests, real mobile browser smoke, full regression/syntax, and the listed security and prototype checks.

This confirms the documentation-only head did not break the existing test suite. It does not extend the atomic-promotion or concurrency fixture beyond the code head `d72fc503...`; those behavioral tests passed on that exact code head as recorded above. PR #775 remains Draft/open/unmerged. No production schema, data, worker, grant, RPC, trigger, supplier state, price, order, wallet, refund, or purchase path was changed.


## Latest validation — unified mutation concurrency extension — 2026-12-20

Validated PR head: `6e59375a54f292902cb459332413a6698f6e4c6e`.

All seven distinct required PR workflows completed successfully on this exact head:
- BARAN CLUB PostgreSQL integration, including the new concurrent unified JWT-bound catalog mutation test — run `50664958738`
- BARAN CLUB isolated unit tests — run `50664958733`
- BARAN master engineering control — run `50664958691`
- HomsCard live-cost PostgreSQL integration — run `50664958696`
- BARAN CLUB admin prototype browser tests — run `50664958791`
- Release Safety gates — run `50664958750` (full regression/syntax and real mobile browser smoke both passed)
- CodeQL security analysis — run `50664958703`

The PostgreSQL integration run also completed successfully on run `50664954620`; its dedicated step `Verify concurrent unified JWT-bound catalog mutations serialize across shared control locks` passed. The test uses two authenticated PostgreSQL sessions attempting distinct catalog mutations while a third session holds the shared checkout-control lock. It verifies both callers serialize through the shared lock and that the resulting product, HomsCard mapping, product control, receipts, audit events, positive price floor, and store/supplier controls remain consistent. Free Fire and PUBG automatic-supplier fulfillment sentinels remain unchanged.

This remains a disposable PostgreSQL contract fixture, not a production RPC or handler cutover. PR #775 remains Draft/open/unmerged. No production schema, data, grant, RPC, Edge Function, supplier state, price, order, wallet, refund, or purchase path was changed.
