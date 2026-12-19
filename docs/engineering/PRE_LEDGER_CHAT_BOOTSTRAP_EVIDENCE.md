# BARAN pre-ledger bootstrap — recovered conversation evidence

**Status:** Historical conversation evidence; partial reconstruction only; not executable DDL.  
**Relevant date:** 2026-11-04 UTC.  
**Database project:** `Baran-Game` (Supabase project ref `yabpmdzsiuyxxkcqakfs`).

## Why this record exists

A review of the operator's prior ChatGPT conversations surfaced evidence that the four original core tables were created manually in Supabase on 2026-11-04, before the first tracked migration on 2026-11-05. This changes the earlier conclusion that their origin was wholly unknown.

The conversation record is a summarized assistant output and follow-up user confirmations, not the verbatim SQL editor transcript. Therefore, it is useful historical evidence, but it does not authorize reconstruction of unrecorded SQL details.

## Timeline

| UTC timestamp | Evidence |
|---|---|
| 2026-11-04 15:02:01 | Supabase project metadata reports the Baran-Game project was created. |
| 2026-11-04 15:44:34 | Operator approved creating the initial Baran-Game database schema. |
| 2026-11-04 15:44:42 | Conversation record describes successful SQL creating `profiles`, `wallets`, `orders`, `wallet_transactions`, RLS policies, and the auth-user trigger. |
| 2026-11-04 15:46:45 | Operator confirmed `Success. No rows returned`; a subsequent `information_schema` check showed the initial tables. |
| 2026-11-04 16:52:09 | Operator reported `permission denied for table wallets` while the app loaded the wallet. |
| 2026-11-04 16:52:10 | Follow-up SQL granted SELECT to `authenticated`, enabled RLS, dropped/recreated the wallet SELECT policy. |
| 2026-11-04 16:54:18 | Operator confirmed `Success. No rows returned`. |
| 2026-11-05 00:45:11 | First tracked migration `20261105004511_tighten_barangame_security_and_indexes_20261105.sql` ran later. |

## Initial schema details recovered from the conversation

The following details were explicitly present in the recovered conversation summary. Any omitted type, default, constraint, or SQL expression remains unknown.

### `public.profiles`

- `id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE`
- `full_name text`
- `created_at` (column present; exact type/default not recovered)

### `public.wallets`

- `user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE`
- `balance_usd numeric(12,2) DEFAULT 0`
- `balance_syp numeric(14,2) DEFAULT 0`

### `public.orders`

- `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
- `user_id uuid` with a foreign key to the user
- `product_code` (exact type not recovered)
- `player_id` (exact type not recovered)
- `quantity` with `DEFAULT 1` and a positive-value check
- `status` with `DEFAULT 'pending'`
- `created_at` (exact type/default not recovered)

### `public.wallet_transactions`

- `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
- `user_id uuid` with a foreign key to the user
- `amount` (exact type not recovered)
- `currency` constrained to `USD` or `SYP`
- `transaction_type` (exact type not recovered)
- `description` (exact type not recovered)
- `created_at` (exact type/default not recovered)

## Auth trigger and RLS evidence

The initial SQL is described as creating:

- Trigger function `handle_new_user()`, inserting a profile and wallet when a row is inserted into `auth.users`.
- Trigger `on_auth_user_created` on `auth.users`.
- RLS enabled on all four initial tables.

The following initial policy names and predicates were recovered:

| Table | Policy | Command / predicate |
|---|---|---|
| `profiles` | `Read own profile` | SELECT; `(select auth.uid()) = id` |
| `profiles` | `Update own profile` | UPDATE; `(select auth.uid()) = id`, including matching WITH CHECK |
| `orders` | `Read own orders` | SELECT; `(select auth.uid()) = user_id` |
| `orders` | `Create own orders` | INSERT; WITH CHECK `(select auth.uid()) = user_id` |
| `wallet_transactions` | `Read own transactions` | SELECT; `(select auth.uid()) = user_id` |

