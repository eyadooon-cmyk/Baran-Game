# Pre-ledger Candidate Evidence Matrix

**Status:** EXPERIMENTAL EVIDENCE INVENTORY — NOT A BOOTSTRAP MIGRATION  
**Snapshot:** 2026-12-13  
**Production safety:** Read-only investigation only. This file authorizes no DDL, DML, migration repair, restore, or production replay.

## Purpose

Make the next reconstruction step safer and faster by separating:

1. Facts directly proven by the first tracked migration.
2. Current-catalog facts that describe today's database only.
3. Historical details that remain unknown and must not be guessed.

This matrix is a gate for candidate reconstruction, not a schema definition.

## Directly proven preconditions at the first tracked migration

Migration `20261105004511` proves that these relations existed and resolved at migration time:

| Object | Directly proven fact | Not proven |
|---|---|---|
| `public.orders` | Relation exists; `user_id` supports a B-tree index | Other columns, type, nullability, defaults, keys, policies, grants |
| `public.wallet_transactions` | Relation exists; `user_id` supports a B-tree index | Other columns, type, nullability, defaults, keys, policies, grants |
| `public.profiles` | Relation exists and resolves in a table-level REVOKE | Any column or constraint definition |
| `public.wallets` | Relation exists and resolves in a table-level REVOKE | Any column or constraint definition |
| `public.handle_new_user()` | Zero-argument function signature resolves for privilege revocation | Function body, owner, security mode, trigger binding |
| `public.rls_auto_enable()` | Zero-argument function signature resolves for privilege revocation | Function body, owner, security mode, event-trigger binding |

The same migration drops wallet policy `Users can view their own wallet` with `IF EXISTS`; its prior existence and definition are **not** proven. It creates two indexes if absent; their pre-migration existence is also not proven.

## Core-table evidence status

All nine current core purchase/finance tables lack a literal static `CREATE TABLE` match in the 282 archived production migrations. Separate prior-conversation evidence now proves that four core tables (`profiles`, `wallets`, `orders`, `wallet_transactions`) were manually created on 2026-11-04 before the first tracked migration. The remaining tables still require independent historical evidence.

| Table | Current live catalog snapshot | Historical baseline status | Reconstruction rule |
|---|---|---|---|
| `orders` | 14 columns, 9 constraints, 5 indexes, RLS, 9 non-internal triggers | Conversation-proven partial: initial table and core columns; only some types/defaults/checks recovered | Preserve all order/checkout behavior; leave unrecorded DDL unknown |
| `profiles` | 5 columns, 4 constraints, 2 indexes, RLS, 2 triggers | Conversation-proven partial: `id`, `full_name`, `created_at`; `id` UUID PK/FK to `auth.users` with cascade | Treat member-code sequence/default and trigger history as unresolved until dated evidence |
| `wallets` | 4 columns, 4 constraints, 1 index, RLS, 1 trigger | Conversation-proven partial: `user_id` UUID PK/FK to `auth.users` with cascade; original USD/SYP balances and numeric types/defaults recovered | Do not infer unrecorded original constraints, indexes, or ACLs |
| `wallet_transactions` | 10 columns, 6 constraints, 6 indexes, RLS, 3 triggers | Conversation-proven partial: initial columns and USD/SYP currency check; several exact types/constraints remain unknown | Preserve finance links and idempotency behavior; no synthetic baseline |
| `deposit_requests` | 13 columns, 10 constraints, 4 indexes, RLS, 5 triggers | Unresolved; only later references/ALTER evidence | `reviewer_type` has no exact match in the 279 migration bodies; investigate separately |
| `suppliers` | 9 columns, 3 constraints, 1 index, RLS | Unresolved; mention-only ledger evidence | Do not infer supplier baseline or touch supplier execution |
| `supplier_products` | 12 columns, 9 constraints, 5 indexes, RLS, 1 trigger | Unresolved; ALTER-only ledger evidence | Current `input_schema` is live-state evidence, not proof of original shape |
| `order_fulfillment` | 21 columns, 13 constraints, 4 indexes, RLS, 1 trigger | Unresolved; ALTER-only ledger evidence | Dispatch, retry, idempotency, supplier-cost fields are safety-critical; do not alter |
| `order_status_events` | 7 columns, 4 constraints, 3 indexes, RLS, 4 policies | Unresolved; mention-only ledger evidence | Initial timeline trigger/function provenance is unresolved; preserve history |

