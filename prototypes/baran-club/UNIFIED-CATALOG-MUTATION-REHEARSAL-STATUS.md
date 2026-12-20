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

The combined model closes the narrow gap of exercising JWT identity, a single atomic create/link path, basic three-scope eligibility checks, audit/receipt, rollback, replay, and a simplified price floor in one disposable function. It does **not** make the catalog mutation RPC implementation-ready and does not satisfy all section 20 acceptance cases.

Keep PR #775 Draft/open. Do not deploy migrations/RPCs, change grants, or switch `baran-admin` / `baran-homscard-connector` handlers based on this fixture. The remaining section 20 cases must be implemented and tested before any implementation-ready claim; production cutover still requires separate schema-diff review and explicit owner approval.

No production schema, data, function, grant, trigger, handler, price, order, wallet, supplier state, or live purchase path was changed.
