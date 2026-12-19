# Core Object Ledger Match Audit

**Snapshot date:** 2026-12-12  
**Production project:** `yabpmdzsiuyxxkcqakfs`  
**Scope:** Read-only comparison of current public objects on `orders`, `profiles`, `wallets`, and `wallet_transactions` against the 282-row production migration ledger.

## Critical interpretation rule

This report records whether a current object name appears anywhere in a migration statement. A name match is **not proof that the migration created the object**: the statement may replace, drop, reference, or otherwise mention it. Likewise, no exact-name match does not prove that the object predates the ledger; it may have been created under another name or through dynamic SQL. This is a search index for manual provenance review, not a reconstructed schema.

## Current trigger name matches

| Table | Current trigger | Ledger statements containing exact name |
| --- | --- | --- |
| orders | `baran_award_order_loyalty_points` | `20261111142849`, `20261121073446`, `20261121091155`, `20261121153958` |
| orders | `baran_notify_order_insert` | No exact-name match |
| orders | `baran_notify_order_update` | `20261106125717` |
| orders | `baran_order_initial_timeline` | No exact-name match |
| orders | `baran_sync_completed_order_finance` | `20261202065218` |
| orders | `block_banned_customer_orders` | `20261117200409` |
| orders | `orders_set_price_snapshot` | `20261105201145` |
| orders | `trg_notify_admin_order_failed` | `20261117192619` |
| orders | `trg_qualify_customer_referral` | `20261117192925` |
| profiles | `trg_notify_admin_customer_registered` | `20261117192619` |
| profiles | `trg_register_customer_referral` | `20261117192925` |
| wallet_transactions | `baran_treasury_allocate_baro_wallet_charge` | `20261122153957`, `20261122155709` |
| wallet_transactions | `baran_wallet_order_payment_record` | `20261112162049` |
| wallet_transactions | `wallet_transactions_link_deposit_request` | `20261108212245` |
| wallets | `block_banned_customer_wallets` | `20261117200409` |

## Current index name matches

| Table | Current index | Ledger statements containing exact name |
| --- | --- | --- |
| orders | `orders_created_at_idx` | No exact-name match |
| orders | `orders_pkey` | No exact-name match |
| orders | `orders_status_idx` | No exact-name match |
| orders | `orders_user_client_request_unique` | `20261108125936` |
| orders | `orders_user_id_idx` | `20261105004511` |
| profiles | `profiles_member_code_key` | No exact-name match |
| profiles | `profiles_pkey` | No exact-name match |
| wallet_transactions | `wallet_transactions_baro_manual_order_charge_uidx` | `20261120013903` |
| wallet_transactions | `wallet_transactions_one_deposit_request_per_type` | `20261108212245` |
| wallet_transactions | `wallet_transactions_one_order_payment` | `20261108125936` |
| wallet_transactions | `wallet_transactions_one_order_refund` | `20261109165244` |
| wallet_transactions | `wallet_transactions_pkey` | No exact-name match |
| wallet_transactions | `wallet_transactions_user_id_idx` | `20261105004511` |
| wallets | `wallets_pkey` | No exact-name match |

## Current constraint name matches

| Table | Current constraint | Ledger statements containing exact name |
| --- | --- | --- |
| orders | `orders_exchange_rate_check` | No exact-name match |
| orders | `orders_payment_currency_check` | `20261108125936` |
| orders | `orders_pkey` | No exact-name match |
| orders | `orders_quantity_check` | `20261116181942` |
| orders | `orders_total_price_syp_check` | No exact-name match |
| orders | `orders_total_price_usd_check` | No exact-name match |
| orders | `orders_unit_price_syp_check` | No exact-name match |
| orders | `orders_unit_price_usd_check` | No exact-name match |
| orders | `orders_user_id_fkey` | No exact-name match |
| profiles | `profiles_full_name_length` | `20261105204716` |
| profiles | `profiles_id_fkey` | No exact-name match |
| profiles | `profiles_phone_length` | `20261105204716` |
| profiles | `profiles_pkey` | No exact-name match |
| wallet_transactions | `wallet_transactions_baro_manual_order_id_fkey` | No exact-name match |
| wallet_transactions | `wallet_transactions_currency_check` | No exact-name match |
| wallet_transactions | `wallet_transactions_deposit_request_id_fkey` | `20261108212245` |
| wallet_transactions | `wallet_transactions_order_id_fkey` | No exact-name match |
| wallet_transactions | `wallet_transactions_pkey` | No exact-name match |
| wallet_transactions | `wallet_transactions_user_id_fkey` | No exact-name match |
| wallets | `wallets_balance_syp_nonnegative` | `20261105004548` |
| wallets | `wallets_balance_usd_nonnegative` | `20261105004548` |
| wallets | `wallets_pkey` | No exact-name match |
| wallets | `wallets_user_id_fkey` | No exact-name match |

