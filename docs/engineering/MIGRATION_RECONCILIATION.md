# Supabase Migration Reconciliation

**Status: PARTIALLY RECONCILED — all 291 exact production migration bodies archived; historical blank-database replay remains blocked**

**Latest verified snapshot:** 2026-12-24 (historical sections retain their original evidence dates)

## Evidence collected

The production Supabase project `Baran-Game` (`yabpmdzsiuyxxkcqakfs`) was checked using the read-only migration-history listing. The GitHub `main` branch was checked using its complete recursive file tree.

| Check | Result |
| --- | ---: |
| Local SQL files under `supabase/migrations` | 123 |
| Applied versions returned by production migration history | 278 |
| Unique local timestamp prefixes | 118 |
| Local timestamp prefixes duplicated | 5 |
| Local prefixes exactly matching a production version | 0 |
| Local filenames with a logical name match to a production migration but a different version | 101 |

The five duplicate local prefixes are:

- `20261117210000`: `baro_player_id_confirmation_and_status_notifications`, `customer_account_controls`
- `20261127000100`: `homscard_automatic_game_cost_mappings`, `homscard_variable_order_lifecycle`
- `20261127000200`: `homscard_fixed_order_lifecycle`, `new_syp_currency_and_homscard_prices`
- `20261202100000`: `allow_telecom_product_category`, `homscard_catalog_purchase_controls`
- `20261202120000`: `manager_selected_storefront_categories`, `retire_legacy_supplier_adapters`

Several local filenames have names that correspond to applied production migrations but use a different timestamp. Examples include the BARO manual-fulfillment group, HomsCard lifecycle/pricing migrations, telecom category/catalog controls, and selected storefront categories.

## What this means

Supabase migration history is version/timestamp-based. Matching migration names do not prove that local and remote versions are equivalent. The observed mismatch does **not** by itself prove that the live schema is damaged, but it means the repository cannot currently be treated as a trustworthy source of pending production migrations.

A routine `supabase migration up`, `db push`, `migration repair`, mass rename, deletion, or reapplication could cause duplicate DDL, missing changes, or an incorrect migration ledger.

## Safety actions already taken

- No production migration was applied, repaired, deleted, renamed, or rewritten during this investigation.
- No customer, wallet, order, finance, or supplier data was changed.
- A PR gate now blocks changes under `supabase/migrations/` until this reconciliation is completed.
- Edge Function type-checks and read-only database inspection remain available; they do not apply migrations.

## Required reconciliation procedure

1. Preserve a verified database backup and export the complete production migration history.
2. Recover the exact SQL associated with all 278 applied production versions where possible.
3. Build a reviewed mapping from each local migration file to its actual applied production version using SQL content and schema effects—not filename similarity alone.
4. Identify production-only migrations missing from GitHub and local-only migrations that have no applied version.
5. Compare the resulting migration sequence with the live schema and Supabase migration ledger.
6. Agree on a canonical repository baseline that preserves applied history. Do not rewrite applied version identifiers just to make filenames look sequential.
7. Test the reconciliation on an isolated database/branch, then review the exact diff and recovery plan before any production ledger change.
8. Remove the migration freeze only after the mapping and rehearsal are approved.

**Do not bypass the migration guard by changing the workflow or moving SQL files elsewhere.** Any DDL change must wait for this reconciliation.


---

## Read-only refresh — 2026-12-12

The production migration ledger and the complete GitHub `main` tree were re-read on 2026-12-12. These are counts of identifiers and filenames only; they do **not** establish SQL-content equivalence.

| Check | 2026-12-11 snapshot | 2026-12-12 read-only refresh |
| --- | ---: | ---: |
| Production applied migration versions | 278 | 279 |
| Local SQL files | 123 | 123 |
| Unique local timestamp prefixes | 118 | 118 |
| Duplicate local timestamp prefixes | 5 | 5 |
| Local prefixes also present in production | 0 | 21 |
| Production versions without a local prefix | 278 | 258 |
| Local unique prefixes without a production version | 118 | 97 |
| Local filenames whose logical name matches a production migration name | 101 | 74 |
| Of those logical-name matches, with a different version | 101 | 53 |

