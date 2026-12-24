# Pre-ledger Bootstrap Schema — Evidence Addendum

**Snapshot date:** 2026-12-12  
**Status:** BLOCKED — read-only investigation; no production DDL authorized.

This document records additional evidence gathered after recovery of the 279 production migration SQL bodies. It distinguishes live-schema facts from historical facts that remain unproven.

## Confirmed production facts

The production project is PostgreSQL 17.11. The applied migration ledger contains 279 versions, beginning with `20261105004511` and ending with `20261212000312`.

Read-only inspection confirmed that the first migration references pre-existing objects rather than creating the core application baseline:

- Tables: `public.orders`, `public.profiles`, `public.wallet_transactions`, `public.wallets`.
- Functions: `public.handle_new_user()`, `public.rls_auto_enable()`.
- It revokes table/function privileges and modifies a wallet policy, then creates indexes on existing `orders` and `wallet_transactions`.

Exact anchored searches across all 279 stored SQL bodies found no `CREATE TABLE` statement for those four core tables and no `CREATE FUNCTION` statement for `public.rls_auto_enable()`.

The current database still has the following baseline-related objects:

- `auth.users` trigger `on_auth_user_created`, which invokes `handle_new_user()`.
- Event trigger `ensure_rls`, enabled for `ddl_command_end` and tagged for `CREATE TABLE`, `CREATE TABLE AS`, and `SELECT INTO`; it invokes `rls_auto_enable()`.
- The current `handle_new_user()` definition inserts into `profiles`, `wallets`, and `customer_loyalty`.
- Current core-table policies and triggers have accumulated over the subsequent migration history and must not be mistaken for their pre-ledger state.

## First-touch migration map

The following first tracked changes are useful constraints when reconstructing the earlier baseline:

| Version | First tracked change to an existing core object |
| --- | --- |
| `20261105004511` | Revokes privileges; drops an existing wallet policy; creates user indexes |
| `20261105004527` | Replaces the order insert policy |
| `20261105004548` | Adds nonnegative USD/SYP wallet balance constraints |
| `20261105201020` | Adds exchange-rate and price-snapshot columns to orders |
| `20261105204716` | Adds profile phone field and profile policies |
| `20261108125936` | Adds order idempotency/payment fields and order linkage on wallet transactions |
| `20261108212245` | Adds deposit idempotency linkage to wallet transactions |
| `20261121154653` | Replaces `handle_new_user()` to also create loyalty accounts |

This map does not reveal the original definitions of the tables, columns, policies, indexes, constraints, or function bodies before those changes. In particular, the first migration's `DROP POLICY IF EXISTS` statement proves neither the original policy definition nor that the policy existed in every environment.

## Historical facts still missing

No verified pre-ledger schema-only export, bootstrap SQL file, or backup from immediately before the first tracked migration has been recovered from GitHub history or the current migration ledger.

A current schema dump can document today's schema, but cannot establish the historical baseline because it already contains the effects of the 279 tracked migrations.

The current schema inventory, current triggers, policies, grants, and function definitions are evidence for the live state only. Any reverse-engineered baseline must be labelled as a hypothesis until corroborated by a dated backup/export or an original bootstrap artifact.

## Backup investigation notes

Supabase's current backup documentation states that projects on PostgreSQL 15.8.1.079 and newer use physical backups by default. The project is on PostgreSQL 17.11, so dashboard backups may be restore-only physical backups rather than downloadable SQL files. The Dashboard's **Database → Backups** page is still the authoritative place to inspect available dates, retention, and restore-to-new-project options.

If a physical backup is available from the relevant pre-ledger period, restoring it to a **new isolated project** is the preferred evidence path; do not restore over production. If only a current backup exists, it may help preserve the live state but does not recover the pre-ledger schema.

A logical dump made now with Supabase CLI / `pg_dump` can preserve the current schema for future analysis, but it is not a historical bootstrap recovery. Supabase documents separate role, schema, and data dumps; backup artifacts must be stored privately and never committed to a public repository.

References:
- https://supabase.com/docs/guides/platform/backups
- https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore
- https://supabase.com/kb/troubleshooting/download-logical-backups

## Safe next steps

1. Inspect the Dashboard backup inventory and determine whether any backup predates `2026-11-05 00:45 UTC`.
2. If a suitable backup exists, restore it to a new isolated project only; export schema and compare the four core tables plus `handle_new_user()`, `rls_auto_enable()`, their triggers, grants, and policies.
3. If no suitable backup exists, continue searching external/private deployment artifacts for the original bootstrap SQL or initial database export.
4. Maintain a separate evidence matrix with columns `object`, `current definition`, `first tracked change`, `pre-ledger evidence`, and `confidence`.
5. Only after a dated baseline is verified should clean-room replay be attempted.