## Current policy name matches

| Table | Current policy | Ledger statements containing exact name |
| --- | --- | --- |
| orders | `Read own orders` | No exact-name match |
| profiles | `Read own profile` | No exact-name match |
| profiles | `Update own profile` | No exact-name match |
| wallet_transactions | `Read own transactions` | No exact-name match |
| wallets | `Read own wallet` | No exact-name match |

The first migration contains a `DROP POLICY IF EXISTS "Users can view their own wallet"` statement, which is not the current policy name. Because it uses `IF EXISTS`, it does not prove that the named policy existed at baseline.

## Provenance examples that require statement-level reading

- `20261105004511` explicitly creates `orders_user_id_idx` and `wallet_transactions_user_id_idx` with `CREATE INDEX IF NOT EXISTS`.
- `20261105004548` explicitly adds the two nonnegative wallet-balance checks.
- `20261105204716` adds profile phone and defines the current own-profile select/update policies; it also adds/replaces the full-name and phone length checks.
- `20261108125936` adds order idempotency/payment fields and the order-payment linkage/indexes.
- `20261108212245` adds the deposit-request linkage, foreign key, unique index, and trigger.
- Later migrations add or replace the named loyalty, referral, finance, treasury, and banned-customer triggers.

These examples are based on reading the corresponding SQL statements, not solely on name matching.

## Recovery decision

1. Preserve the production migration freeze.
2. Do not synthesize a bootstrap migration from the current catalog or this name-match report.
3. Keep searching for a pre-ledger schema dump, original bootstrap SQL, or external database backup/export.
4. If no historical artifact can be found, any clean-room baseline must be labeled a candidate reconstruction and tested only in an isolated disposable PostgreSQL environment. It must not be applied to production or used to repair the production migration ledger.

No production data, schema, migration history, balances, orders, supplier state, or prices were changed while producing this report.


## Follow-up: resolve the two unmatched order triggers (read-only, 2026-12-13)

The live PostgreSQL catalog was queried for the trigger definitions and their target function bodies.

| Current trigger | Target function | Exact evidence in the 282-row ledger | Finding |
| --- | --- | --- | --- |
| `baran_notify_order_insert` | `public.baran_emit_notifications()` | Function name appears in `20261106125717`, with later references in `20261106125853` and `20261108143833`; trigger name itself is absent. | The original migration creates the notification function and an `orders` status-update trigger, but does not create this insert trigger. The function body in that migration handles order status updates, not order inserts. The current live function body additionally handles order INSERT and UPDATE. No matching function-replacement statement for this additional order-insert branch was found in the ledger search. |
| `baran_order_initial_timeline` | `public.baran_record_order_created_event()` | No occurrence of the function or trigger name was found in the migration ledger search. | Current trigger and function are confirmed in the live catalog, but their creation provenance is unresolved. The function inserts an initial row into `public.order_status_events`. |

### What this narrows down

- `baran_emit_notifications()` is not wholly unexplained: its baseline migration provenance is identifiable. However, the current live implementation contains behavior not present in the function body found in that migration, and the extra INSERT trigger has no matching creation statement in the ledger. This is a **live-catalog vs migration-ledger delta**, not proof of when or by whom it was introduced.
- `baran_record_order_created_event()` and `baran_order_initial_timeline` remain unproven pre-ledger or post-ledger objects. The current live function body alone cannot establish their age.
- Do not drop, recreate, or edit either trigger/function during recovery. Both affect customer/admin notifications or order timeline history, and the order path must remain untouched.
- Next evidence source should be historical dashboard exports, deployment/audit logs, or a separately retained schema dump. If none exists, preserve these as explicitly unresolved live objects in the candidate-baseline inventory.

This follow-up used catalog reads and migration-ledger text searches only. No DDL/DML, migration repair, trigger changes, order writes, or production configuration changes were performed.


### Additional check: timeline table

A targeted search for `order_status_events` across all migration statements found references in later operational SQL (including the 2026-11-30 historical-record cleanup), but no statement creating the table, no `CREATE TRIGGER` for `baran_order_initial_timeline`, and no definition of `baran_record_order_created_event()`. The cleanup migration's `DELETE FROM public.order_status_events` proves only that the table was expected to exist by then; it does not identify who created it or when. Its original schema, keys, indexes, policies, and trigger/function provenance remain unresolved.


## Full live-table provenance scan (read-only, 2026-12-13)