### Later wallet policy correction — still 2026-11-04

The wallet-load permission error led to a second SQL operation:

- `GRANT SELECT ON TABLE public.wallets TO authenticated`
- RLS enabled on `public.wallets`
- Existing policy `Users can view their own wallet` dropped if present, then recreated:
  - `FOR SELECT TO authenticated`
  - `USING (auth.uid() = user_id)`

This is direct evidence that the wallet policy targeted by the first migration's later `DROP POLICY IF EXISTS` was added on 2026-11-04. The first migration's drop statement therefore should not be treated as an unexplained historical policy.

## Evidence classes after this discovery

| Object / detail | Classification | Notes |
|---|---|---|
| Existence of `profiles`, `wallets`, `orders`, `wallet_transactions` before first migration | Conversation-proven | Initial schema SQL approved and confirmed successful on Nov 4. |
| Listed columns and attributes above | Conversation-proven, partial | Only the explicitly summarized details are supported; missing details remain unknown. |
| Initial RLS enablement on the four tables | Conversation-proven | Exact full SQL and all initial ACLs not recovered. |
| Five initial policies listed above | Conversation-proven | Predicates are recorded in summarized form. |
| Wallet SELECT grant and `Users can view their own wallet` policy | Conversation-proven, later Nov 4 change | The exact correction is recorded in the follow-up conversation. |
| `handle_new_user()` behavior and `on_auth_user_created` trigger | Conversation-proven, partial | Original complete function body and trigger DDL are not recovered. |
| `rls_auto_enable()` and `ensure_rls` event trigger | Unknown at Nov 4 bootstrap | The first migration proves the function existed by Nov 5; do not assume it was part of the initial SQL. |
| `deposit_requests` | Unknown at Nov 4 bootstrap | Do not fold it into the four-table initial schema without dated evidence. |
| Exact original DDL for all four tables | Partially recovered | Do not generate deployable SQL from this summary. |

## Sham Cash history — operator-confirmed

- Customer deposits started as a manual request-and-admin-review workflow.
- Sham Cash API was added only as a one-day trial.
- The service required a USD 2 monthly subscription.
- Because the store had no customers at that stage, the operator decided not to subscribe yet and to reconsider later when customers exist.
- The current operating mode remains manual. The existence of API code or an API trial must not be interpreted as an active subscription or permanent switch to automatic deposits.

Current production read-only inspection is consistent with this: `auto_credit_enabled=false`. Do not enable it as part of this investigation.

## Reconstruction and safety rules

1. Preserve this conversation evidence separately from repository/migration evidence.
2. Do not copy today's catalog definitions and label them as the original Nov 4 schema.
3. Do not invent missing column types, defaults, constraints, indexes, policies, grants, or function bodies.
4. Keep any candidate non-deployable and outside `supabase/migrations/`.
5. No production DDL/DML, migration repair/replay, restore, wallet/order/deposit changes, supplier calls, purchases, or pricing changes.
6. Continue reviewing prior conversations for historical decisions before concluding that an object or behavior was absent.

## Correction to the earlier repository-only conclusion

The repository history contains no committed bootstrap SQL before the first migration, but the prior conversation now proves that an initial schema was manually created in Supabase on 2026-11-04. Therefore, the earlier statement that the creation method was unknown is superseded. What remains missing is the verbatim SQL and complete definitions, not evidence that the initial schema was created.


## Sham Cash API trial — recovered conversation dates

A second review of the trial conversations adds a more precise timeline:

| UTC timestamp | Recovered fact |
|---|---|
| 2026-11-12 20:55:47 | Before the trial, the subscription was not active; the offer showed USD 2 per 30 days/month with a one-day trial. |
| 2026-11-12 20:57:18 | Sham Cash account `N12` was linked successfully; trial status was active until 2026-11-13 (24 hours). |
| 2026-11-12 20:57:52 | The test page exposed only `fetch balance` and `fetch transactions`; this is not evidence of automatic customer deposits or commercial collection. |
| 2026-11-12 22:24 | The deployed Webhook was reported working (version 6), notifications enabled, automatic credit disabled, and recorded transfers count was zero. An old rejected GET request did not prove a real incoming transfer notification. |
| 2026-11-12 22:27 | A one-day trial was available to the eligible account; the proposed real-transfer/Webhook test was not evidence that such a transfer actually occurred. |
| 2026-11-13 12:39 | Admin page still showed the account as trial-active on that date and displayed USD 2 monthly renewal. No paid renewal is evidenced. |

**Interpretation:** the one-day trial was a temporary account integration/read-capability test. It did not establish a paid subscription, real customer deposit processing, or automatic wallet credit. The operator's later decision was to defer the USD 2/month subscription because BARAN had no customers and to keep customer deposits manual. Current production control state (`auto_credit_enabled=false`) remains consistent with that decision.

Do not state that no trial was ever activated: the N12 one-day trial is conversation-proven. Equally, do not state that the trial became a paid subscription or that an actual incoming transfer was verified.


## Manual Sham Cash setup before the API trial — earlier conversation evidence

Additional conversation searches clarified the earlier manual workflow:

- On 2026-11-04 at 14:34 UTC, the customer page still showed the wallet top-up button as coming soon; no payment or automatic wallet credit was active.
- At 16:30 UTC, the wallet UI only read `wallets(balance_usd,balance_syp)`; the conversation explicitly described top-up/withdrawal as not enabled and no Sham Cash payment or automatic balance addition.
- At 16:59 UTC, the operator accepted the product direction of supporting manual wallet top-ups in both USD and SYP via Sham Cash, with admin review.
- On 2026-11-05 at 21:07 UTC, the operator explicitly deferred a Sham Cash API request until a response from Flow1st/Cary1st was received, and required waiting before changing the payment system.
- Conversation searches for 2026-11-04 through 2026-11-06 did **not** recover an approved SQL statement creating `deposit_requests`, its columns, or its RLS/functions. The first archived migration reference remains 2026-11-06 (`20261106144257_create_baran_24x7_monitor`). The table's actual creation time and method therefore remain unknown; do not assume it was part of the Nov 4 four-table bootstrap.
- The Git commit adding the manual Sham Cash customer request UI is dated 2026-11-05 01:41:20 UTC, and the admin review panel commit is dated 01:44:24 UTC. These prove UI code was committed then, not when the underlying `deposit_requests` relation was created.

This chronology distinguishes the original wallet display, the later manual-admin-reviewed deposit product decision, the manual request UI, the unresolved database-table creation, and the later one-day API trial.


## Policy lineage cross-check against the applied migration ledger and live catalog

The conversation-recovered policy names can now be matched to later applied migrations and the current production `pg_policies` catalog:

| Policy | Nov 4 conversation evidence | Later applied migration | Current live catalog |
|---|---|---|---|
| `Read own profile` | Created for SELECT, predicate `(select auth.uid()) = id` | A Nov 5 migration separately creates `profiles_select_own` under a different name | `Read own profile` is present |
| `Update own profile` | Created for UPDATE, owner predicate and matching WITH CHECK | A Nov 5 migration separately creates `profiles_update_own` under a different name | `Update own profile` is present |
| `Read own orders` | Created for SELECT, predicate `(select auth.uid()) = user_id` | No exact-name drop found in reviewed migrations | Present |
| `Create own orders` | Created for INSERT, WITH CHECK `(select auth.uid()) = user_id` | `20261105004527` replaces it with `Create own pending orders`; `20261108125319` later drops that replacement | Not present; removal is explained by `20261108125319` |
| `Read own transactions` | Created for SELECT, predicate `(select auth.uid()) = user_id` | No exact-name drop found in reviewed migrations | Present |
| `Users can view their own wallet` | Added after the 16:52 wallet permission error on Nov 4 | `20261105004511` drops it with `DROP POLICY IF EXISTS` | Not present; current policy is named `Read own wallet` |