## Explicit prohibitions

- Do not run `db push`, `migration repair`, or any migration against production.
- Do not synthesize core table DDL from the current schema and call it historical.
- Do not restore a backup over production.
- Do not change HomsCard checkout, prices, balances, wallets, or supplier state as part of this investigation.
- Keep the migration freeze active until the baseline and full replay are independently verified.


---

## Production-ledger expansion verification — 2026-12-24

The production migration ledger now contains 291 distinct versions (not 279). Eight exact SQL bodies added after the 2026-12-21 archive snapshot were recovered directly from `supabase_migrations.schema_migrations.statements[1]` and archived with PostgreSQL-verified SHA-256 digests. The complete archive contains 291 files and 1,054,612 SQL characters.

The pre-ledger search was repeated against **all 291 live ledger statements**, not only the earlier 279-row snapshot. Read-only PostgreSQL regular-expression checks returned zero exact creation matches for:

- `public.orders`
- `public.profiles`
- `public.wallets`
- `public.wallet_transactions`
- `public.rls_auto_enable()`

This reinforces the earlier finding: the first tracked migration expects core tables and functions to exist already, and the later eight migrations do not supply the missing bootstrap definitions. It still cannot exclude dynamic SQL, renamed objects, manual/dashboard DDL, restore, or external automation.

The archive expansion does not change the historical-baseline requirement. No dated pre-2026-11-05 bootstrap artifact has been found in the repository or migration ledger. The migration freeze remains active; no candidate baseline was synthesized and no production DDL/DML was run.


---

## Live-catalog baseline reconstruction — alternative to restoring an old backup (2026-12-24)

The recovery path is now explicitly based on the **current production catalog**, not on reverting the application or restoring an older database image.

A read-only catalog inventory was taken from the live project `yabpmdzsiuyxxkcqakfs`. Current observed scope:

| Object | Live count / detail |
| --- | ---: |
| Public tables | 75 |
| Public columns | 743 |
| Public constraints | 439 (75 primary keys, 113 foreign keys, 18 unique, 233 checks) |
| Public indexes | 228 |
| Public functions / overloads | 143 |
| Public non-internal triggers | 48 |
| Public RLS policies | 74 |
| Public sequences | 5 |
| Public views / materialized views | 0 / 0 |

The database also has application/platform schemas beyond `public`, including `private` (14 tables), `baran_private` (1), `baran_private_backup` (3), `auth`, `storage`, `realtime`, `cron`, `net`, `vault`, and `supabase_migrations`. These must be inventoried separately with platform ownership respected; the baseline must not try to recreate Supabase-managed internals as application DDL.

### Reconstruction method

1. Treat the live catalog as the current-state specification. Extract exact column types, nullability, defaults, generated/identity attributes, constraints, indexes, table/column comments, RLS flags, policies, grants, sequences, custom types/domains, function definitions and settings, trigger definitions, and storage bucket configuration.
2. Keep Supabase-managed schemas and extension-owned objects out of the application baseline; record their required extensions and dependencies separately.
3. Compare each current catalog object with the 291 archived production migration bodies and the repository's active SQL. Mark each object as migration-derived, pre-ledger/bootstrap-origin, platform-managed, or unexplained drift. Do not invent historical SQL for objects whose origin cannot be proven.
4. Generate a **new declarative current-state baseline** in a separate recovery branch from the catalog export, with deterministic ordering and fingerprints. It represents the present production schema; it is not a replay of an old backup and must not be inserted into the active migration directory yet.
5. Validate the generated baseline by applying it only to an isolated empty PostgreSQL/Supabase-compatible database, then compare the resulting catalog with the captured production catalog. Require zero unexplained differences for app-owned objects before considering a controlled migration-freeze exit.
6. Separately test the proposed finance migration against an isolated clone of the current production schema. Do not run it on production during reconstruction.

### Safety boundary

This inventory was read-only. No schema, migration history, customer data, product price, wallet, order, finance record, supplier integration, or production setting was changed. Do not restore an older application or database version, do not edit the production migration ledger, and do not bypass the migration-freeze guard. The live-catalog baseline is a forward recovery path that preserves the current BARAN state.

---

## Current-state catalog capture and provenance scan (2026-12-24)

A machine-readable, read-only snapshot of the live `public` catalog is archived at:

`supabase/migration-recovery/live-catalog/production-public-catalog-2026-12-24.json`