A single read-only catalog query captured the exact 73 current public table names from production. The archived 279 migration SQL files were then scanned with a SQL-aware lexical pass: comments, single-quoted strings, and dollar-quoted function bodies are masked before matching literal DDL. Text mentions are indexed separately, so a CREATE TABLE string inside a function body is not misclassified as a top-level table creation.

- Current production public tables in the catalog snapshot: **73**
- Current live tables covered by the index: **73/73**
- Archived production migration files scanned: **279**
- Current live tables with a literal static CREATE TABLE match: **55**
- Current live tables with ALTER TABLE evidence but no literal CREATE TABLE match: **9**
- Current live tables with textual mentions only and no literal CREATE/ALTER match: **9**
- Additional historical/non-current table names found in the ledger: **8**

The 18 current tables without a literal static CREATE TABLE match are:

**ALTER-only evidence (9):** admin_users, deposit_requests, loyalty_transactions, order_fulfillment, orders, profiles, supplier_products, wallet_transactions, wallets.

**Mention-only evidence (9):** admin_audit_log, admin_wallet_advances, baran_admin_memory, baran_staff_roles, customer_loyalty, loyalty_tiers, order_status_events, store_announcements, suppliers.

The eight other ledger names are historical/non-current in the captured catalog: syrimarket_catalog_audit_product_ids, syrimarket_catalog_audit_runs, syrimarket_catalog_cache, syrimarket_catalog_page_audit, syrimarket_catalog_sync_stage, syrimarket_catalog_sync_state, wallet_exchange_settings, and wallet_exchange_transactions.

### Correction to the earlier first-pass inventory

This SQL-aware pass supersedes the earlier 38-direct-match / 35-no-match count. The first-pass relation-name extractor undercounted literal creation evidence. The revised scan explicitly distinguishes SQL code from comments, quoted strings, and dollar-quoted function bodies; its output is stored as the CI artifact baran-production-migration-provenance-492.

### Critical recovery implication

All nine core purchase/finance tables remain without a literal static CREATE TABLE match in the archived production ledger: orders, profiles, wallets, wallet_transactions, deposit_requests, suppliers, supplier_products, order_fulfillment, and order_status_events. This is strong evidence that the current 279-file archive alone does not provide their original table-creation statements. It does **not** prove they predate the ledger: possible origins still include dynamic SQL, manual/dashboard creation, restore, or an external process.

The scanner is a provenance index, not a complete PostgreSQL parser and not a bootstrap generator. It does not resolve dynamic SQL or establish exact original columns, types, defaults, constraints, indexes, policies, grants, ownership, triggers, or function bodies. Do not synthesize or apply bootstrap DDL from the current catalog. Production migration freeze remains in force.

The scan and catalog query were read-only. No DDL/DML, schema changes, migration execution/repair, order, wallet, supplier, or price operations were performed.

## Live core-table structure inventory (read-only, 2026-12-13)

The production PostgreSQL catalog was queried for the nine core purchase/finance tables. The inventory includes ordered columns, data/UDT types, nullability, defaults, precision/scale, constraints, indexes, RLS policies, foreign keys, and non-internal triggers.

| Table | Columns | Constraints | Indexes | RLS policies | Non-internal triggers |
| --- | ---: | ---: | ---: | ---: | ---: |
| `orders` | 14 | 9 | 5 | 1 | 9 |
| `profiles` | 5 | 4 | 2 | 2 | 2 |
| `wallets` | 4 | 4 | 1 | 1 | 1 |
| `wallet_transactions` | 10 | 6 | 6 | 1 | 3 |
| `deposit_requests` | 13 | 10 | 4 | 1 | 5 |
| `suppliers` | 9 | 3 | 1 | 1 | 0 |
| `supplier_products` | 12 | 9 | 5 | 1 | 1 |
| `order_fulfillment` | 21 | 13 | 4 | 1 | 1 |
| `order_status_events` | 7 | 4 | 3 | 4 | 0 |

### RLS and relationship facts

- RLS is enabled on all nine tables; `relforcerowsecurity` is false on all nine. This is a catalog fact, not by itself a vulnerability finding; privileged roles/table owners can have bypass behavior and must be assessed separately.
- Customer-facing own-row policies are present on `orders`, `profiles`, `wallets`, `wallet_transactions`, and `deposit_requests`.
- Client-deny policies are present on `suppliers`, `supplier_products`, and `order_fulfillment`.
- `order_status_events` has four policies: deny delete/insert/update and select-own.
- The current FK graph confirms important coupling: `order_fulfillment.order_id` cascades from `orders`; its supplier FK uses SET NULL; `supplier_products` references `products` and `suppliers` with RESTRICT; wallet transaction links include orders, deposit requests, and BARO manual orders. This is another reason not to synthesize or alter these tables casually.
- The catalog confirms that the current `order_fulfillment` structure contains dispatch/retry/idempotency and supplier-cost fields, while `supplier_products` includes the `input_schema` JSONB field. This describes the current live schema only; it does not prove original baseline provenance.

