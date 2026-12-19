# Pre-ledger Bootstrap Schema — Evidence Addendum

**Snapshot date:** 2026-12-12  
**Status:** BLOCKED — read-only investigation; no production DDL authorized.

This document records additional evidence gathered after recovery of the 282 production migration SQL bodies. It distinguishes live-schema facts from historical facts that remain unproven.

## Confirmed production facts

The production project is PostgreSQL 17.11. The applied migration ledger contains 282 versions, beginning with `20261105004511` and ending with `20261214165425`.

Read-only inspection confirmed that the first migration references pre-existing objects rather than creating the core application baseline:

- Tables: `public.orders`, `public.profiles`, `public.wallet_transactions`, `public.wallets`.
- Functions: `public.handle_new_user()`, `public.rls_auto_enable()`.
- It revokes table/function privileges and modifies a wallet policy, then creates indexes on existing `orders` and `wallet_transactions`.

Exact anchored searches across all 282 stored SQL bodies found no `CREATE TABLE` statement for those four core tables and no `CREATE FUNCTION` statement for `public.rls_auto_enable()`.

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

A current schema dump can document today's schema, but cannot establish the historical baseline because it already contains the effects of the 282 tracked migrations.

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


## Recovery path decision — 2026-12-19

The operator has confirmed that a pre-ledger backup dated 2026-11-05 is not available and should not be treated as an outstanding action. Stop requesting or searching for that specific dated copy. This does **not** establish that the original bootstrap schema has been recovered.

Proceed with a clearly labelled **candidate reconstruction** using only:

1. Exact preconditions proven by the first tracked migration `20261105004511`.
2. The exact SQL bodies of all 282 production ledger entries now archived in the recovery snapshot.
3. Current production catalog facts retrieved read-only, strictly as current-state evidence.
4. First-touch/ALTER/constraint/index/policy/function/trigger deltas from later migrations.

For every candidate object/attribute, record one evidence class: `direct-precondition`, `later-ledger-delta`, `current-only`, `inferred`, or `unknown`. Do not fill unknowns by copying today's definitions and presenting them as historical facts.

The next deliverable is an **experimental, non-deployable baseline candidate** and a disposable replay harness. Its purpose is to expose missing assumptions and dependencies, not to certify historical fidelity. The candidate must remain outside `supabase/migrations/`, must not be applied to production or Baran-Restore-Test, and must not be used for `db push` or migration repair. Compare its post-replay schema to production only as a diagnostic; any mismatch in safety-critical order, wallet, fulfillment, supplier, notification, or trigger behavior is a stop condition.

The migration freeze remains active. No production DDL/DML, schema changes, ledger writes, supplier calls, purchases, wallet changes, refunds, points, or price changes are authorized by this decision.


## Correction from prior-conversation review — 2026-12-19

The earlier repository/ledger-only analysis is supplemented by recovered conversation evidence:

- The four core tables `profiles`, `wallets`, `orders`, and `wallet_transactions` were manually created in Supabase on 2026-11-04 at 15:44 UTC, before the first tracked migration.
- Partial columns, primary keys, some foreign keys/types/defaults/checks, RLS enablement, five initial policies, and the auth-user trigger behavior are recorded in `PRE_LEDGER_CHAT_BOOTSTRAP_EVIDENCE.md`.
- The wallet policy `Users can view their own wallet` was added later on Nov 4 after a permission error; migration `20261105004511` then dropped it.
- Migration `20261105004527` replaced the initial order INSERT policy with a pending-only policy; `20261108125319` later removed that direct-client INSERT policy.
- The exact verbatim Nov 4 SQL editor transcript and omitted DDL details remain unavailable. Therefore the four-table bootstrap is partially reconstructed, not fully recovered or deployable.
- No Nov 5 backup is available and must not be requested again.

The Sham Cash product history is also recorded separately: manual deposits first; a one-day N12 API trial on Nov 12; automatic credit disabled and no transfer recorded during the trial; USD 2/month paid subscription deferred; manual admin-reviewed deposits remain the current operating mode.