The 21 shared version prefixes and 74 logical-name matches are not proof that local SQL content equals the SQL originally applied in production. In particular, 53 local files have a logical-name match under a different production version. Five local timestamp prefixes remain duplicated. The production ledger also contains 258 versions with no corresponding local timestamp prefix.

The newest production version returned is `20261212000312` (`fix_homscard_checkout_fresh_catalog_cost`); the newest local SQL filename remains `20261209180000_admin_users_self_rls_for_inspector.sql`.

### Reconciliation consequence

The migration freeze remains in force. Do not treat the 21 shared prefixes as permission to run migrations, and do not resolve the 53 version drifts by renaming files or editing the workflow guard. The next valid step is still to recover/compare the exact SQL and schema effects for the production versions, then rehearse the canonical baseline on an isolated database before any production ledger change.


## Expanded name reconciliation — 2026-12-12

A second read-only pass normalized both sides' logical migration names by removing a leading or trailing 14-digit timestamp. This catches production names that embed the local filename timestamp in the logical name. It is still a filename/name comparison only; it does not compare SQL bodies.

| Normalized-name comparison | Count |
| --- | ---: |
| Production migrations | 279 |
| Local SQL files | 123 |
| Unique local timestamp prefixes | 118 |
| Local files matched to one production logical name | 93 |
| Matched pairs with the same version identifier | 21 |
| Matched pairs with different version identifiers | 72 |
| Local files with no normalized-name match | 30 |
| Production migrations with no normalized-name match | 186 |
| Duplicate local timestamp-prefix groups | 5 |

The 93 normalized matches are one-to-one by logical name in this snapshot. This is stronger filename evidence than the earlier exact-name-only comparison, but still does not establish that the SQL contents are identical or that each production migration was applied from the corresponding local file.

### Reconciliation worklist

- **21 same-version/name pairs:** candidate exact-history matches; still require SQL-body verification.
- **72 same-name/different-version pairs:** high-priority version-drift review. Compare the local SQL body to the deployed SQL source or recover the original applied migration body before proposing any ledger mapping.
- **30 local-only files:** determine whether each is unapplied, folded into another production migration, superseded, or intentionally retired. Do not apply automatically.
- **186 production-only migrations:** recover their SQL source from repository history, deployment artifacts, backups, or reviewed schema change records. Some production names may refer to historical files whose current local name has changed; search the complete Git history before classifying them as missing code.
- **5 duplicate local timestamp groups:** retain both files during investigation. Resolve only after the actual applied migration mapping is established; do not rename based on ordering assumptions.

### Current decision

The migration freeze remains active. This expanded mapping is an investigation aid, not authorization for `migration repair`, `db push`, timestamp renaming, or production DDL.


---

## HomsCard-focused semantic audit — 2026-12-12

This pass compares the live function definitions with selected local migration files. It is stronger than filename matching, but it still does not recover the exact SQL body originally applied for every production version.

### Expanded filename normalization

The prior pass removed a 14-digit prefix and a 14-digit suffix. A further pass also removes an 8-digit trailing date suffix used by some production migration names.

| Measure | Result |
| --- | ---: |
| Production migrations | 279 |
| Local SQL files | 123 |
| Normalized logical-name candidate matches | 105 |
| Candidate matches with the same version | 21 |
| Candidate matches with different versions | 84 |
| Local files without a normalized-name match | 18 |
| Production migrations without a normalized-name match | 174 |

This is only a candidate map. It does not prove SQL equivalence, deployment order, or that a local-only file was never applied under a different production name.

### HomsCard / supplier / checkout / catalog / Free Fire subset

Using those terms as a broad filter:

| Measure | Result |
| --- | ---: |
| Relevant local files | 55 |
| Relevant production migrations | 83 |
| Normalized-name candidate matches | 49 |
| Same-version candidate matches | 14 |
| Different-version candidate matches | 35 |
| Local-only names | 6 |
| Production-only names | 34 |

Local-only names in this subset:

- `hide_excluded_freefire_memberships`
- `homscard_automatic_game_cost_mappings`
- `catalog_visibility_without_purchase`
- `secure_freefire_fixed_checkout`
- `homscard_selected_checkout_safety_gates`
- `isolate_freefire_launch_controls`

Production-only supplier/HomsCard-related names include:

- `prepare_supplier_api_automation_framework_20261109`
- `add_supplier_integration_simulation_and_private_policies_20261109`
- `add_supplier_health_and_balance_alert_pipeline_20261109`
- `add_idempotent_supplier_order_dispatch_and_finalize_20261109`
- `harden_supplier_dispatch_idempotency_20261109`
- `secure_supplier_refund_authorization`
- `supplier_product_input_schema`
- `require_ready_supplier_before_wallet_charge`
- `link_wallet_payments_and_gate_supplier_fulfillment`
- `ensure_new_homscard_products_are_auto_priced`
- `baran_homscard_catalog_sync_foundation`
- `schedule_baran_homscard_catalog_sync_30m`
- `fix_baran_homscard_catalog_sync_signature_body`
- `baran_homscard_catalog_change_events`
- `fix_homscard_health_notification_uuid_cast`
- `clarify_homscard_prepare_block_reason`
- `fix_homscard_balance_snapshot_notification_uuid`
- `treat_homscard_low_balance_as_alert_not_block`
- `shorten_homscard_first_reconciliation_delay`
- `fix_homscard_checkout_fresh_catalog_cost`

The remaining production-only names in the filtered set relate to the earlier product catalog, supplier-cost snapshots, supplier input schemas, wallet/fulfillment gates, and retired SyriaMarket catalog pipeline. Their exact SQL sources still need recovery.

### Confirmed semantic conflict — do not apply the local safety-gate file as-is

The local file `20261208190000_homscard_selected_checkout_safety_gates.sql` is not present in the production migration ledger by normalized name. Its proposed `baran_homscard_selected_purchase_allows` definition requires the latest balance snapshot status to be exactly `ok` and the balance to exceed the configured threshold.

The live production function `baran_supplier_prepare_order` currently accepts a fresh balance snapshot with status `ok` **or** `low`, then separately checks whether the balance is sufficient for the estimated order cost. Production history also contains `20261202231317_treat_homscard_low_balance_as_alert_not_block`.

Therefore, applying the local safety-gate file unchanged could turn the low-balance threshold from an alert into a hard checkout block, even where the supplier has enough balance for the specific order. This would contradict the live production behavior. Do not apply that local file unchanged.

### Live checkout guard inventory

Read-only inspection of the live definitions established:

- `baran_create_homscard_selected_order` calls `baran_homscard_selected_purchase_allows` before audit, catalog-cost, pricing, wallet, and supplier-preparation checks.
- The live `baran_homscard_selected_purchase_allows` currently checks the store, supplier, and product control rows plus integration/execution/connection/path readiness. It does not include a game-scope control or an explicit freshness comparison.
- `baran_supplier_prepare_order` independently requires `connection_status='ready'`, a balance snapshot no older than ten minutes, status `ok` or `low`, and enough balance to cover the estimated cost. It does not explicitly compare `last_health_check_at` to a freshness window.
- The current purchase-control rows for store checkout, HomsCard, Free Fire, PUBG, and Jawaker were all enabled at the read-only inspection. No control values were changed.

This identifies a candidate guard-consistency gap, not authorization to edit the live checkout path. Any correction must preserve the production low-balance alert-not-block policy and be tested against Free Fire, PUBG, telecom, and variable-quantity checkout paths before deployment.

### Existing service-only balance RPCs

The live database already has these service-role-only functions:

- `baran_homscard_admin_monitor_snapshot()`: read-only access to the supplier configuration, recent balance snapshots, and health/balance events.
- `baran_supplier_record_balance(...)`: records a balance snapshot, sets `ok` / `low`, updates the balance timestamp, and emits low-balance notifications.
- `baran_supplier_record_health_check(...)`: updates health timestamp and connection status, records a durable health event, and emits state-change notifications.

The first function is a read interface, not an atomic polling-slot claim. The other two record outcomes, not a pre-request claim. A safe five-minute poll still needs a narrow service-role-only atomic claim interface with a separate attempt timestamp; it must not write a fake successful balance merely to claim a slot.