### What this does and does not establish

This is a reproducible snapshot of the live schema's current shape. It does **not** establish original column order/types/defaults/keys/policies/indexes/triggers at the pre-ledger baseline, nor identify whether an unmatched object came from dynamic SQL, a manual dashboard action, restore, or external automation. In particular, the current shape of `orders`, `profiles`, `wallets`, `wallet_transactions`, `deposit_requests`, `suppliers`, `supplier_products`, `order_fulfillment`, and `order_status_events` must not be used as a substitute bootstrap migration.

No DDL/DML, schema changes, migration execution/repair, RLS changes, trigger changes, order writes, wallet writes, supplier actions, or price changes were performed for this inventory.


## Baseline-related event trigger and user-registration function (read-only, 2026-12-13)

The live PostgreSQL catalog was queried for `public.rls_auto_enable()`, `public.handle_new_user()`, and event trigger `ensure_rls`.

- `ensure_rls` is enabled (`O`) for `ddl_command_end`, with tags `CREATE TABLE`, `CREATE TABLE AS`, and `SELECT INTO`; its owner is `postgres` and it invokes `public.rls_auto_enable()`.
- The current `rls_auto_enable()` is a `SECURITY DEFINER` event-trigger function with `search_path = pg_catalog`. It reads `pg_event_trigger_ddl_commands()`, filters to table creation command tags and table/partitioned-table object types in schema `public`, then runs `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` for the newly created relation. It logs and catches errors.
- This function **enables RLS; it does not create tables, columns, policies, indexes, or constraints**. Therefore the event trigger does not explain the missing core-table CREATE statements and is not evidence of a bootstrap schema source.
- The current `public.handle_new_user()` is a `SECURITY DEFINER` trigger function with an empty search_path. It inserts the new auth user ID into `public.profiles` and `public.wallets`, and also `public.customer_loyalty`, using conflict-safe inserts. This confirms runtime dependency on those relations, but its current body has evolved and does not prove the original baseline definition.
- The migration-ledger search already found no `CREATE FUNCTION public.rls_auto_enable()` statement. The first tracked migration references the function and `handle_new_user()` as pre-existing objects. The live catalog confirms their current definitions, not their historical origin.

### Recovery implication

Do not mistake `ensure_rls` for a schema bootstrap or use it to infer the original table definitions. Preserve the event trigger and both functions unchanged during this investigation: they participate in global table-security behavior and new-user provisioning. Historical provenance still requires a dated pre-ledger export or original bootstrap artifact.

No function, trigger, event trigger, privilege, schema, table, or user record was modified.


## First tracked ledger touchpoints for the nine core tables (read-only, 2026-12-13)

A second pass scanned all 279 production ledger statements for the earliest literal reference to each table, then separated first references from actual ALTER statements. **An earliest reference is only evidence that the migration expected the relation to exist by that point; it is not evidence that the migration created it.**

| Table | Earliest tracked reference | First tracked structural change found in the ledger | Interpretation |
| --- | --- | --- | --- |
| `orders` | `20261105004511` — table-level REVOKE and user index creation | `20261105201020` — adds exchange-rate and price-snapshot columns; `20261108125936` adds payment/idempotency fields; later precision widening | Relation is assumed to exist at first migration; no CREATE TABLE evidence |
| `profiles` | `20261105004511` — table-level REVOKE | `20261105204716` — adds `phone`, length checks, own-row policies/grants | Relation is assumed to exist at first migration; no CREATE TABLE evidence |
| `wallets` | `20261105004511` — table-level REVOKE and wallet policy drop | `20261105004548` — nonnegative balance checks; `20261202065218` widens USD precision | Relation is assumed to exist at first migration; the dropped policy's former existence/definition is not proven |
| `wallet_transactions` | `20261105004511` — table-level REVOKE and user index creation | `20261108125936` adds `order_id`; `20261108212245` adds deposit linkage; `20261120013903` adds BARO order linkage; later precision widening | Relation is assumed to exist at first migration; no CREATE TABLE evidence |
| `deposit_requests` | `20261106125717` — notification triggers on insert/update | `20261107141959` adds `request_source`; `20261107143757` adds `recipient_id`; `20261107143940` adds `owner_exchange_rate`; `20261208111810` removes the latter two | Relation is already expected by the notification migration; no CREATE TABLE evidence |
| `suppliers` | `20261109165244` — referenced by private supplier API configuration FK | No direct ALTER TABLE statement for `public.suppliers` found in this pass | Its definition/provenance remains unknown; the FK reference proves it was expected by that migration |
| `supplier_products` | `20261109165725` — referenced by supplier dispatch lookup | `20261111131359` adds `input_schema jsonb` and an array/length check | Existing relation expected before the input-schema migration; no CREATE TABLE evidence |
| `order_fulfillment` | `20261106135924` — first ALTER adds supplier cost snapshot fields | `20261109165244` adds dispatch/retry/refund/idempotency fields; `20261127161445` adds supplier delivery/order UUID; later precision widening | Relation is assumed to exist by first tracked ALTER; no CREATE TABLE evidence |
| `order_status_events` | `20261109165244` — insert into the relation during supplier refund handling | No direct ALTER TABLE statement found in this pass | Relation is expected by that migration; no CREATE TABLE evidence |