### Confirmed migration sequence

- `20261105004511`: removes the Nov 4 wallet policy and creates user-id indexes on orders and wallet_transactions.
- `20261105004527`: replaces `Create own orders` with `Create own pending orders`; the latter requires `status = 'pending'`.
- `20261105004548`: adds nonnegative checks to `wallets.balance_usd` and `wallets.balance_syp`.
- `20261105201020`: adds exchange-rate and price-snapshot columns to orders.
- `20261105204716`: adds `profiles.phone`, name/phone length checks, grants, and policies named `profiles_select_own` / `profiles_update_own`.

The live read-only `pg_policies` query returns the five current policies named `Read own orders`, `Read own profile`, `Update own profile`, `Read own transactions`, and `Read own wallet`. It does not show `profiles_select_own` or `profiles_update_own`, despite the Nov 5 migration that creates them being present in the production migration ledger. The absence of `Create own pending orders` is explained by migration `20261108125319`, which explicitly drops it.

**Unresolved drift:** the available tracked migration archive does not yet explain why the two profile policies created by `20261105204716` are absent from the current catalog. Nor does it explain the current wallet policy's name `Read own wallet` (different from the Nov 4 name `Users can view their own wallet`). Treat these as historical policy-provenance gaps, not proof of a specific manual change. Do not alter policies during this investigation.


## `rls_auto_enable()` / automatic-RLS setup clue — unresolved

Conversation retrieval found a possible setup clue but not enough to establish provenance:

- One prior assistant message described an automatic-RLS option in the Supabase project-creation flow and recommended enabling it.
- Another recovered user message says the screen being viewed was only organization creation and did not show that option.
- No recovered user confirmation proves that the automatic-RLS option was selected or enabled.
- The first tracked migration `20261105004511` directly proves that `public.rls_auto_enable()` existed by the time that migration ran on 2026-11-05, because it revokes EXECUTE on the function.
- Current production catalog shows an `ensure_rls` event trigger calling the current `rls_auto_enable()` implementation, but current definitions do not prove historical creation source.

**Classification:** function existence by first migration = direct; original creation method, date, and event-trigger binding = unresolved. Do not attribute it to a Supabase project toggle or the Nov 4 SQL bootstrap without stronger evidence.


## Deleted-file and cleanup-history review — 2026-12-19

A review of Git history found that the cleanup commit series on 2026-12-06 removed 19 dated `backup/index-before-*.html` snapshots and two pre-supplier-integration backend backups:
- `backup/baran-admin-before-supplier-api-2026-11-09.ts`
- `backup/admin-operations-before-supplier-api-2026-11-09.js`