### Current production state and decision

At the latest read-only check, the stable reconciler was deployed as Edge Function version 4. The balance poller is inactive. The HomsCard API configuration remained `ready`, with no stored error, while its last balance/health timestamps were `2026-12-12 00:33 UTC`, older than the ten-minute checkout freshness window.

The migration freeze remains active. The next valid database change is a narrowly scoped, reviewed service-only poll-claim migration, but only after the production migration baseline and the HomsCard migration semantics above have been reconciled. Do not weaken the guard, reinterpret low balance as a hard block, or bypass the migration gate.


## Exact SQL-body recovery evidence — 2026-12-12

A read-only inspection of `supabase_migrations.schema_migrations` found that production retains the original SQL text in the `statements` array.

| Production ledger check | Result |
| --- | ---: |
| Applied migration rows | 279 |
| Unique version identifiers | 279 |
| Rows with exactly one stored statement | 279 |
| Distinct SQL bodies | 278 |
| Duplicate SQL bodies | 1 |
| Total stored SQL text | 979,551 characters |

The one duplicate SQL body belongs to two separate historical versions:
- `20261112195850:index_payment_provider_control_audit_user`
- `20261112195858:index_payment_provider_controls_updated_by`

### Exact local-to-production comparison

Each local file was compared against the actual stored production statement text, using exact text equality after joining the stored statement array with a newline. This is stronger than filename, timestamp, byte-size, or MD5-only comparison.

| Local file comparison | Count |
| --- | ---: |
| Local SQL files | 123 |
| Exact SQL-body matches to production | 72 |
| Of those: normalized logical-name matches | 61 |
| Of those: exact-body matches under a different logical name | 11 |
| Local files with no exact production SQL-body match | 51 |
| Same normalized logical name but different SQL body | 32 |
| No normalized logical-name match and no exact body match | 19 |

One verified example: local file `20261116123452_baro_customer_manual_orders_and_admin_quotes.sql` exactly matches production version `20261116181942` byte-for-byte at the SQL text level, even though its local timestamp prefix differs. The comparison used the complete SQL body, not the filename.

### Recovery path

The production ledger now provides the authoritative source needed to reconstruct the applied migration history without changing production:

1. Read all 279 `version`, `name`, and `statements` rows through the existing read-only database connection.
2. Generate canonical local migration files using each exact production version/name/body.
3. Move the current 123 local files to an archive outside `supabase/migrations` before rebuilding the canonical folder. Preserve all 51 unmatched bodies for review; do not silently discard or apply them.
4. Verify that every canonical file's SQL text exactly equals its production statement, and that the local applied-version set equals the production ledger set.
5. Keep any genuine pending local changes separate until reviewed and converted into new, uniquely versioned migrations.

This is a repository-history recovery only. It must not run `db push`, `migration repair`, DDL, or any production write. The migration freeze remains active until the recovered branch passes exact-content verification and normal PR checks.


---

## Exact production SQL recovery snapshot — 2026-12-12

A non-deployable evidence snapshot has now been created at `supabase/migration-recovery/production/`. It was extracted read-only from the production `supabase_migrations.schema_migrations.statements` array.

| Verification | Result |
| --- | ---: |
| Production ledger rows extracted | 279 |
| Canonical version/name pairs | 279 |
| Exact SQL files recovered | 279 |
| Total recovered SQL characters | 979,551 |
| Largest single SQL body | 31,406 characters |
| SHA-256 values generated by PostgreSQL over the exact stored SQL text | 279 |
| Production writes or migration-ledger edits | 0 |

The manifest at `supabase/migration-recovery/manifest.json` records each exact production version, logical name, canonical filename, character count, and SHA-256 digest. The digest was calculated in PostgreSQL over the same UTF-8 SQL text used to create each recovered file.

A Node regression test verifies that:
- all 279 recovered files exist with exactly the manifest filenames;
- every file has the recorded character count;
- every file's SHA-256 matches the digest captured from the production ledger.