### What this narrows down

- The four oldest customer/finance relations (`orders`, `profiles`, `wallets`, `wallet_transactions`) are directly assumed by the very first tracked migration at `20261105004511`.
- `deposit_requests`, `suppliers`, `supplier_products`, `order_fulfillment`, and `order_status_events` are evidenced as existing/expected by later migrations, but the ledger search still found no direct CREATE TABLE statement for any of the nine relations.
- The migration ledger therefore provides useful *latest-by* constraints for existence, not their original creation dates or definitions.
- The first ALTER statements are additive/change history only. They cannot reconstruct missing baseline columns, primary keys, original foreign keys, defaults, or policies.
- This remains a read-only text scan over the recovered SQL bodies. The scan does not rule out dynamic SQL, external/dashboard creation, restore, or other out-of-band provisioning.

No DDL/DML, schema changes, migration execution/repair, order, wallet, supplier, or price operations were performed.


## Table-specific ALTER history and reversible/irreversible deltas (read-only, 2026-12-13)

A further scan extracted every ledger statement containing literal `ALTER TABLE public.<target>` for the nine core tables. This is a more precise change-history map than the first-reference scan.

| Table | Ledger-proven additions / changes | Ledger-proven removals / limits |
| --- | --- | --- |
| `orders` | `20261105201020`: exchange_rate, unit_price_usd, unit_price_syp, total_price_usd, total_price_syp. `20261108125936`: payment_currency, client_request_id. `20261201193933`: unit-price precision changes. `20261202065218`: total_price_usd widened to numeric(20,8). | No baseline column removal found in this scan. |
| `profiles` | `20261105204716`: phone plus full-name/phone length checks and own-row policies. | No baseline column removal found. |
| `wallets` | `20261105004548`: nonnegative USD/SYP checks. `20261202065218`: balance_usd widened to numeric(20,8). | No baseline column removal found. |
| `wallet_transactions` | `20261108125936`: order_id FK; `20261108212245`: deposit_request_id FK; `20261120013903`: baro_manual_order_id FK; `20261202065218`: amount widened to numeric(20,8). | No baseline column removal found. |
| `deposit_requests` | `20261107141959`: request_source; `20261107143757`: recipient_id; `20261107143940`: owner_exchange_rate. | `20261208111810` explicitly drops recipient_id and owner_exchange_rate and narrows request_source allowed values back to customer/owner_wallet. Current 13-column state is post-retirement, not the intermediate 15-column state. |
| `suppliers` | No direct ALTER TABLE statement found. Its first tracked appearance is as a referenced relation in supplier configuration FK SQL. | Unknown. |
| `supplier_products` | `20261111131359`: input_schema JSONB NOT NULL DEFAULT [] plus array/length check. | No baseline column removal found. |
| `order_fulfillment` | `20261106135924`: four supplier cost snapshot fields. `20261109165244`: dispatch/retry/refund/idempotency fields. `20261127161445`: supplier_delivery and supplier_order_uuid. | Precision widened in `20261127171353`; no baseline column removal found in this scan. |
| `order_status_events` | No direct ALTER TABLE statement found. | Unknown. |

### Important interpretation

- This map identifies only ALTER statements whose SQL text explicitly names the target relation. It does not reconstruct the original table definitions.
- The `deposit_requests` example proves why a simple “first added columns” list is insufficient: two fields were later removed and one check was narrowed. Any candidate reconstruction must model the ledger chronologically, including drops and constraint replacements.
- The four oldest tables' baseline columns still cannot be inferred safely from the current catalog plus additive migrations alone. Even where all later additions are known, primary keys, original types/defaults, identity behavior, FKs, and original RLS policies remain unproven.
- `suppliers` and `order_status_events` still have no direct ALTER TABLE history in this scan; their table definitions remain wholly unsupported by the migration ledger evidence gathered so far.