These files are not irretrievable: each deleted file was fetched from the parent commit immediately before its deletion. Example historical source links:
- [index snapshot before 2026-11-08 visual refresh](https://github.com/eyadooon-cmyk/Baran-Game/blob/a38fec4795edfb2ecdef39da4a985a9676a9cceb/backup/index-before-visual-refresh-2026-11-08.html)
- [admin backend snapshot before supplier API integration](https://github.com/eyadooon-cmyk/Baran-Game/blob/af3be0ad96331a84fe4dcf97a3ffc51898bfc1bb/backup/baran-admin-before-supplier-api-2026-11-09.ts)

### What the deleted snapshots add

- The Nov 8 index snapshot contains the customer Sham Cash deposit UI and a separate owner-wallet funding history. It queries `deposit_requests` using `id, amount, currency, transfer_reference, receipt_path, status, created_at, request_source`, filtering `request_source='customer'` or `'owner_wallet'`.
- The same snapshot inserts customer requests with `user_id, payment_method, amount, currency, transfer_reference, receipt_path, status`.
- The Nov 9 admin backend backup reads `deposit_requests(id,user_id,amount,currency,transfer_reference,receipt_path,status,created_at,request_source)`, and invokes `admin_review_deposit` through the authenticated admin path.
- The Nov 8 index backups also contain a separate owner wallet currency-exchange UI querying `wallet_exchange_transactions(id,source_currency,target_currency,source_amount,target_amount,rate_syp_per_usd,created_at)` by `owner_id`, and calling the wallet-exchange settings RPCs.
- A scan of the recovered HTML/TS/JS backup contents found no literal `CREATE TABLE` or `CREATE POLICY` DDL. They recover application usage and column names, not the original SQL Editor bootstrap.

### Earlier first-use evidence for `deposit_requests`

The Git commit `33a9ed5710a13ef513ee2fc70ba12201a2a2a399` is dated 2026-11-05 01:41:20 UTC and adds the first manual Sham Cash customer top-up UI. Its inserted row contains `user_id, payment_method, amount, currency, transfer_reference, status`; its history query reads `id, amount, currency, transfer_reference, status, created_at`. Therefore `public.deposit_requests` already existed by 2026-11-05 01:41:20 UTC. The first tracked migration does not create it, and no tracked migration CREATE TABLE statement was found. The table may have been manually created during the early setup window, but its exact creation time and DDL remain unproven.

By 2026-11-07, migrations `20261107141959`, `20261107143757`, and `20261107143940` directly show that the pre-existing table also had `receipt_path`, `reviewed_at`, and `reviewer_id` available, while explicitly adding `request_source`, `recipient_id`, and `owner_exchange_rate` respectively. The exact original types, defaults, constraints, and whether `receipt_path` was added manually between Nov 5 and Nov 7 remain unknown.

### Cleanup actions distinguished from deleted backups

- The customer-to-customer transfer UI was removed from `index.html` on 2026-11-08. Migration `20261108201256` revoked authenticated execution of `baran_transfer_wallet` and `baran_find_transfer_recipient`; the earlier migration `20261107135905` had created `public.wallet_transfers` with its exact DDL. This is a separate feature and not part of the original wallet bootstrap.
- The owner USD-sale workflow was a later extension: migrations `20261107143757` and `20261107143940` added `recipient_id` and `owner_exchange_rate` to `deposit_requests`. Migration `20261208111810` later removed those two columns and narrowed `request_source` to `customer` / `owner_wallet`. The normal manual customer Sham Cash deposit/review path was retained.
- The owner currency-exchange settings/RPC path was retired in migration `20261130072424`; `wallet_exchange_settings` was dropped, while `wallet_exchange_transactions` was retained as archival data. Migration `20261208111603` later dropped `wallet_exchange_transactions`, explicitly describing it as empty with no writers, triggers, dependent views/functions, or incoming foreign keys.
- Neither `wallet_exchange_settings` nor `wallet_exchange_transactions` has a tracked `CREATE TABLE` statement in the recovered 282-migration archive, despite later migrations and the deleted UI backups proving the tables existed. Their original creation SQL/time are additional historical gaps, not evidence that they belonged to the Nov 4 four-table bootstrap.

**Conclusion:** the deleted-code review recovered useful early application evidence and identified two additional historical tables whose creation DDL is absent from the migration archive. It did not recover the verbatim original pre-ledger bootstrap SQL. Do not recreate, restore, or deploy any retired feature or table as part of this investigation.


### Current existence check for the retired/related tables (read-only production catalog)

A read-only `to_regclass` check on 2026-12-19 confirms:
- `public.deposit_requests`: exists now; this remains the manual customer/owner funding request relation.
- `public.wallet_transfers`: exists now. The Nov 8 cleanup disabled client execution of the transfer RPCs; it did **not** drop this table.
- `public.wallet_exchange_settings`: absent now, consistent with the Nov 30 drop migration.
- `public.wallet_exchange_transactions`: absent now, consistent with the Dec 8 empty archival-table drop migration.

This separates a removed UI/disabled RPC from an actually dropped database table.
