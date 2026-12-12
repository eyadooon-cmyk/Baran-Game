# Supabase Migration Reconciliation — Required Before Further DDL

**Status: BLOCKED — read-only investigation only**

**Snapshot date:** 2026-12-11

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