No schema writes, migration execution, data updates, price changes, order operations, or wallet operations were performed.


## In-database backup-artifact search (read-only, 2026-12-13)

A metadata-only search was performed for likely backup/schema/dump artifacts in non-system schemas and Supabase Storage.

- No user-storage object name matched `backup`, `schema`, `dump`, `migration`, `postgres`, `.sql`, or `.dump` in the searched metadata.
- The only tables found in `baran_private_backup` are `admin_review_deposit_before_idem_20261109`, `finance_repair_backup_20261109`, and `wallet_transactions_before_deposit_idem_20261109`. These are dated operational/data-repair backup tables, not a schema-only dump or pre-ledger bootstrap.
- Other similarly named tables (e.g. BARO manual snapshots and supplier balance snapshots) are operational/business snapshots, not evidence of the original public schema.
- This search is limited to current database metadata and matching Storage object names. It does **not** inspect Supabase platform physical backups, external object stores, local exports, a user's device, or other cloud accounts. It cannot establish that no external artifact exists.

### Next evidence source

The remaining high-value source is a dated platform backup/restore point or an external schema-only export from before the first tracked migration. The current Free plan dashboard previously showed no scheduled backup entitlement; do not upgrade or enable paid services for this investigation. If the owner completes the previously prepared signed-in Supabase browser profile, inspect the dashboard's available backup/restore metadata read-only. Do not initiate restore, branch creation, paid upgrade, or project changes.

No data or schema was modified during this search.


## Candidate pre-ledger column baseline matrix (hypothesis only, 2026-12-13)

This matrix subtracts only columns whose addition is explicitly present in the 279-statement ledger from the current catalog. It is intended to define the next isolated reconstruction experiment, **not** to assert the original schema. A column's presence in a candidate set does not establish its original type, nullability, default, order, key, or constraints.

| Table | Candidate minimum pre-ledger columns | Confidence and unresolved items |
| --- | --- | --- |
| `orders` | `id, user_id, product_code, player_id, quantity, status, created_at` | Medium for names only: five snapshot/payment/idempotency fields are explicitly added later. Original types, defaults, keys/FKs, checks, RLS, and any untracked columns remain unproven. |
| `profiles` | `id, full_name, created_at`, plus unresolved `member_code` | Medium for first three names; `phone` is explicitly added later. `member_code` is live and used by referral features, but no ledger addition was found; its sequence `baran_member_number_seq`, ownership, default, and creation provenance remain unresolved. |
| `wallets` | `user_id, balance_usd, balance_syp, created_at` | Medium for names: later tracked changes add nonnegative checks and widen USD precision, not these columns. Original numeric precision, defaults, key/FK and policies are not proven by this subtraction. |
| `wallet_transactions` | `id, user_id, amount, currency, transaction_type, description, created_at` | Medium for names: `order_id`, `deposit_request_id`, and `baro_manual_order_id` are explicitly added later. Original amount precision/defaults, keys/FKs, and transaction constraints remain unknown. |
| `deposit_requests` | Candidate early fields: `id, user_id, payment_method, amount, currency, transfer_reference, status, created_at, reviewed_at, reviewer_id, receipt_path` | Git commit `33a9ed5710` proves the table was used by the manual customer Sham Cash UI by 2026-11-05 01:41:20 UTC. `request_source` is explicitly added in `20261107141959`; `recipient_id` and `owner_exchange_rate` are later added and explicitly dropped in `20261208111810`. The exact CREATE TABLE and original field types/defaults remain unknown. Current `reviewer_type` has no occurrence in the 282 tracked migration statements; do not assume it was part of the baseline. |
| `suppliers` | No safe baseline column set | No direct CREATE or ALTER provenance found. All nine current columns and their definitions remain unproven by the ledger evidence gathered. |
| `supplier_products` | Candidate current-minus-later field set: all current columns except `input_schema` | Low-to-medium: `input_schema` is explicitly added in `20261111131359`; the other current columns are not thereby proven to be baseline. |
| `order_fulfillment` | Candidate early fields: `order_id, supplier_id, supplier_reference, supplier_status, internal_notes, updated_by, updated_at` | Low-to-medium: later supplier-cost, dispatch/retry/refund/idempotency, delivery, and supplier-order UUID fields are explicitly added. The candidate early fields are current survivors, not verified original definition. |
| `order_status_events` | No safe baseline column set | No direct CREATE or ALTER provenance found. Current seven columns and all constraints/indexes/policies remain unproven. |

