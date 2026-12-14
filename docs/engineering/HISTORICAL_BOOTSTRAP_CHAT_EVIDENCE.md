# Historical Bootstrap and Access-Control Chat Evidence

**Status:** Historical conversation evidence inventory — not bootstrap DDL.
**Prepared:** 2026-12-14. No production writes or schema changes were performed.

## Evidence classes
- Exact text recovered: statement is available verbatim in recovered conversation material.
- Summary only: event/object described, but original full SQL/message unavailable.
- Current catalog only: present-day state, not proof of original bootstrap.

## 2026-11-04 — initial Supabase setup
The recovered conversation summary records successful setup at 15:46:45 UTC and user confirmation that four tables appeared at 15:49:55 UTC.

Summarized original table definitions:
- profiles: id UUID primary key referencing auth.users(id) ON DELETE CASCADE; full_name text; created_at timestamptz DEFAULT now().
- wallets: user_id UUID primary key referencing auth.users(id) ON DELETE CASCADE; balance_usd numeric(12,2) DEFAULT 0; balance_syp numeric(14,2) DEFAULT 0; created_at timestamptz DEFAULT now().
- orders: id UUID primary key DEFAULT gen_random_uuid(); user_id UUID NOT NULL referencing auth.users(id); product_code text NOT NULL; player_id text; quantity integer DEFAULT 1 CHECK > 0; status text DEFAULT 'pending'; created_at timestamptz DEFAULT now().
- wallet_transactions: id UUID primary key DEFAULT gen_random_uuid(); user_id UUID NOT NULL referencing auth.users(id); amount numeric(12,2) NOT NULL; currency text CHECK IN USD/SYP; transaction_type text NOT NULL; description text; created_at timestamptz DEFAULT now().

The summary describes handle_new_user() inserting into profiles and wallets, plus on_auth_user_created AFTER INSERT on auth.users. The literal original CREATE TABLE/function/trigger SQL was not recovered byte-for-byte.

Initial policy names recorded: Read own profile; Update own profile; Read own wallet; Read own orders; Create own orders; Read own transactions. The summary says auth.uid() ownership predicates were used, but does not preserve all original role/command clauses or exact SQL.

## 2026-11-04 — wallet permission repair
Exact SQL text recovered:
```sql
GRANT SELECT ON TABLE public.wallets TO authenticated;
```
The associated summary records permission denied for table wallets, RLS remaining enabled, and a policy named Users can view their own wallet using auth.uid() = user_id. The full DROP/CREATE POLICY statement and exact execution timestamp were not recovered.

A later policy inventory around 22:21 UTC reportedly showed duplicate wallet read policies. The exact pasted inventory is unavailable; duplication is not grounds to drop a live policy.

## 2026-11-05 — deposit request service-role read
Exact SQL text recovered:
```sql
GRANT SELECT ON TABLE public.deposit_requests TO service_role;
```
The summary records successful execution (Success. No rows returned.) and subsequent restoration of an admin control requiring server-side reads. This is a narrow read grant.

## 2026-11-06 — admin/profile and monitoring errors
The summary records a baran-admin profiles read failure around 15:01 UTC and a 403 involving admin_monitor_snapshot around 15:26 UTC. Permission/cron fixes are summarized, but exact SQL and complete role context are unavailable. Do not synthesize grants from these summaries.

## Provenance cross-check
- First tracked migration 20261105004511 proves orders, wallet_transactions, profiles, and wallets existed when it ran; it does not contain their original CREATE TABLE statements.
- That migration revokes browser-role EXECUTE on pre-existing zero-argument handle_new_user() and rls_auto_enable(), and drops wallet policy Users can view their own wallet with IF EXISTS. This does not prove the policy's earlier definition.
- Migration 20261121154653_create_loyalty_account_for_new_auth_users.sql later adds customer_loyalty provisioning to handle_new_user(); do not backdate that behavior into the initial setup.
- Current production RLS, functions, grants, triggers, and catalog metadata are present-day evidence only.

## Exact production-ledger recovery discovered 2026-12-14
The repository already contains an evidence-only recovery snapshot extracted read-only from production `supabase_migrations.schema_migrations` on 2026-12-12:
- 279 applied production versions and 279 recovered SQL files.
- 279 per-file SHA-256 digests and character counts in `supabase/migration-recovery/manifest.json`.
- A regression test at `tests/migration-recovery.test.mjs` verifies the archive filenames, character counts, digests, and the local-file comparison.
- Exact SQL-body comparison found 72 of 123 current local migration files in the production ledger; 51 local files remain unmatched and must be preserved for review.
- The archive is evidence-only. It is not the deployable `supabase/migrations` directory and must not be executed from its current location.