It was extracted directly from PostgreSQL catalogs and includes relation definitions (75 relations / 743 columns), constraints (439), indexes (228), RLS state and policies (74), non-internal triggers (48, with trigger function definitions), public functions and overloads (143, with exact `pg_get_functiondef` output), sequence metadata (5), and explicit ACL/grant entries (1,435). The file is a current-state evidence snapshot, **not yet an executable bootstrap migration**. It deliberately does not attempt to recreate Supabase-managed schemas or roles.

### Production-ledger provenance scan

The 291 tracked production migration statements were scanned for each of the 75 current public tables:

- 57 tables have an exact `CREATE TABLE` mention in the tracked ledger.
- 18 current tables have no exact `CREATE TABLE` mention in those 291 statements. They are not thereby proven to be absent from all historical sources; they are marked as requiring pre-ledger/bootstrap provenance or further explanation.
- All 75 tables have at least one mention somewhere in the tracked migration SQL; a mention is not proof of original creation.
- The 18 no-exact-create tables are:
  `admin_audit_log`, `admin_users`, `admin_wallet_advances`, `baran_admin_memory`, `baran_staff_roles`, `customer_loyalty`, `deposit_requests`, `loyalty_tiers`, `loyalty_transactions`, `order_fulfillment`, `order_status_events`, `orders`, `profiles`, `store_announcements`, `supplier_products`, `suppliers`, `wallet_transactions`, and `wallets`.

### Next validation gates

The public and app-owned private-schema catalog dependencies (ownership, default privileges, schema ACLs, sequence ownership, function ACL signatures, and trigger enabled states) have now been captured. A review-only app-schema candidate has been generated. Remaining work is to verify the combined candidate in the new isolated local rehearsal and compare the resulting catalog in detail. Until structural and security metadata compare cleanly, the candidate must not be copied into `supabase/migrations/` or applied to production.


### Ownership and dependency metadata addendum

The snapshot now also records:
- Public schema owner and schema ACLs.
- Owner, persistence, relation kind, options, tablespace, and partition flags for all 80 public relations (75 tables plus 5 sequences); application relations are owned by `postgres`.
- All five public sequences and their ownership dependencies. Four are owned by table columns; `baran_member_number_seq` is standalone and must be preserved as such unless a verified dependency is found.
- 72 public-schema default-privilege ACL entries.
- Seven installed extensions and versions; no extension-owned object was identified inside the public schema by the catalog dependency scan.

This closes the catalog-capture fields needed to design a faithful application-schema reconstruction. It does **not** make a generated SQL baseline safe to run: role availability, Supabase-managed extension setup, platform defaults, and isolated round-trip comparison still need explicit validation.


### Review-only DDL candidate generated

A schema-only candidate was generated at:

`supabase/migration-recovery/live-catalog/production-app-schema-baseline.candidate.sql`

It contains 90 application tables across public/private/baran_private, their 881 columns, 511 constraints, 265 indexes, 150 functions, 85 RLS policies, and 49 triggers, plus sequence definitions. It excludes the three baran_private_backup tables and all row data. Identity-owned sequences are created by their identity columns and adjusted afterward; the standalone `baran_member_number_seq` is kept separate.

**This candidate remains review-only and is not approved for production.** It now reconstructs the captured public and private table/function/sequence grants, column grants, schema ACLs, public schema-scoped default privileges, and all four disabled public trigger states. Public relations and functions are created as `postgres`; the existing public schema owner is assumed to be `pg_database_owner`. It does not create Supabase-managed roles/schemas/extensions, include row data or live sequence positions, or restore the three backup-named tables in baran_private_backup.

The isolated rehearsal workflow has been added and is triggered by this PR; its result is not yet available at the time of this update. Do not treat static generation as validation, do not move this candidate into `supabase/migrations/`, and do not lift the migration freeze until the fresh local Supabase application and catalog comparison both pass.


### Trigger-state preservation

A final read-only trigger-state pass confirmed 49 application non-internal triggers: 48 public triggers (44 enabled, four disabled) and one enabled private trigger. The candidate now preserves the four disabled states instead of silently enabling them:

- leo_manual_orders.baro_coupon_completion_margin_guard
- leo_manual_orders.baro_manual_award_loyalty_points
- leo_manual_orders.baro_release_coupon_on_failed_order
- orders.baran_award_order_loyalty_points

This is essential: creating a trigger definition alone does not preserve its enabled/disabled state. The current-state rehearsal must verify both the 48 trigger definitions and the four disabled states before the candidate can be considered structurally faithful.