The counts above describe the captured **current** catalog only. They are not historical column/constraint counts.

## Additional unresolved live-object provenance

- `profiles.member_code` currently defaults through `baran_member_number_seq`; sequence ownership/dependency history is unresolved.
- `deposit_requests.reviewer_type` currently exists as `text NOT NULL DEFAULT 'admin'`, but no exact-name statement was found in the 279 archived migrations.
- Current trigger `baran_notify_order_insert` and the INSERT branch of `baran_emit_notifications()` are not fully explained by the archived migration body.
- Current `baran_order_initial_timeline` / `baran_record_order_created_event()` provenance remains unresolved.
- Do not drop, recreate, or edit these triggers/functions during reconstruction; they affect notifications and order timeline history.

## Candidate-reconstruction gate

A candidate may proceed to a disposable PostgreSQL replay only when its input is clearly labelled experimental and each inferred object/attribute has:

- Source reference and exact migration/catalog evidence.
- Evidence class: `direct`, `current-only`, `inferred`, or `unknown`.
- Confidence and unresolved questions.
- A statement that current-state details are not historical proof.

The first replay is allowed to fail. Its purpose is to expose missing dependencies and incorrect assumptions, not to certify the candidate. Any Supabase compatibility stubs must exist only in the disposable harness and must not alter archived migration SQL.

## Hard safety gates

- No production DDL/DML, `db push`, migration repair, or production restore.
- No applying a candidate bootstrap to production or the Baran-Restore-Test project.
- No changing orders, checkout, fulfillment, wallets, deposits, supplier state, prices, or balances.
- Do not claim **complete DDL recovery** until the verbatim original SQL or an equivalent dated schema artifact is available. The recovered conversation proves the initial bootstrap and partial schema only.
- A successful replay from a guessed baseline is not proof that the guessed baseline is historically correct.

## Next evidence-first actions

1. Inspect actual backup inventory and dates in the Supabase Dashboard; do not assume availability from plan or documentation.
2. Search private deployment artifacts / operator exports for a pre-ledger schema dump or original bootstrap.
3. If no historical artifact is found, build a disposable replay harness from a separately reviewed candidate, retaining a machine-readable list of all assumptions and first failure.
4. Keep production migration freeze until a dated baseline and independent full replay are verified.

## Related records

- `docs/engineering/PRE_LEDGER_BASELINE_REQUIREMENTS.md`
- `docs/engineering/PRE_LEDGER_BOOTSTRAP_EVIDENCE.md`
- `docs/engineering/CORE_OBJECT_LEDGER_MATCH_AUDIT.md`
- `docs/engineering/MIGRATION_RECONCILIATION.md`


## Second-pass deep evidence scanner

Added `scripts/engineering/scan-pre-ledger-deep-evidence.mjs` as a complementary search tool. The original provenance indexer deliberately masks quoted strings and dollar-quoted function bodies to avoid false literal-DDL matches; this second pass intentionally searches those regions for leads that the first pass excludes.

It searches all archived production migration files for the nine core tables and records migration filename, version, line number, evidence category, and a short surrounding snippet. Categories include:
- Literal CREATE TABLE / LIKE and INHERITS clues.
- ALTER TABLE rename source and destination clues.
- Dynamic SQL / EXECUTE / format contexts.
- Function and trigger body contexts.
- FK and data-operation references.
- General name mentions, kept as weak evidence.

Run:
```sh
node scripts/engineering/scan-pre-ledger-deep-evidence.mjs
node --test tests/engineering/pre-ledger-deep-evidence.test.mjs
```