**Important boundary:** this is a recovery/evidence directory, not `supabase/migrations`, and the SQL files must not be executed from this location. The existing 123 deployable local migration files and the migration-freeze workflow are unchanged. This snapshot does not yet reconcile the deployable migration directory and does not authorize a migration, `db push`, `migration repair`, or any production DDL.

### Remaining reconciliation steps

1. Run the exact-content regression test and review the recovered snapshot.
2. Build the one-to-one mapping from the existing 123 local files to these 279 production bodies, preserving unmatched local files for investigation.
3. Rehearse the canonical migration baseline on an isolated database without touching production.
4. Only after the mapping and rehearsal are reviewed, prepare a separate PR that restores the canonical deployable migration directory and replaces the temporary freeze with a manifest-enforced guard.


### Historical rename recovery — exact SQL source verified

The GitHub migration-path history contains explicit remove/add pairs. For seven pairs, the deleted source file was fetched from the parent commit and compared with the current replacement file. The Git blob SHA is identical, proving byte-for-byte SQL identity rather than just a matching filename.

| Previous filename prefix | Current filename prefix | Migration | Identical blob SHA |
| --- | --- | --- | --- |
| `20261202110000` | `20261202065218` | `homscard_usd_precision_and_finance` | `6f5246e6355ecad177b5fc89b542d98d0a08380f` |
| `20261202100000` | `20261202065022` | `homscard_selected_product_checkout` | `d6c0c08b4d5d746e1ff8c05fd47b8550ff086b52` |
| `20261202090000` | `20261202065019` | `homscard_telecom_auto_pricing` | `58b17651db1a980dd565e24815228dcc60b42fab` |
| `20261203173400` | `20261203173014` | `backfill_homscard_product_syp_price_floor` | `b4b88f8be97b0ad7ab268f04bb9bc6c9477fd8da` |
| `20261203180000` | `20261203172951` | `preserve_homscard_product_syp_price_floor` | `ce21d05f3c821e2d477b21a9d280b6ea0912bb1b` |
| `20261203173200` | `20261203173203` | `preserve_homscard_order_syp_price_floor` | `8109d732fec6fb2c77f051cacebede624fdbf9f2` |
| `20261118152000` | `20261118163001` | `baro_order_finance_integrity` | `da47bbb1232637eadc4c2b08f9948225f83c37cc` |

These seven are verified historical renames, not SQL changes. Their current replacement filenames match the production migration versions. They are part of the 21 same-version candidates and should not be counted as unexplained version drift.

This proves that at least seven historical migration sources are recoverable exactly from GitHub history. It does **not** resolve the remaining 84 different-version name matches or the 174 production-only names. Those still require their own source recovery or schema-effect comparison. No migration ledger or database state was changed during this recovery.


---

## Isolated clean-room replay finding — 2026-12-12

The 279 recovered production SQL bodies were tested in a fresh local Supabase/PostgreSQL 17 environment. The local stack was started with an empty migration directory; `pg_cron` was disabled before the recovered files were copied or applied. No production credentials were used, and no production request or database write was made.

The replay stopped at the first production migration:

`20261105004511_tighten_barangame_security_and_indexes_20261105.sql`

That migration begins by revoking privileges on these existing tables:

- `public.orders`
- `public.profiles`
- `public.wallet_transactions`
- `public.wallets`

It also references existing functions `public.handle_new_user()` and `public.rls_auto_enable()`. On a completely fresh Supabase database, the first failure is:

`ERROR: relation "public.orders" does not exist (SQLSTATE 42P01)`

### Finding

The 279-row production migration ledger is **not a complete clean-install history by itself**. At least the core BARAN schema existed before the first tracked production migration or was installed through an untracked bootstrap process. The repository currently has no source file that creates `public.orders`; the tracked local migration history begins later, and `supabase/sql` contains only later operational SQL.

This explains why replaying the recovered 279 migrations from an empty database fails even though every recovered SQL body matches the production ledger exactly. It does not indicate that the live production tables are missing.

### Required missing artifact

Before any canonical baseline rebuild or production DDL, recover the **pre-ledger bootstrap schema** that existed immediately before the first tracked production migration on 2026-11-05. Suitable evidence would be a schema-only backup/export from that point, an original bootstrap SQL file, or a verified database backup from before the first tracked migration.

