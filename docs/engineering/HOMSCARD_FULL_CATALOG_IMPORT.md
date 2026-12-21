# HomsCard Full Catalog Import Architecture

## Product decision

HomsCard is BARAN's single catalog source of truth. Import every valid supplier catalog item regardless of supplier category or historical policy. BARAN administrators decide later which products to stop, hide, or disable. No legacy category exclusion list is permitted in the import pipeline.

## Required lifecycle

1. **Fetch**: obtain a complete, validated HomsCard bulk catalog snapshot. Keep the existing incomplete-snapshot protections. Do not mark omitted items deleted from one snapshot.
2. **Stage/import**: upsert every valid supplier item into the supplier catalog cache using the supplier's exact stable SKU. Preserve raw supplier semantics in bounded normalized JSON; never invent product equivalence or substitute SKUs.
3. **Local identity**: create or reconcile one local product identity per supplier SKU, using a deterministic supplier-scoped product code and a database uniqueness guarantee. Repeated syncs must be idempotent. Existing local products and mappings must be preserved; do not create duplicates.
4. **Classification**: classify from supplier category, product_type, name, params, qty_values, and other supplied metadata. Preserve original supplier category/type alongside BARAN's normalized category. Unknown categories/types remain imported and visible to admins as unclassified, not discarded.
5. **Delivery readiness**: derive a delivery profile only from documented supplier metadata and verified existing gateway capabilities. Record required inputs and validation constraints. Do not assume Player ID for every product. Unknown/unsupported delivery remains imported but not purchasable until a delivery contract is verified.
6. **Availability**: supplier unavailable items remain in the imported catalog with supplier availability state; do not silently delete them. Supplier availability is a necessary, not sufficient, condition for customer sale.
7. **Pricing safety**: preserve existing customer prices and current pricing/FX protection rules for existing products. For new products, calculate or publish a sale price only when an explicitly approved pricing policy applies. Missing/invalid cost or margin means price-pending and not purchasable, never zero-priced or guessed.
8. **Admin control**: every imported item is manageable by BARAN admin: search/filter by supplier SKU, name, category, availability, classification, delivery readiness, pricing readiness, and customer sale status. Admin stop/disable decisions must be stored separately from supplier availability and must survive subsequent syncs.
9. **Purchase boundary**: only products with verified SKU mapping, valid positive supplier cost, approved positive customer price, supported delivery profile, valid input schema, and explicit admin-enabled status may enter checkout. Keep existing Free Fire/PUBG successful order/delivery paths unchanged during catalog importer work.
10. **Observability**: each sync records fetched/imported/updated/unchanged/unavailable/unclassified/price-pending/delivery-pending/failed counts and bounded per-SKU rejection reasons. Never log tokens, HMAC secrets, raw customer/order data, or full supplier payloads.
11. **Concurrency/recovery**: make upserts idempotent under overlapping syncs; use database constraints and transactions/RPC where multi-table identity creation must be atomic. A partial/failed run must not publish a partial catalog as complete.
12. **Retirement**: missing products are marked absent only after a verified complete snapshot and a defined repeated-miss policy; preserve product history and mappings. Never delete local product/order history automatically.

## Non-goals and safety boundaries

- No production database mutation, migration application, Edge Function deployment, supplier setting changes, or purchase execution in this engineering branch.
- No price changes, FX changes, wallet/order/checkout/delivery changes, or changes to existing Free Fire/PUBG fulfillment.
- No old category exclusions (including subscriptions, VPN, digital cards, AI, or any other supplier category).
- No invented SKU equivalence or guessed delivery inputs.
- No automatic customer sale activation solely because an item exists or is marked available at HomsCard.

## Implementation sequence

A. Schema/constraint and trigger audit, including all product columns, unique constraints, RLS, pricing triggers, catalog views, and admin APIs.
B. Pure deterministic importer policy with contract tests for every catalog category and unknown future categories.
C. Database migration/RPC for atomic supplier-SKU identity upsert and product/mapping reconciliation, with uniqueness and concurrency tests.
D. Integrate the importer into the existing complete-snapshot sync; preserve cache freshness and current cost-sync safeguards.
E. Admin catalog management/readiness visibility and manual stop controls.
F. Independent delivery contract tests by supplier product type; enable checkout only for verified profiles.
G. Full regression, mobile browser smoke, migration freeze, disposable PostgreSQL concurrency tests, and preview verification.
H. Explicit owner approval before production migration/deployment or PR merge.

## Acceptance criteria

- Every valid SKU in a complete HomsCard snapshot is represented in BARAN's imported catalog, with no category exclusions.
- Re-running the same snapshot creates zero duplicate products or mappings.
- Unknown supplier categories and delivery types remain visible to admins and do not crash sync.
- Supplier availability, BARAN admin stop state, pricing readiness, and delivery readiness are independent fields/states.
- No item can be purchased with missing/zero cost, missing/guessed sale price, unsupported delivery, invalid inputs, or admin stop.
- Existing product IDs, prices, mappings, checkout and delivery behavior remain unchanged unless separately approved.
- Partial snapshots never trigger bulk deletion or false retirement.
- Tests prove concurrency safety, retry safety, idempotence, and no financial/order side effects.


## Admin registry implementation update

- The HomsCard admin workspace now has a separate imported-registry view with search and filters for supplier availability, unknown category, administrative stop, and pending sale readiness.
- The authenticated connector reads registry rows only after the existing `admin_is_user` gate.
- The admin stop/resume action changes only `admin_stopped` and `admin_enabled`; it explicitly keeps `sale_enabled=false`. It does not modify product prices, visibility, checkout mappings, wallet, or supplier orders.
- Registry refresh is manual and bounded to 2,000 records (the current catalog snapshot is substantially smaller); the UI paginates 30 rows at a time.
- The candidate migration now adds a unique supplier/SKU index after a read-only duplicate check returned no existing duplicates. It serializes importer transactions, rejects malformed/duplicate SKU batches before writes, and rolls back on mapping identity conflicts.
- New product rows are created with zero sale price, zero markup, inactive and hidden; mappings are non-preferred. The live trigger definitions were inspected: the preferred-mapping condition prevents the supplier-cost trigger from repricing these new rows.
- This is still a review candidate. The registry table/RPCs and updated Edge Function are not deployed; the UI action will correctly report that the registry is unavailable until the migration and function are separately approved and released.

- Registry rows preserve the current supplier display name separately from local product naming and refresh non-preferred mapping costs from the latest catalog. Preferred mappings remain exclusively under the existing guarded pricing sync; integration tests pin that their unit cost and retail price do not change during full import.
- The admin registry displays supplier input fields and quantity options from the source payload, including non-array metadata, without converting them into checkout input schemas.