The test uses a disposable SQL fixture to confirm that a CREATE TABLE inside dynamic SQL, a rename destination, and a relation reference are all surfaced. The scanner never connects to a database and never executes SQL. A hit is only a lead requiring full migration/dependency review; a zero-hit result cannot rule out out-of-band creation, restore, or missing artifacts. The output JSON is a review artifact and must never be used as a bootstrap or passed to migration tools.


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


## Correction — recovered 2026-11-04 bootstrap conversation evidence

A review of prior conversations recovered a successful manual schema bootstrap on 2026-11-04 at 15:44 UTC. This is separate from the Git/migration evidence above and **supersedes the earlier "unresolved" historical status for the existence and partial shape** of the four original tables.

- `profiles`, `wallets`, `orders`, and `wallet_transactions` were created by the approved initial SQL operation; the operator confirmed success and an `information_schema` check shortly afterward.
- The conversation summary records partial columns and attributes: `profiles(id uuid PK → auth.users ON DELETE CASCADE, full_name text, created_at)`; `wallets(user_id uuid PK → auth.users ON DELETE CASCADE, balance_usd numeric(12,2) DEFAULT 0, balance_syp numeric(14,2) DEFAULT 0)`; `orders(id uuid PK DEFAULT gen_random_uuid(), user_id FK, product_code, player_id, quantity DEFAULT 1 with positive-value check, status DEFAULT 'pending', created_at)`; `wallet_transactions(id uuid PK DEFAULT gen_random_uuid(), user_id FK, amount, currency constrained to USD/SYP, transaction_type, description, created_at)`.
- The same conversation records RLS enabled on all four tables; initial policies `Read own profile`, `Update own profile`, `Read own orders`, `Create own orders`, and `Read own transactions`; and `handle_new_user()` invoked by `on_auth_user_created` to insert a profile and wallet.
- At 16:52 UTC the user reported `permission denied for table wallets`. A follow-up SQL operation granted SELECT to `authenticated`, enabled RLS, and created `Users can view their own wallet` for SELECT with `auth.uid() = user_id`; success was confirmed at 16:54 UTC. This explains why the first tracked migration later drops that named policy.
- Exact types/defaults/constraints not listed above, complete original SQL, full function body, trigger DDL, indexes, and original ACLs remain unrecovered. Do not fill these from the current catalog.
- `rls_auto_enable()` is proven by the first migration to exist by 2026-11-05, but its presence in the 2026-11-04 bootstrap conversation is not established.
- `deposit_requests` is not part of the recovered four-table bootstrap evidence; its creation date remains unresolved.

See `docs/engineering/PRE_LEDGER_CHAT_BOOTSTRAP_EVIDENCE.md` for the detailed timeline and evidence classifications. The recovered conversation is a summarized record, not a verbatim SQL editor export, so the candidate remains non-deployable.


## Additional evidence from recovered deleted backups — 2026-12-19

Git cleanup on 2026-12-06 deleted 16 dated storefront backups and two pre-supplier-integration backend backups. All were recovered from their immediate parent commits. The snapshots prove early application-level use of `deposit_requests` and the owner exchange tables, but contain no literal `CREATE TABLE` or `CREATE POLICY` DDL.

The first customer Sham Cash UI commit (`33a9ed5710a13ef513ee2fc70ba12201a2a2a399`, 2026-11-05 01:41:20 UTC) already inserts into and queries `deposit_requests`; this moves the proven existence bound earlier than the first 2026-11-06 migration reference. The table's actual CREATE SQL/time remains unknown.

The Nov 8 snapshots and Nov 7/8 migration references also prove historical existence of `wallet_exchange_settings` and `wallet_exchange_transactions`, both absent from the 282-migration CREATE TABLE history. These are separate retired owner-exchange objects, not proven members of the Nov 4 bootstrap.

The customer-to-customer transfer UI was removed on Nov 8 and RPC execution revoked by `20261108201256`; the `wallet_transfers` table itself was created by `20261107135905`. The owner USD-sale columns were later added to `deposit_requests` and explicitly removed by `20261208111810`, while manual customer deposits remain supported.

See `PRE_LEDGER_CHAT_BOOTSTRAP_EVIDENCE.md` for exact paths, commit dates, and historical distinctions.