### Candidate reconstruction gates

Before any disposable PostgreSQL replay, obtain or independently verify for every candidate table:

1. Exact column order, type, typmod/precision, nullability, defaults, identity/generated attributes, and collation.
2. Primary/unique/check constraints and all FK targets plus ON DELETE/UPDATE actions.
3. Index definitions, including predicates and included columns.
4. RLS enabled/forced state, exact policies, table/column grants, and ownership.
5. Triggers, functions, event triggers, sequences, sequence ownership, and function privileges.
6. Cross-table dependencies and required Supabase-managed schemas/extensions.

The candidate matrix alone is not sufficient to produce a runnable bootstrap SQL. In particular, do not invent `reviewer_type` provenance, `member_code` sequence details, or the unknown `suppliers` / `order_status_events` definitions.

No DDL/DML, schema writes, migration changes, or production business operations were performed.


## Comparison with Baran-Restore-Test project (read-only, 2026-12-13)

Although Baran-Restore-Test is not a historical clone and must not be used as the production bootstrap source, its current catalog provides a useful *intermediate-state comparison* for a few columns.

Observed differences from production:

| Table | Baran-Restore-Test | Production | What this can establish |
| --- | --- | --- | --- |
| `deposit_requests` | Has `recipient_id` and `owner_exchange_rate` at positions 13–14; no current `reviewer_type` at position 15 | The two former fields are dropped; `reviewer_type` exists at position 15 | Test schema resembles an intermediate state before the production 2026-12-08 retirement, but does not establish exact migration provenance or baseline. |
| `order_fulfillment` | 19 columns; no `supplier_delivery` or `supplier_order_uuid` | 21 columns, including both fields | Consistent with a schema before the production 2026-11-27 additions; not a clean historical snapshot. |
| `wallet_transactions` | 9 columns; no `baro_manual_order_id` | 10 columns, including `baro_manual_order_id` | Consistent with a schema before the production 2026-11-20 addition; not proof of original table shape. |

The two projects have different migration histories and the test project's ledger contains later staging-only entries. Its catalog can help cross-check intermediate column lifecycles, but cannot supply original constraints, defaults, policies, or missing bootstrap definitions. Do not copy its schema or use it for production migration repair.

No test-project schema or data was modified; this was catalog-only inspection.


## Fast-path catalog extraction (2026-12-13)

To reduce manual per-table inspection, a single read-only catalog query was run against production. It collected current ordered column names, data types, defaults, nullability, identity/generated flags, constraints, indexes, RLS state, policies, and non-internal triggers from PostgreSQL catalogs. A compact follow-up query covered the 34 tables previously identified as having no direct literal `CREATE TABLE` evidence in the 279 migration bodies.

### What this adds

- The 34-table set is present in the live catalog and has been enumerated with current column counts/names plus constraint, policy, and trigger counts. This makes the live side of the comparison reproducible without opening each table separately.
- The four critical financial/order tables remain structurally small at the current column level: `orders` 14 columns, `profiles` 5, `wallets` 4, and `wallet_transactions` 10. Their detailed current catalog definitions were also captured in the same read-only extraction.
- Current public sequences include `baran_member_number_seq`, `baran_auto_support_queue_id_seq`, `baran_homscard_catalog_change_events_id_seq`, `baran_visitor_events_id_seq`, and `fx_rate_snapshots_id_seq`. The member-number sequence exists now, but this alone does not establish its original creation point, ownership/dependency, or historical definition.
- Live function source inspection confirms that `handle_new_user()` and other current routines depend on baseline tables, but function dependencies are runtime evidence, not proof of when a table was created.
- The catalog extraction is an acceleration for reverse-delta analysis; it is **not** a historical snapshot and must not be used directly as a bootstrap migration.

### Faster safe route

The shortest safe route is now to build a table/object provenance matrix from the live catalog and the archived 279 SQL statements in one automated pass, then validate the remaining non-ledger objects and dependencies in an isolated PostgreSQL replay. This avoids manual dashboard-by-dashboard inspection. It does not remove the need for a disposable replay, and it does not authorize production DDL, migration repair, or a restore.

**Safety:** all catalog extraction described here was read-only. No production or test-project schema/data changes were made.


### Follow-up on the two unresolved schema deltas

- `profiles.member_code` currently has default expression `'BG-' || lpad(nextval('baran_member_number_seq'), 6, '0')`. The sequence exists in `public`, but PostgreSQL's dependency catalog does not show it as an OWNED BY dependency of the `profiles.member_code` column. The default expression references it. Therefore sequence ownership/lifecycle must be represented explicitly if reconstructing this current state.
- `deposit_requests.reviewer_type` is currently `text NOT NULL DEFAULT 'admin'`. No statement in the 279 archived production migration bodies contains its exact name, per the prior exhaustive text scan. This is a confirmed current-vs-ledger delta, but its creation mechanism/time remains unknown (e.g. external/manual change, omitted historical SQL, or dynamic SQL).
- These findings narrow the reconstruction checklist; neither resolves the historical origin of either object.