A current schema dump is not a substitute for that historical baseline: it already includes the effects of the 279 later migrations, so replaying those migrations over it would create conflicts and would not reproduce the original sequence.

### Decision

- Keep the migration freeze active.
- Do not synthesize `public.orders`, profiles, wallets, or other base tables from guesses.
- Do not replay the 279 files from an empty database again until the pre-ledger bootstrap is recovered.
- Do not run `db push`, `migration repair`, or production DDL as a workaround.
- The HomsCard balance-poller migration remains staged only; it cannot be deployed until the migration baseline is reconciled.



## Production ledger SQL recovery — 2026-12-12

A read-only export from production `supabase_migrations.schema_migrations` confirmed that all 279 applied rows contain exactly one non-empty SQL statement (979,551 total SQL characters). The exact statement bodies have been archived outside the active migration directory at `supabase/migration-recovery/production-ledger/`.

Verification performed against the Git object database:

- 279 production ledger rows exported.
- 279 archived SQL files present.
- Each archived file's Git blob SHA-1 was independently calculated from the production statement body and matched the archived Git blob SHA-1: **279/279 exact matches**.
- The active `supabase/migrations/` directory was not changed; it still contains 123 files.
- No SQL was executed, no migration ledger row was modified, and no schema or application data was changed.

The companion inventory is `docs/engineering/production-migration-ledger-manifest.json`. It records each production version/name, statement count, character count, and MD5 inventory fingerprint.

**Important limitation:** this archive recovers the SQL bodies for the 279 recorded migrations. It does not recover the pre-migration bootstrap schema that existed before the first recorded migration, and it does not prove a clean-room replay can start from an empty database. The migration freeze remains active. Do not move these archive files into `supabase/migrations/`, run them, use `migration repair`, or change the production ledger as part of this recovery step.


---

## Exact production ledger refresh — 2026-12-21

A read-only export from the live `supabase_migrations.schema_migrations` table recovered the three production migrations missing from the 2026-12-12 archive. After the HomsCard full-catalog registry migration was applied, the live ledger contains **283** rows. The recovery archive now contains the exact stored SQL body for all 283 rows, with each version, name, character count, and SHA-256 recorded in `supabase/migration-recovery/manifest.json`.

The HomsCard full-catalog migration was applied as version `20261221233259` (`homscard_full_catalog_import_20261222140000`) after the current-production-schema disposable clone workflow successfully restored and exercised the candidate. The live schema was then checked read-only: the registry table and both service-role RPCs exist; RLS is enabled; `anon` and `authenticated` have no table read access; only `service_role` has RPC execution grants.

**Important remaining boundary:** this recovers the exact applied production ledger; it does not make the 123-file `supabase/migrations/` directory a canonical replay source, and it does not reconstruct the pre-ledger bootstrap schema. The historical blank-database replay workflow must remain blocked until that baseline is independently recovered. Do not use `db push`, `migration repair`, mass renames, or reapply historical SQL as a shortcut. For future additive work, validate against the current production schema clone and record the exact applied migration body in the recovery archive.


---

## Exact production ledger recovery — 2026-12-24

A fresh read-only comparison against the live production project `yabpmdzsiuyxxkcqakfs` found eight production migration versions added after the 2026-12-21 archive snapshot. The exact SQL bodies were recovered directly from the `statements` array in `supabase_migrations.schema_migrations`, not reconstructed from names or current schema effects.

The eight recovered versions are:

| Version | Production migration name | SQL characters |
| --- | --- | ---: |
| `20261222002527` | `fix_homscard_balance_poll_five_minute_cadence` | 3,158 |
| `20261222003509` | `prepare_freefire_new_homscard_gems_20261222` | 16,074 |
| `20261222005849` | `notify_admin_when_homscard_balance_increases` | 4,017 |
| `20261222153513` | `allow_explicit_manual_pubg_price_decreases` | 2,193 |
| `20261222181819` | `telecom_150_pricing_contract_20261222` | 6,804 |
| `20261222181909` | `fix_telecom_order_price_snapshot_branch_20261222` | 2,403 |
| `20261224164352` | `retire_legacy_baro_coupon_triggers_20261224` | 767 |
| `20261224184213` | `baran_club_controls_and_admin_pause_rpc` | 4,663 |