The isolated replay workflow `.github/workflows/migration-replay-rehearsal.yml` verifies all 279 archived files, but deliberately skips database startup/replay unless a verified pre-ledger schema export exists at `supabase/migration-recovery/pre-ledger-schema.sql`. That file is currently absent. Therefore the replay is not ready and must not be dispatched expecting a successful schema replay.

The missing artifact is specifically the pre-ledger baseline schema (including required pre-existing objects/functions/triggers/policies), not the 279 post-baseline migration bodies. A dated pre-ledger backup/export or original bootstrap SQL remains necessary. The current `Baran-Restore-Test` project is not a faithful baseline and must not be substituted.

## Safe reconstruction decision
1. Preserve exact recovered SQL snippets as evidence, not as a complete migration.
2. Keep summarized table definitions and policy names marked summary-only.
3. Preserve all 279 recovered production SQL bodies and all 123 current local files; do not silently discard or rename the 51 unmatched local files.
4. Do not create a synthetic bootstrap migration from these fragments or from current catalog state.
5. Do not alter production grants, policies, functions, triggers, tables, data, or migration ledger based on this document.
6. Keep the migration freeze until a dated pre-ledger export or original bootstrap artifact is found, the exact-content mapping is reviewed, and an isolated replay achieves explainable catalog parity.


## Early Git history cross-check — 2026-12-14
The GitHub commit history was inspected around the initial Supabase integration:
- Commit `ae3c1dd13c0706fbcc30c941c8a642ffc4e1a35c` (“Connect Baran Game to Supabase”, 2026-11-04 16:06 UTC) has tree `cf11db92e3534b095644024f814f63ac91b1c299`.
- A recursive tree-name scan of that commit found `index.html` as the only path matching SQL/schema/Supabase/database/setup/index terms; no tracked `.sql`, schema, or database setup file was found in that commit tree.
- The historical `index.html` at that commit is 6,273 characters and contains neither a `CREATE TABLE` statement nor the core wallet/bootstrap identifiers searched (`balance_usd`, `wallet_transactions`, `handle_new_user`).

This narrows the likely source of the original bootstrap away from a tracked SQL file in that particular integration commit. It does not rule out SQL pasted only in chat, Supabase Dashboard SQL Editor, an untracked local file, or another earlier/later artifact. It is not proof that no bootstrap file ever existed elsewhere in Git history.


## Initial repository history check — 2026-12-14
The repository's first commit (`babe92aea7aca5d92f4f60e283dd86d7f3cea5d8`, 2026-11-03 18:07 UTC) contains only `README.md`; it does not contain a SQL/bootstrap artifact. The first UI commits on 2026-11-04 (including `7f8fd37` and `d598d34`) contain only `README.md` and `index.html`. This is consistent with the earlier integration-commit scan: no tracked SQL/schema file appears in the earliest visible repository history inspected. It still cannot rule out Dashboard SQL Editor history, chat-only SQL, untracked local files, or backups.


## Live migration-ledger comparison — read-only recheck 2026-12-14
The Supabase migration listing was queried again for both projects. This is a version/name comparison only; no migration was applied, repaired, deleted, or marked reverted.

| Ledger set | Count |
|---|---:|
| Production project `yabpmdzsiuyxxkcqakfs` | 279 |
| Isolated rehearsal project `tjvuqgcyvbowyfenrpau` | 125 |
| Version IDs present in both | 88 |
| Production-only version IDs | 191 |
| Rehearsal-only version IDs | 37 |

The production ledger currently begins at `20261105004511` and ends at `20261212000312`. The rehearsal ledger begins at the same first version but ends at `20261213205913`. Both projects reported `ACTIVE_HEALTHY` at the time of this read-only check.

The rehearsal-only set is not just the recent HomsCard poller rehearsal. It includes a separate cluster of November 16–17 BARO/manual-fulfillment and shared-channel versions, the rehearsal's differently versioned HomsCard supplier API entry (`20261125075857`), and these four HomsCard balance-poll rehearsal entries:
- `20261212144118` — `homscard_balance_auto_poll_staging_rehearsal`
- `20261212144252` — `homscard_balance_auto_poll_staging_rehearsal_fix`
- `20261213205751` — `homscard_balance_poll_fenced_contract_rehearsal`
- `20261213205913` — `homscard_balance_poll_scheduler_inactive_rehearsal`

The 37 rehearsal-only entries are recorded as ledger drift, not automatically as missing production migrations or safe-to-replay SQL. In particular, do not copy the rehearsal-only versions into production and do not replay the 191 production-only versions into the rehearsal project as a shortcut. Their SQL bodies and dependencies require separate provenance review against the recovered production archive and catalog.

**Decision unchanged:** `Baran-Restore-Test` is useful as an isolated rehearsal environment, but its migration ledger is not a faithful production baseline. The global migration freeze remains in force until the pre-ledger baseline is recovered and a disposable replay demonstrates explainable schema/catalog parity.