## Automated provenance indexer added

Added `scripts/engineering/build-migration-provenance.mjs` plus a focused Node test at `tests/engineering/migration-provenance-index.test.mjs`.

The script scans the 279 archived production SQL files (or the current archive contents) without executing them, and indexes:
- explicit `CREATE TABLE`;
- `ALTER TABLE` and `DROP TABLE`;
- `CREATE INDEX ... ON`;
- `CREATE TRIGGER ... ON`;
- `CREATE POLICY ... ON`;
- row-level-security ALTER statements;
- all textual mentions for the 34 known current tables with no direct literal CREATE evidence in the initial scan.

It classifies each seeded table as explicit-create, alter-only, mention-only, or no textual ledger evidence. This is intentionally a text-pattern index, not a SQL parser and not a bootstrap generator. Dynamic SQL, object renames, and externally-created objects remain manual validation cases.

Run locally/CI with:
```sh
node scripts/engineering/build-migration-provenance.mjs
node --test tests/engineering/migration-provenance-index.test.mjs
```

The generated JSON is a review artifact and must never be fed to `db push`, migration repair, or production DDL.


### Local test result

The focused Node test was executed against a disposable fixture archive with Node.js 22. It passed all four classification assertions: explicit CREATE, ALTER-only, mention-only, and no textual mention. This validates the indexer's basic classification behavior, not completeness against every SQL dialect pattern in the production archive. The GitHub PR checks have not yet produced workflow runs for the current draft head.


## Independent database-side CREATE TABLE cross-check (read-only, 2026-12-13)

To avoid relying only on the repository-side scanner, a second query was run directly against the production migration ledger table `supabase_migrations.schema_migrations`. It unnested every statement and counted exact-name CREATE TABLE patterns for each core table, with a known-positive control table.

| Table | Exact CREATE TABLE matches in the 279-row production ledger | Evidence |
| --- | ---: | --- |
| `orders` | 0 | No exact table-creation statement found |
| `profiles` | 0 | No exact table-creation statement found |
| `wallets` | 0 | No exact table-creation statement found |
| `wallet_transactions` | 0 | No exact table-creation statement found |
| `deposit_requests` | 0 | No exact table-creation statement found |
| `suppliers` | 0 | No exact table-creation statement found |
| `supplier_products` | 0 | No exact table-creation statement found |
| `order_fulfillment` | 0 | No exact table-creation statement found |
| `order_status_events` | 0 | No exact table-creation statement found |
| `baran_auto_support_queue` (positive control) | 1 | Migration `20261106163600`, `baran_auto_support_queue_and_scheduler` |

The positive control confirms the query pattern recognizes a known literal creation statement in the same production ledger. The zero-match results independently corroborate the repository-side SQL-aware scan for all nine core tables.

This still does not prove that the nine tables predate the ledger. It only confirms that no exact CREATE TABLE statement naming those tables appears in the stored migration statements under the tested pattern. Alternative origins remain possible: creation through a helper or differently named object, dashboard/manual DDL, restore, or external automation. Do not synthesize a bootstrap migration from this result.

The query was read-only. No schema, migration history, data, order, wallet, supplier, or price state was changed.


## Recovered initial-policy chronology — 2026-12-19

Prior-conversation review establishes the Nov 4 policy names and predicates, supplementing this name-match audit:

- `Read own profile`, `Update own profile`, `Read own orders`, `Create own orders`, and `Read own transactions` were created in the Nov 4 bootstrap.
- The wallet permission fix later on Nov 4 created `Users can view their own wallet`; `20261105004511` dropped it.
- `20261105004527` replaced `Create own orders` with `Create own pending orders`; `20261108125319` dropped that pending-only INSERT policy.
- The current read-only catalog still contains `Read own orders`, `Read own profile`, `Update own profile`, `Read own transactions`, and `Read own wallet`.
- Current absence of `profiles_select_own` and `profiles_update_own` (created by `20261105204716`) and the current wallet policy's different name remain unexplained by the reviewed tracked migration bodies. Do not infer the cause or edit policies.

See `PRE_LEDGER_CHAT_BOOTSTRAP_EVIDENCE.md` for the full conversation/ledger/catalog cross-check. The recovered conversation is a summarized record, not the verbatim SQL editor transcript.