Each body was archived under `supabase/migration-recovery/production-ledger/`. The manifest was updated to 292 entries and includes SHA-256 fingerprints calculated from the exact UTF-8 SQL text. All eight recovered fingerprints and character counts were independently compared with PostgreSQL's `extensions.digest(convert_to(statements[1],'UTF8'),'sha256')` and `length(statements[1])`; all eight matched.

The full live ledger aggregate was also checked read-only:

- 292 rows and 292 distinct versions.
- 292 total SQL statements; every row contains exactly one non-empty statement.
- 1,079,029 total SQL characters.
- First version: `20261105004511`.
- Latest version: `20261224221501`.
- Recovery manifest: 292 entries, matching the production row count.

No SQL from these eight recovered migrations was executed during the archive recovery. The later, separately authorized finance migration is documented below.

### Remaining release blocker

The exact applied production ledger is now fully archived. This resolves the eight-row archive gap, but it does **not** resolve the separate clean-install baseline problem documented above: the original pre-ledger bootstrap schema is still missing, and the active `supabase/migrations/` directory is still not a canonical replay source.

Therefore:

- Keep the migration freeze active.
- Do not copy recovered historical files into `supabase/migrations/`.
- Do not run `db push`, `migration repair`, or replay the archive against an empty database.
- Continue with read-only schema comparison and recovery of the pre-2026-11-05 bootstrap evidence.
- The finance migration below was rehearsed against an isolated clone of the current production schema before its one-off application. Any future migration requires its own explicit authorization and isolated rehearsal.


### Controlled finance migration — applied 2026-12-24 UTC

The owner explicitly authorized this specific additive finance migration and the coordinated Edge Function rollout. The migration was applied through Supabase migration management after the read-only production-schema export was restored into a disposable local Supabase project and the HomsCard, telecom, and finance candidates passed there. It was not applied with `db push`, `migration repair`, or by replaying the historical archive.

| Field | Verified value |
| --- | --- |
| Version | `20261224221501` |
| Name | `separate_supplier_cost_fx_from_retail_rate` |
| SQL characters | 24,417 |
| SHA-256 | `ef7fdc611ca211b235f46da0ad1f375310986794ae8b2a870667b3986ff2346e` |
| Archive | `supabase/migration-recovery/production-ledger/20261224221501_separate_supplier_cost_fx_from_retail_rate.sql` |

The migration adds immutable order-time supplier-cost FX evidence, uses the verified market rate for supplier-cost accounting, keeps saved SYP retail prices independent of FX, and provides explicit per-product admin price approval. HomsCard fixed, variable, and wallet product orders are SYP-only at the gateway and the database's BEFORE INSERT order snapshot trigger, before wallet debit.

Post-application verification:
- The live ledger contains 292 distinct migrations and 1,079,029 SQL characters.
- All 13 historical orders remain without a new FX snapshot; no historical order was backfilled.
- Counts remain 13 orders, 13 fulfillment rows, and 53 active visible products with saved prices.
- Legacy `store_settings.market_exchange_rate` and `fx_buffer_percent` fields remain stored for compatibility but are no longer used by the active finance, quote, or selected-checkout paths.
- The existing FX refresh job was invoked once after deploying the new rate function. It recorded market sell rate 144 new SYP (14,400 old SYP), with Liraty and LiraScope agreeing at 0.0000% divergence; snapshot time and last-success time match. No retail price, wallet, order, or supplier balance was changed by this refresh.
- Edge Functions deployed: `baran-fx-rates` v5, `baran-admin` v90, `baran-homscard-connector` v39, and `baran-order-gateway` v89. JWT verification settings were preserved.

This is a narrow, owner-authorized exception for one additive finance migration. It does not recover the missing pre-2026-11-05 bootstrap schema, lift the historical migration freeze, authorize replay of archived files, or permit other production DDL.
