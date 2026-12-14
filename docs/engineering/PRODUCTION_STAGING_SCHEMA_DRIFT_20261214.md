# Production vs Staging Schema Drift — 2026-12-14

## Scope and safety

Read-only comparison of Supabase production project `yabpmdzsiuyxxkcqakfs` and isolated rehearsal project `tjvuqgcyvbowyfenrpau`. No SQL writes, migrations, data reads, supplier requests, or production changes were performed for this audit.

This report is evidence about current schema drift. It is **not** a reconstructed pre-ledger bootstrap schema and must not be used to reset, seed, or migrate production.

## Migration ledger comparison

- Production: 279 migration ledger entries.
- Rehearsal project: 125 migration ledger entries.
- Production-only versions: 191.
- Rehearsal-only versions: 37.

The rehearsal project is therefore not a faithful current-production schema baseline. Its migration history is substantially behind and includes rehearsal-only migration entries. Do not infer production's original schema from it.

Production ledger range observed: `20261105004511` through `20261212000312`.
Rehearsal ledger latest entries include the HomsCard balance-poll rehearsal migrations from 2026-12-12/13.

## Current core-table column comparison

The following counts and differences were read from live schema metadata only; no row values were queried.

| Table | Production columns | Rehearsal columns | Differences |
|---|---:|---:|---|
| profiles | 5 | 5 | no column-name difference |
| wallets | 4 | 4 | no column-name difference |
| orders | 14 | 14 | no column-name difference |
| wallet_transactions | 10 | 9 | production-only: `baro_manual_order_id` |
| deposit_requests | 13 | 14 | rehearsal-only: `recipient_id`, `owner_exchange_rate`; production-only: `reviewer_type` |
| suppliers | 9 | 9 | no column-name difference |
| supplier_products | 12 | 12 | no column-name difference |
| order_fulfillment | 21 | 19 | production-only: `supplier_delivery`, `supplier_order_uuid` |
| order_status_events | 7 | 7 | no column-name difference |

Identical column names do not prove identical defaults, constraints, indexes, policies, triggers, grants, or function bodies. A complete structural diff remains required.

## Confirmed provenance clues

1. The first production migration `20261105004511` operates on pre-existing `orders`, `profiles`, `wallets`, and `wallet_transactions`. It revokes privileges, drops a wallet policy by name, and creates indexes; it does not create these relations.
2. `20261105004548` adds nonnegative wallet constraints, confirming the wallet relation predates that migration.
3. `20261107141959` adds `deposit_requests.request_source`.
4. `20261208111810` explicitly drops `deposit_requests.recipient_id` and `owner_exchange_rate`; production currently has neither. The rehearsal schema retaining them is expected drift, not evidence that production is wrong.
5. Production currently has `deposit_requests.reviewer_type`; it is not present in the rehearsal schema snapshot. Its exact provenance must be traced through the full recovered SQL archive and live catalog before any bootstrap claim.
6. Production `wallet_transactions` includes `baro_manual_order_id`; production `order_fulfillment` includes `supplier_delivery` and `supplier_order_uuid`. The rehearsal project is missing these production columns.

## Consequence for migration freeze

The rehearsal database cannot serve as the production-equivalent target for validating a reconstructed bootstrap. Its ledger and schema differ materially. The global migration freeze must remain in place until:
- a complete read-only production catalog export is retained (columns, types, defaults, constraints, indexes, policies, triggers, functions, grants, extensions, sequences);
- all 279 archived migration SQL bodies and hashes are verified against the production ledger;
- every pre-first-ledger object is classified as proven, inferred, or unknown;
- an isolated database is built from a documented candidate bootstrap and the exact migration sequence is replayed;
- the resulting catalog is diffed against the live production catalog with zero unexplained differences.

## Next safe work

Continue read-only provenance extraction from the production catalog and recovered migration archive. Build a candidate bootstrap only in a disposable isolated database, label inferred definitions explicitly, and never apply it to production. Keep HomsCard balance-poll PR #729 draft/inactive until the repository-wide migration freeze is legitimately cleared.


## Expanded production catalog inventory (read-only)

A second metadata-only pass queried PostgreSQL catalogs in production. No application rows or customer data were selected.

- Public relations: 73 tables.
- Public indexes: 223.
- Public RLS policies: 74.
- Public non-internal triggers: 47.
- Functions in `public` and `private`: 140.
- `SECURITY DEFINER` functions in those schemas: 123.
- All 123 observed `SECURITY DEFINER` functions have an explicit `search_path` setting in `pg_proc.proconfig`; none were missing a pinned search path in this catalog check.
- Public sequences: 5 (`baran_auto_support_queue_id_seq`, `baran_homscard_catalog_change_events_id_seq`, `baran_member_number_seq`, `baran_visitor_events_id_seq`, `fx_rate_snapshots_id_seq`). The earlier one-sequence count was incomplete and is superseded by the deeper `pg_class` inventory below.
- Installed extensions: 7 (`pg_cron`, `pg_net`, `pg_stat_statements`, `pgcrypto`, `plpgsql`, `supabase_vault`, `uuid-ossp`).
- Every listed public/private table had RLS enabled in the inventory.
- 31 RLS-enabled tables had no policy rows. This is not automatically a vulnerability: absent policies mean ordinary roles subject to RLS are denied by default; confirm intended service-role-only/internal use and grants before changing anything.

The rehearsal project has 46 public tables, 139 public indexes, 64 public policies, 26 public triggers, 89 functions in public/private, and 78 SECURITY DEFINER functions. It shares the same seven extensions, but this does not make it structurally equivalent.

## Trigger inventory findings requiring provenance mapping

Production has 47 non-internal public triggers. The core commerce path currently includes:
- `orders`: initial timeline, customer/admin notifications, completed-order finance synchronization, price snapshot, loyalty/referral, and banned-customer write guard.
- `order_fulfillment`: paid-order-before-fulfillment guard.
- `wallet_transactions`: deposit linkage, order-payment recording, and treasury allocation.
- `wallets`: banned-customer write guard.
- `supplier_products` and `products`: HomsCard cost/price synchronization and SYP repricing.

These live triggers are catalog facts, not proof of when or how they were first installed. Their function bodies, ownership, grants, and migration provenance must be mapped before replay equivalence can be claimed.

## Security interpretation

The 31 RLS-enabled/no-policy tables were recorded as an inventory finding, not a proposed change. Do not add broad policies merely to make the count look complete. Verify grants and intended access paths (including service-role and Edge Function use) first. Likewise, pinned search_path is a positive metadata check but does not replace review of function bodies, EXECUTE grants, ownership, or SECURITY DEFINER authorization logic.


## Core access-control and index evidence

Production core-table policies were inspected from `pg_policies`:

- `orders`, `profiles`, `wallets`, `wallet_transactions`, and `deposit_requests` expose authenticated SELECT only for the owning user (profiles also allow owner UPDATE).
- `order_fulfillment` and `supplier_products` and `suppliers` explicitly deny anon/authenticated client access through false policies.
- `order_status_events` allows authenticated users to select events only when the parent order belongs to their `auth.uid()`; client INSERT/UPDATE/DELETE are denied.
- No policy was found on the listed core tables that grants broad client writes.

The production catalog currently grants EXECUTE to `anon`, `authenticated`, or `PUBLIC` on seven SECURITY DEFINER routines:
- `private.baran_can_upload_support_attachment(uuid,text)` (authenticated)
- `private.baran_link_shamcash_event_after_event_insert()` (PUBLIC)
- `public.baran_admin_storefront_manager(...)` (authenticated)
- `public.get_my_baro_coupon_quote()` (authenticated)
- `public.get_my_loyalty_coupons()` (authenticated)
- `public.get_my_loyalty_reward_config()` (authenticated)
- `public.redeem_loyalty_coupon(...)` (authenticated)

This list is a review queue, not proof of an exploitable defect. In particular, the PUBLIC grant on the private ShamCash trigger function should be traced to its trigger-only invocation and explicit authorization checks. Do not revoke grants or alter policies as part of migration reconciliation without a separate reviewed change and regression tests.

Critical commerce indexes confirmed in production include:
- `orders_user_client_request_unique` for idempotent customer order creation;
- unique partial indexes preventing duplicate order payment and refund ledger rows;
- `wallet_transactions_one_deposit_request_per_type`;
- `supplier_products_supplier_id_product_id_key` and preferred/product lookup indexes;
- `order_fulfillment_dispatch_queue_idx` for queued/awaiting/manual-review work.

These are part of the production behavior contract and must be preserved exactly in any reconstructed baseline.


## Follow-up correction: sequence inventory and unresolved member-code dependency

A deeper `pg_class` catalog query found five public sequences (the earlier `information_schema.sequences` count of one was incomplete for this role and is superseded):
- `baran_auto_support_queue_id_seq`
- `baran_homscard_catalog_change_events_id_seq`
- `baran_member_number_seq`
- `baran_visitor_events_id_seq`
- `fx_rate_snapshots_id_seq`

The live `profiles.member_code` definition is:
- type `text`, NOT NULL;
- default: `'BG-' || lpad(nextval('baran_member_number_seq')::text, 6, '0')`.

Unlike the four other listed public sequences, `baran_member_number_seq` has no sequence-to-column dependency row in `pg_depend` from the catalog query. This means the sequence is not currently recorded as an owned/identity sequence dependency of `profiles.member_code`. It may still be intentionally referenced by the default expression. Do not change ownership, default, sequence value, or member codes during reconstruction.

The live `deposit_requests.reviewer_type` is confirmed as `text NOT NULL DEFAULT 'admin'`, ordinal position 15. Exact-name repository search across indexed migration content still finds no occurrence in the 279 archived migration bodies; provenance remains unresolved and this column must be explicitly classified as a live-catalog/ledger delta.

This follow-up supersedes the earlier sequence count in this report: use the five-sequence `pg_class` inventory above, not the information_schema count.


## Trigger/function provenance pass (catalog vs archived migrations)

A read-only catalog export enumerated all 47 non-internal triggers in `public` and `private`. A focused repository search then classified the most safety-critical current triggers:

### Current production triggers with direct migration evidence
- `deposit_requests.baran_link_shamcash_event_after_deposit_insert` → `baran_link_shamcash_event_to_deposit_request()`: created in migration `20261113145233`; later regex hardening in `20261113145246`. The current function source matches the intended safe matching logic.
- `deposit_requests.baran_treasury_post_verified_customer_deposit` → `baran_post_verified_customer_deposit_to_treasury()`: created by `20261122153414`; later treasury automation follow-up in `20261122155709`. Its guard is restricted to newly approved customer ShamCash deposits; insert is idempotent by request reference.
- `order_fulfillment.baran_require_paid_order_before_fulfillment` → private payment guard: created in `20261112162049`. It blocks dispatch-state transitions unless a trusted payment intent is paid/refunded.
- `orders.baran_award_order_loyalty_points`: the trigger is created in `20261111142849_baran_automatic_loyalty_points_on_completed_orders.sql`; the function is then replaced/refined by `20261121073446`, `20261121091155`, `20261121153958`, and the main-branch `20261121193000` loyalty migration. The current live implementation includes later tier/multiplier refinements; it remains idempotent by order. The trigger is currently disabled in production, and no archived `DISABLE TRIGGER` statement was identified.
- HomsCard pricing triggers have migration provenance: `a_reprice_homscard_product_on_margin_change` (`20261128145956` and follow-up `20261128150309`), `products_price_homscard_on_insert` (`20261129070117`), `set_product_price_syp_new_currency` (`20261127000200` and later price-floor updates), and `supplier_products_sync_homscard_usd_price` (`20261128145932` and telecom extensions in December).
- `baran_push_notification_insert` → `baran_notify_push_on_insert()` has migration evidence in `20261106202255`.
- The paid-order wallet payment recorder and fulfillment guard are tracked in `20261112162049`; the ShamCash webhook-event linker and treasury posting routines are tracked in their November 13 and November 22 migrations.

### Live objects with unresolved or partial provenance
- `orders.baran_order_initial_timeline` → `baran_record_order_created_event()`: exact-name search finds no creation statement in the 279 archived migrations. Current live function inserts the initial `order_status_events` row. This is a material order-history behavior; preserve it and do not reconstruct it from guesswork.
- `orders.baran_notify_order_insert` has no exact trigger-name statement in the ledger. The base `baran_emit_notifications()` function is present in the November 6 notification migration, but the live function body now handles INSERTs and multiple tables (orders, deposits, support) beyond the original status-update body. The additional INSERT behavior is a catalog/ledger delta until the precise replacement statement is identified.
- `deposit_requests.reviewer_type` remains a live-only column with no exact-name migration statement found.
- `profiles.member_code` / `baran_member_number_seq`: current default is known, but sequence creation/ownership and original profile-column provenance remain unresolved.

### Safety consequence
Do not drop/recreate any trigger, replace any function, alter RLS, or change grants as part of this recovery pass. In particular, preserve order creation, order status notifications/timeline, paid-order fulfillment guard, HomsCard pricing, and treasury idempotency behavior. The trigger inventory is evidence for a future disposable replay, not an instruction to apply corrective SQL to production.


## Direct live source review: order timeline and notifications

The live definitions were retrieved read-only from `pg_get_functiondef`:

- `public.baran_record_order_created_event()` is a SECURITY DEFINER trigger function with pinned empty search_path. It inserts exactly one initial event per trigger invocation into `order_status_events`, with `old_status=NULL`, `new_status=NEW.status`, and the customer-facing initial-receipt message. It has no client-facing EXECUTE grant in the inspected routine-privilege view (owner `postgres` only). No archived migration match was found for this function or its trigger name.
- `public.baran_emit_notifications()` is also SECURITY DEFINER with pinned empty search_path and owner-only EXECUTE in the inspected view. The current body routes notifications for deposit insert/status changes, support ticket insert/update, and order insert/status changes. This confirms the live extra INSERT and multi-table behavior; the November 6 migration provenance covers an earlier function implementation, not this full live body.
- `public.baran_sync_completed_order_finance()` is SECURITY DEFINER with pinned empty search_path. The live body prevents changing a completed order after finance posting, requires supplier cost/currency/rate, and writes USD/SYP finance entries idempotently per order/currency. Preserve this guard and accounting behavior.
- `public.set_order_price_snapshot()` is not SECURITY DEFINER; it validates active product price and exchange rate, snapshots price/rate onto a new order, and preserves the HomsCard SYP price floor. It is an essential checkout invariant.

This review strengthens the safety classification but does not prove the timeline function's origin. The exact current source is not a substitute for its missing migration history. Any future baseline candidate must include the current definitions only after independent verification and replay tests, and must never overwrite production directly.


## Follow-up: disabled loyalty trigger and sequence dependency verification

A targeted production catalog query checked all non-internal triggers for disabled state, the member-code sequence dependency, and selected SECURITY DEFINER function ACLs.

- Exactly one non-internal trigger was found disabled in the inspected database: `public.orders.baran_award_order_loyalty_points` (`tgenabled='D'`). No other disabled non-internal triggers were returned by the catalog query.
- The trigger itself has direct migration provenance: `20261111142849` creates it after dropping any prior same-name trigger; later loyalty migrations `20261121073446`, `20261121091155`, and `20261121153958` refine the reward function. The archived creation migration contains a normal `CREATE TRIGGER`, not a disable statement. A targeted repository search did not identify a matching `DISABLE TRIGGER` statement. Therefore the current disabled state is a live catalog fact whose cause/time is unresolved; it may reflect an operational/manual change or another unlocated mechanism. Do not enable it as part of this audit.
- The current loyalty trigger function is SECURITY DEFINER, owned by `postgres`, with pinned empty `search_path`; its function ACL is owner-only (`{postgres=X/postgres}`). This does not explain why the trigger is disabled.
- `profiles.member_code` default calls `nextval('baran_member_number_seq')`, but `pg_get_serial_sequence('public.profiles','member_code')` returns NULL and no sequence-to-column ownership dependency was found. The sequence is owned by `postgres`. Do not add ownership, reset/advance it, or alter member codes without independent provenance and a separate migration.
- The selected trigger functions `baran_award_order_loyalty_points()`, `baran_record_order_created_event()`, `baran_emit_notifications()`, `notify_admin_order_failed()`, and `qualify_customer_referral_on_first_completed_order()` all showed owner-only EXECUTE ACLs for `postgres` in the inspected catalog result; all were SECURITY DEFINER. The first three use an empty pinned search_path; the latter two pin `search_path=public`. No client EXECUTE grants were shown for these selected routines.

### Operational interpretation

The disabled loyalty trigger is not evidence that loyalty is broken or should be switched back on. It means completed-order loyalty awarding is currently not invoked by this trigger. Before any change, inspect the feature's current product intent, customer-visible loyalty UI, finance cap rules, duplicate/idempotency guarantees, and historical disable reason. Keep the current disabled state unchanged until that separate decision is explicitly reviewed and regression-tested.


## Follow-up: confirmed provenance for three production-only core columns

A targeted repository-wide code search was cross-checked against the archived production migration files and the current live column definitions.

- `order_fulfillment.supplier_delivery` and `order_fulfillment.supplier_order_uuid` are not unexplained drift. Both are explicitly added by migration `20261127000100_homscard_variable_order_lifecycle.sql` (the archived production copy is `20261127161445_homscard_variable_order_lifecycle.sql`). Their live types are `text` and `uuid`, respectively. They are used by the HomsCard create/reconcile lifecycle to persist delivery and tie reconciliation to the exact supplier attempt. Preserve them; do not infer them to be bootstrap columns.
- `wallet_transactions.baro_manual_order_id` is explicitly added by the BARO wallet-charge migration `20261120013903_baro_wallet_charge_on_completion.sql` (also represented in the production migration archive). It is a nullable UUID FK to `leo_manual_orders(id)` with `ON DELETE RESTRICT`, and has a partial unique index for BARO wallet-charge transactions. This is a later additive column, not bootstrap evidence. Preserve the accounting link and uniqueness protection.
- `deposit_requests.reviewer_type` remains unresolved: live definition is `text NOT NULL DEFAULT 'admin'`, but no exact-name statement was found in the 279 archived migration bodies or repository code search beyond audit documentation. Do not remove it or synthesize an ALTER statement.
- The migration history for `profiles.member_code` and `baran_member_number_seq` also remains unresolved. Current live default and sequence dependency were recorded above; repository search found references in documentation but no reliable creation migration. Do not change the default, sequence ownership, or generated member codes.

### Updated classification

The three previously flagged production-only columns are now split:
1. `supplier_delivery`: migration-proven.
2. `supplier_order_uuid`: migration-proven.
3. `baro_manual_order_id`: migration-proven.

The remaining unexplained column-level issue in this core set is `deposit_requests.reviewer_type`; the member-code sequence is a separate unresolved object/default provenance issue. This narrows the delta but does not establish a pre-first-migration bootstrap schema or clear the global migration freeze.


## Follow-up: live idempotency/index safeguards confirmed

A read-only `pg_indexes` inspection of the core production tables confirmed these live protections are present:

- `orders_user_client_request_unique`: unique `(user_id, client_request_id)` where request ID is not null.
- `wallet_transactions_one_order_payment` and `wallet_transactions_one_order_refund`: separate partial unique indexes per order and transaction type.
- `wallet_transactions_one_deposit_request_per_type`: unique deposit-request/type pair.
- `wallet_transactions_baro_manual_order_charge_uidx`: partial unique BARO wallet-charge link, matching the later `baro_manual_order_id` migration.
- `deposit_requests_transfer_reference_unique`: unique normalized transfer reference per payment method.
- `order_fulfillment_dispatch_queue_idx`: dispatch/retry queue index covering queued, awaiting-result, and manual-review states.

These are current catalog facts, not permission to rebuild or alter the indexes. They should be included in the future disposable replay parity checklist because they protect checkout idempotency, ledger deduplication, deposit duplicate prevention, and supplier reconciliation performance.


## Follow-up: exact reviewer column and member-sequence metadata

A focused read-only production catalog query confirmed:

- `deposit_requests.reviewer_type` is the 15th live column, type `text`, `NOT NULL`, default `'admin'::text`; it is not an identity or generated column. This is consistent with the earlier observed ordinal gap at positions 13–14 after the tracked removal of `recipient_id` and `owner_exchange_rate`. It does not reveal whether `reviewer_type` was added manually, dynamically, or by omitted historical SQL. Its origin remains unresolved.
- `public.baran_member_number_seq` is a bigint sequence with start 1, minimum 1, increment 1, cache 1, no cycling, and owner `postgres`. Its sequence metadata can be documented, but its original creation point and historical counter state are not available from the current catalog metadata query.
- The dependency catalog does show a normal dependency from the `profiles.member_code` default expression (`pg_attrdef`) to this sequence (`deptype='n'`), but not an ownership/automatic dependency from the column. This refines the earlier shorthand: the sequence is referenced by the default, while not `OWNED BY` the column. Do not change sequence value, ownership, or the default.

### Current unresolved-object disposition

The focused code and 279-migration searches did not locate:
1. an exact migration or source-code creation statement for `deposit_requests.reviewer_type`;
2. a `CREATE SEQUENCE` migration for `baran_member_number_seq` or the original `profiles.member_code` default;
3. a migration creating `baran_order_initial_timeline` / `baran_record_order_created_event()`.

These are still unresolved provenance gaps, not defects that justify corrective production SQL. The current live definitions and behavior must be preserved in any future baseline candidate, but their pre-ledger vs out-of-band origin cannot be asserted.


## Newly recovered historical conversation evidence (2026-11-04)

A search across the user's earlier ChatGPT conversations surfaced an assistant-generated SQL setup message dated **2026-11-04 15:44:42 UTC**, before the first archived production migration (`20261105004511`). A subsequent conversation-context retrieval returned an indexed prior-assistant-output summary of the SQL setup, including table definitions and the final policy name `Read own transactions`; it did not return the raw SQL text. Therefore the structured details below are recovered historical evidence, but the byte-for-byte original DDL still needs to be surfaced from the original conversation/export. The recovered index identifies SQL intended to create:

- `public.profiles`
- `public.wallets`
- `public.orders`
- `public.wallet_transactions`
- function `public.handle_new_user()`
- trigger `on_auth_user_created`
- RLS and policies for the above core tables

A later message on 2026-11-04 16:30 UTC generated the first `index.html` Supabase integration, which queried `wallets(user_id,balance_usd,balance_syp)` and used Supabase Auth. The user confirmed saving the integration commit at 16:32 UTC.

**Evidence classification:** this is a strong historical lead and confirms a literal bootstrap SQL artifact existed in the 2026-11-04 conversation. The indexed start/end markers and object names are evidence, but the actual SQL body has not yet been returned into this audit context. Therefore no original column definitions, data types, defaults, keys, constraints, policy expressions, function body, or trigger body are asserted from this evidence. Do not synthesize these definitions from the current production catalog.

**Recovery action:** preserve this dated conversation as a candidate bootstrap source. If the full 2026-11-04 conversation can be surfaced/exported with its original SQL message, compare the exact text against the current production catalog and the 279-migration archive, then validate the candidate in a disposable database. Until then, the global migration freeze remains in place. This evidence does not justify applying SQL to production or changing the HomsCard/order path.


### Additional recovered bootstrap execution and RLS evidence

Further retrieval from the same 2026-11-04 conversation established:

- At **15:46:08 UTC**, the user reported that the Supabase SQL Editor warned about destructive operations; the user executed the bootstrap SQL and received **`Success. No rows returned`** at **15:46:45 UTC**.
- At **15:49:55 UTC**, the user confirmed that all four tables were visible in the database: `profiles`, `wallets`, `orders`, and `wallet_transactions`.
- The original RLS policy names and predicates are recoverable from the conversation index:
  - `Read own profile`: `USING ((select auth.uid()) = id)`
  - `Update own profile`: both `USING` and `WITH CHECK` use `((select auth.uid()) = id)`
  - `Read own wallet`: `USING ((select auth.uid()) = user_id)`
  - `Read own orders`: `USING ((select auth.uid()) = user_id)`
  - `Create own orders`: `WITH CHECK ((select auth.uid()) = user_id)`
  - `Read own transactions`: `USING ((select auth.uid()) = user_id)`
- At **16:52:09 UTC**, the user encountered `permission denied for table wallets` while loading the wallet. The assistant's follow-up at 16:52:10 UTC instructed granting SELECT on `wallets` to `authenticated` while retaining RLS, and replacing a policy named `Users can view their own wallet` with a predicate `auth.uid() = user_id`. The retrieved snippet is truncated before the full SQL; treat the grant/policy change as a later adjustment to the initial bootstrap, not part of the 15:44 original definition.

This establishes that the 2026-11-04 bootstrap was not merely proposed: the user executed it successfully and verified the four relations existed. It is now the strongest candidate evidence for the original core bootstrap. Exact table DDL, `handle_new_user()` body, trigger body, and full wallet permission-fix SQL still need the literal original message surfaced before a faithful replay can be authored.


### Recovered table-definition details from the original 2026-11-04 conversation index

A narrower conversation retrieval recovered the original assistant SQL message's table definitions at **2026-11-04 15:44:42 UTC**. The conversation index provides structured definition details (not a byte-for-byte export of the SQL). Record these as **historical conversation evidence**, to be checked against the literal original message before treating them as replay-ready DDL:

| Table | Recovered original fields and constraints |
| --- | --- |
| `public.profiles` | `id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE`; `full_name text`; `created_at timestamptz DEFAULT now()`. |
| `public.wallets` | `user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE`; `balance_usd numeric(12,2) DEFAULT 0`; `balance_syp numeric(14,2) DEFAULT 0`; `created_at timestamptz DEFAULT now()`. |
| `public.orders` | `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`; `user_id uuid NOT NULL REFERENCES auth.users(id)`; `product_code text NOT NULL`; `player_id text`; `quantity integer DEFAULT 1 CHECK (quantity > 0)`; `status text DEFAULT 'pending'`; `created_at timestamptz DEFAULT now()`. |
| `public.wallet_transactions` | `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`; `user_id uuid NOT NULL REFERENCES auth.users(id)`; `amount numeric(12,2) NOT NULL`; `currency text CHECK (currency IN ('USD','SYP'))`; `transaction_type text NOT NULL`; `description text`; `created_at timestamptz DEFAULT now()`. |

The same retrieval confirms the initial `handle_new_user()` inserted a profile row and a wallet row when a new auth user was created. It also confirms an `AFTER INSERT` trigger named `on_auth_user_created` on `auth.users`, invoking `handle_new_user()`. The initial version therefore predates the later 2026-11-21 replacement that additionally inserts `customer_loyalty`.

The original setup enabled RLS on all four tables and created the six owner-scoped policies listed in the previous section. The indexed predicates were:
- `Read own profile`: `USING ((select auth.uid()) = id)`
- `Update own profile`: `USING ((select auth.uid()) = id)` and `WITH CHECK ((select auth.uid()) = id)`
- `Read own wallet`: `USING ((select auth.uid()) = user_id)`
- `Read own orders`: `USING ((select auth.uid()) = user_id)`
- `Create own orders`: `WITH CHECK ((select auth.uid()) = user_id)`
- `Read own transactions`: `USING ((select auth.uid()) = user_id)`

**Important limits:** the retrieval is a structured summary of the original SQL, not the complete literal SQL text. It does not expose whether RLS was FORCEd, exact policy role lists/command clauses beyond the names and predicates recorded, explicit table grants, full function attributes/body, or exact trigger syntax. Do not invent these details. The first tracked migration's privilege revokes and later wallet permission fix must be modelled as separate chronological changes.

The later 2026-11-04 wallet fix is separately recorded: the user saw `permission denied for table wallets`; a follow-up instructed granting `SELECT` on `wallets` to `authenticated` while keeping RLS, and replacing a policy named `Users can view their own wallet` with predicate `auth.uid() = user_id`. The full fix SQL is not recovered, so do not treat it as exact replay DDL.

### Historical bootstrap confidence update

This conversation evidence now provides a credible candidate for the original four-table bootstrap and owner-scoped RLS shape. It is materially stronger than subtracting later columns from today's catalog, but remains less authoritative than the literal SQL export or a dated pre-ledger schema dump. It narrows the reconstruction gap for the four tables; it does not resolve `deposit_requests`, `suppliers`, `supplier_products`, `order_fulfillment`, `order_status_events`, the member-code sequence, or unexplained live triggers/columns.

No SQL was executed in production or staging while recording this evidence.


## Cross-check against exact early migration SQL (2026-12-14)

The archived SQL files for the first tracked changes were fetched and read. They provide several direct chronology checks against the recovered 2026-11-04 conversation summary:

1. **Orders INSERT policy:** migration 20261105004527 drops 'Create own orders' and creates 'Create own pending orders', preserving the owner predicate and adding status = 'pending'. This matches the recovered original policy name 'Create own orders' and its owner-only predicate. It is direct evidence of a policy evolution, not just a column-name inference.
2. **Wallet SELECT policy:** migration 20261105004511 drops 'Users can view their own wallet' with IF EXISTS. The 2026-11-04 16:52 conversation retrieval had already surfaced a later wallet permission fix that replaced the initial 'Read own wallet' policy with a policy named 'Users can view their own wallet'. This is a strong chronological match explaining the otherwise puzzling first-migration DROP. The exact permission-fix SQL remains unrecovered; do not assume its grants beyond the retrieved instruction to grant SELECT to authenticated.
3. **Wallet constraints:** migration 20261105004548 adds nonnegative checks to balance_usd and balance_syp; the original conversation summary specifies numeric defaults but no such checks. This is consistent with those constraints being later additions.
4. **Order snapshots:** migration 20261105201020 adds five order snapshot fields (exchange rate, unit prices, and total prices), while the recovered original orders definition has seven fields. This is consistent with the chronological delta.
5. **Profile phone and checks:** migration 20261105204716 adds phone, adds full-name/phone length checks, and creates current own-profile policies. The recovered original profile definition has only id, full_name, and created_at; phone and these length checks are later.
6. **Idempotent order checkout:** migration 20261108125936 adds orders.payment_currency, orders.client_request_id, wallet_transactions.order_id, the unique request/payment indexes, and baran_create_wallet_order(...). These are later checkout-hardening additions, not part of the 2026-11-04 bootstrap.
7. **Deposit ledger linkage:** migration 20261108212245 adds wallet_transactions.deposit_request_id, backfills from descriptions, adds an FK and unique index, and creates a before-insert linker trigger. This is later deposit idempotency work.

### Important correction: profiles.member_code

The recovered 2026-11-04 original profiles definition lists exactly id, full_name, and created_at; it does not list member_code. Earlier candidate subtraction had tentatively included member_code as a possible pre-ledger column because no tracked ALTER adding it was found. That candidate is now withdrawn. Current member_code and its default/sequence are a later unexplained live-vs-ledger delta (or an omitted source), not part of the recovered initial profile definition. Preserve the current column/default/sequence; do not remove them.

### Updated confidence

The recovered 2026-11-04 conversation and the exact first migrations now form a coherent sequence for the four core tables and initial RLS:
- original owner-scoped policies existed;
- a later wallet read-permission fix apparently renamed the wallet policy;
- first migration removes that later wallet policy and tightens grants;
- second migration narrows order inserts to pending status;
- subsequent migrations add balance checks, order snapshots, profile phone/validation, and secure idempotent wallet checkout.

This is strong cross-evidence for chronology. It is still not a byte-for-byte export of the original bootstrap or the full later wallet fix, so no runnable bootstrap SQL is generated from this summary. All work remains documentation-only and read-only against databases.


## Follow-up: live auth bootstrap and automatic-RLS hooks (read-only, 2026-12-14)

The production catalog was queried directly for the current function definitions and trigger bindings. This is live-state evidence only; it does not establish when the functions or triggers were first created.

### Auth user creation

- `auth.users` has an enabled row trigger `on_auth_user_created` defined as `AFTER INSERT ... EXECUTE FUNCTION handle_new_user()`.
- Current `public.handle_new_user()` is `SECURITY DEFINER` with pinned empty `search_path`.
- Its current body inserts the new auth user ID into `public.profiles`, `public.wallets`, and `public.customer_loyalty`, each using conflict-safe insertion.
- The current three-table body matches the archived replacement migration `20261121154653` for the loyalty addition. It must not be mistaken for the original 2026-11-04 two-table behavior recovered from the conversation index.
- The first tracked migration `20261105004511` directly proves that zero-argument `handle_new_user()` already existed at that point and revokes direct EXECUTE from `PUBLIC`, `anon`, and `authenticated`. Existing auth-trigger invocation is explicitly expected to continue.

### Automatic RLS event hook

- Production has event trigger `ensure_rls`, enabled (`evtenabled='O'`) for `ddl_command_end`, tagged for `CREATE TABLE`, `CREATE TABLE AS`, and `SELECT INTO`.
- It invokes `public.rls_auto_enable()`.
- Current `rls_auto_enable()` is `SECURITY DEFINER` with `search_path=pg_catalog`. It inspects `pg_event_trigger_ddl_commands()` and enables RLS only for newly created table/partitioned-table objects in schema `public`; errors are caught and logged.
- The first tracked migration `20261105004511` proves the zero-argument function existed before that migration and revokes direct EXECUTE from `PUBLIC`, `anon`, and `authenticated`. No `CREATE FUNCTION public.rls_auto_enable()` statement was found in the 279 archived production migrations.
- The event trigger itself is not a row trigger and therefore does not appear in the ordinary `pg_trigger` inventory; it must be inspected through `pg_event_trigger`.

### What this proves — and does not prove

This confirms the current auth signup and automatic-RLS mechanisms are present and active. It also confirms both functions predate the first tracked migration. It does **not** recover their original function bodies, original security attributes, original creation timestamps, or the exact SQL that created the event trigger. The original `handle_new_user()` body remains supported only by the dated conversation summary (profile + wallet inserts); the exact original SQL is still unavailable.

**Safety:** no function, trigger, event trigger, grant, policy, or table was modified. Do not recreate, replace, disable, or enable any of these objects during migration recovery. Preserve the current live definitions in a future candidate baseline only after independent source capture and disposable replay.


## Follow-up: supplier and fulfillment core tables — live catalog and migration provenance (read-only, 2026-12-14)

A targeted production catalog pass inspected column order/types/defaults, constraints, RLS policies, and non-internal triggers for `suppliers`, `supplier_products`, `order_fulfillment`, and `order_status_events`. No application rows were selected and no database objects were changed.

### What the migration archive proves

- `suppliers`: migration `20261109165244` creates the private supplier API configuration with a foreign key to the already-existing `public.suppliers(id)`. The later HomsCard integration migration inserts the HomsCard supplier row. No `CREATE TABLE public.suppliers` statement was found in the archived production migrations. The original table definition and its creation provenance remain unresolved.
- `supplier_products`: migration `20261109165725` uses the relation in supplier dispatch/product lookup; migration `20261111131359` adds `input_schema jsonb` and its array/length validation. No `CREATE TABLE public.supplier_products` statement was found. The base definition remains unresolved.
- `order_fulfillment`: migration `20261106135924` adds supplier cost snapshot fields to an already-existing relation. Migration `20261109165244` adds dispatch, retry, refund, and idempotency lifecycle fields. Migration `20261127161445` adds `supplier_delivery` and `supplier_order_uuid`. The current two latter columns are therefore later, migration-proven additions; the base table definition still has no recovered CREATE TABLE statement.
- `order_status_events`: migration `20261109165244` inserts status events during supplier refund handling, proving the relation was expected by then. Later cleanup also references it. No CREATE TABLE statement, original schema definition, or creation migration was located. The current initial-order timeline trigger/function also remains unproven in the migration archive.

### Current production column inventory (catalog facts, not bootstrap DDL)

- `suppliers` (9 columns): `id uuid NOT NULL DEFAULT gen_random_uuid()`; `name text NOT NULL`; nullable `contact_name`, `contact_phone`, `contact_email`; `notes text NOT NULL DEFAULT ''`; `is_active boolean NOT NULL DEFAULT true`; `created_at` and `updated_at timestamptz NOT NULL DEFAULT now()`.
- `supplier_products` (12 columns): `id uuid NOT NULL DEFAULT gen_random_uuid()`; `supplier_id uuid NOT NULL`; `product_id uuid NOT NULL`; nullable `supplier_sku`; `unit_cost numeric(20,8) NOT NULL`; `currency text NOT NULL`; `is_preferred boolean NOT NULL DEFAULT false`; nullable `lead_time_hours`; `notes text NOT NULL DEFAULT ''`; timestamps default now(); `input_schema jsonb NOT NULL DEFAULT []`.
- `order_fulfillment` (21 columns): `order_id uuid NOT NULL` (primary key); nullable `supplier_id`, `supplier_reference`, `updated_by`; supplier status and internal notes; timestamps; supplier cost/currency/rate snapshots; dispatch state/count/timestamps/retry; refund status/transaction; failure reason/idempotency key; and the later `supplier_delivery text` and `supplier_order_uuid uuid`.
- `order_status_events` (7 columns): `id uuid NOT NULL DEFAULT gen_random_uuid()`; `order_id uuid NOT NULL`; nullable `old_status`; `new_status text NOT NULL`; `customer_message text NOT NULL DEFAULT ''`; nullable `changed_by uuid`; `created_at timestamptz NOT NULL DEFAULT now()`.

These are exact current catalog observations only. They must not be reverse-engineered into original CREATE TABLE statements without historical evidence.

### Current constraints and relationships

- `suppliers`: primary key on `id`; name trimmed length 2–120; notes maximum 2000.
- `supplier_products`: primary key; unique `(supplier_id, product_id)`; supplier and product FKs use `ON DELETE RESTRICT`; currency limited to USD/SYP; unit cost nonnegative; lead time nonnegative when present; notes maximum 1000; input schema must be a JSON array with at most 12 entries.
- `order_fulfillment`: primary key `order_id`; order FK cascades on delete; supplier FK sets null on delete; updated_by FK sets null; dispatch attempt count nonnegative; dispatch/refund/supplier statuses constrained to enumerated values; costs nonnegative; currency USD/SYP; positive exchange rate when present; internal notes maximum 2000.
- `order_status_events`: primary key `id`; order FK cascades on delete; changed_by FK sets null; customer message maximum 500 characters.

All listed constraints were validated in the live catalog snapshot. Their current presence does not identify their original installation migration unless separately cited above.

### Current client access policies

- `suppliers` and `supplier_products`: anon/authenticated client access denied by ALL policies with `USING false` and `WITH CHECK false`.
- `order_fulfillment`: same deny-client-access policy.
- `order_status_events`: authenticated SELECT only when the parent order belongs to `auth.uid()`; client INSERT, UPDATE, DELETE explicitly denied.

### Current operational triggers that must be preserved

- `order_fulfillment.baran_require_paid_order_before_fulfillment`: BEFORE INSERT or UPDATE OF `dispatch_state`; invokes the private paid-order guard. Migration provenance is already recorded as `20261112162049`. Never remove or bypass it.
- `supplier_products.supplier_products_sync_homscard_usd_price`: AFTER INSERT or UPDATE of unit_cost, currency, preferred flag, supplier, or product; invokes HomsCard USD price synchronization. Its migration provenance is recorded as `20261128145932` and later telecom extensions.
- No non-internal trigger was returned for `suppliers` or `order_status_events` in this focused catalog query. The separate `orders.baran_order_initial_timeline` trigger inserts into `order_status_events`; it is not attached to the event table.

### Remaining gaps and safety decision

The original bootstrap for these four relations is not recoverable from the current 279 migration bodies. The evidence only establishes that they existed by the dates of their earliest references/ALTER operations. The exact original CREATE TABLE statements, base indexes, original grants, and initial policies are not established by this pass.

Do not synthesize bootstrap SQL from current definitions, do not add/drop policies, and do not alter supplier mappings, product prices, dispatch state, delivery, refunds, or checkout. Keep the migration freeze until a literal historical source or a rigorously labeled candidate bootstrap can be replayed in a disposable database and compared structurally with production.


## Follow-up: indexes, table grants, and supplier RPC execution ACLs (production catalog, read-only, 2026-12-14)

A further metadata-only pass recorded current index definitions, information_schema table grants, and execution privileges for supplier/fulfillment routines. No application rows were queried and no database objects were modified.

### Critical indexes observed

- Checkout idempotency: unique partial `orders_user_client_request_unique(user_id, client_request_id)` when client_request_id is not null.
- Wallet ledger deduplication: unique partial indexes for one `order_payment` per order, one `order_refund` per order, and one transaction type per deposit request.
- BARO ledger deduplication: unique partial `wallet_transactions_baro_manual_order_charge_uidx`.
- Supplier mapping integrity: unique `supplier_products(supplier_id, product_id)`; unique nonblank supplier SKU per supplier.
- Supplier fulfillment queue: partial `order_fulfillment_dispatch_queue_idx(dispatch_state, next_retry_at, updated_at)` for queued, awaiting_result, and manual_review states.
- Order event history: `order_status_events_order_idx(order_id, created_at DESC)`.
- Additional owner/order/reviewer lookup indexes were recorded for the core tables.

These indexes are current production invariants. Preserve their exact uniqueness predicates and expressions in any replay/parity validation. Do not rebuild them from guessed SQL.

### Table grants observed (information_schema view)

- Client role `authenticated` has SELECT on `orders`, `profiles`, `wallets`, `wallet_transactions`, and `order_status_events`; RLS policies further scope row access.
- `authenticated` has INSERT and SELECT on `deposit_requests`; its RLS policies remain the row-level boundary.
- No `anon` table grants appeared for the inspected core relations.
- `suppliers`, `supplier_products`, and `order_fulfillment` showed service-role and owner grants, but no direct authenticated client grants in the information_schema result.
- The information_schema result is not a complete effective-privilege proof: inherited role membership, column-level grants, default privileges, and PostgREST exposure configuration need separate review. Do not infer a missing grant or change grants from this inventory alone.

### Supplier and fulfillment function ACL snapshot

The inspected supplier/fulfillment SECURITY DEFINER routines are owned by postgres and pin an explicit search_path. Their current EXECUTE privilege checks showed:
- Admin supplier configuration, integration-data, simulation, manual-fulfillment, supplier prepare/finalize, balance, and health routines: service_role true; anon/authenticated false.
- The private paid-order fulfillment guard and order-created timeline trigger function: no direct anon/authenticated/service_role EXECUTE grants, consistent with trigger-only/internal invocation.
- The authorized failed-supplier-refund routine: service_role true; anon/authenticated false.
- The older two-argument refund routine showed no direct client/service_role grant in the inspected ACL check.

This is an ACL snapshot, not an instruction to grant or revoke anything. Verify exact function ACL arrays and call paths before any future permission change.

### Reviewer metadata remains unresolved

Live `deposit_requests.reviewer_type` is `text NOT NULL DEFAULT 'admin'`. Exact-name searches across the archived 279 production migrations did not locate its introduction. Preserve it; do not fabricate an ALTER migration or infer the original reviewer taxonomy.

### Current gate

The current production catalog now has a stronger recorded parity checklist for checkout, wallet ledger, supplier mapping, fulfillment retry, and customer event history. However, the original bootstrap DDL and complete effective ACL/default-privilege provenance are still incomplete. The global migration freeze therefore remains in force. No production DDL/DML, grants, function changes, supplier calls, orders, balances, or prices were changed.


### Effective table privilege cross-check and guarded write paths

A separate `has_table_privilege` check confirmed effective privileges for anon, authenticated, and service_role on the nine core tables:

- RLS is enabled on all nine; FORCE ROW LEVEL SECURITY is false on all nine.
- anon has no SELECT/INSERT privilege on any of the nine inspected relations.
- authenticated has SELECT on orders, profiles, wallets, wallet_transactions, and order_status_events; INSERT and SELECT on deposit_requests; no direct INSERT/UPDATE/DELETE on the other inspected relations.
- service_role has direct SELECT/INSERT/UPDATE/DELETE on suppliers, supplier_products, order_fulfillment, and order_status_events, and SELECT/INSERT on deposit_requests.
- service_role has SELECT but no direct INSERT/UPDATE/DELETE on orders, profiles, wallets, and wallet_transactions in this effective privilege check. This reinforces that customer order and wallet writes are mediated through narrow SECURITY DEFINER RPCs rather than broad table writes.

A source-name and privilege scan identified current write-path RPCs including `baran_create_wallet_order`, `baran_create_homscard_selected_order`, and the BARO customer-order variants. They are SECURITY DEFINER and currently executable by service_role but not anon/authenticated directly. The HomsCard selected-order RPC remains a sensitive checkout path and was only inspected as metadata; it was not invoked or changed.

This is stronger evidence than the information_schema grant listing alone. Still, preserve exact function bodies, owner, search_path, ACL, RLS policy, and index semantics together during any future disposable replay. RLS not being FORCEd is not itself a defect because privileged owners/SECURITY DEFINER routines intentionally operate under their execution context; do not toggle FORCE based on this inventory.


## Follow-up: exact live bootstrap hooks and core RLS policies (production read-only, 2026-12-14)

A focused catalog query captured the exact current definitions for `public.handle_new_user()`, `public.rls_auto_enable()`, their trigger bindings, and the nine core-table RLS policies.

### Current auth signup function — do not mistake for original bootstrap

Current live `public.handle_new_user()` is SECURITY DEFINER, owned by postgres, with an empty pinned search_path and owner-only EXECUTE ACL. Its current body performs conflict-safe inserts into:
1. `public.profiles(id)`
2. `public.wallets(user_id)`
3. `public.customer_loyalty(user_id)`

The current trigger is enabled:
`CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION handle_new_user()`.

Historical evidence recovered from the 2026-11-04 conversation summary describes the initial function as inserting only into `profiles` and `wallets`. Thus the current third insert into `customer_loyalty` is a later/current behavior and must not be copied into a reconstructed original bootstrap without provenance. The exact original function body is still not recovered byte-for-byte.

### Current automatic-RLS event hook

Live event trigger `ensure_rls` is enabled for `ddl_command_end`, tagged for `CREATE TABLE`, `CREATE TABLE AS`, and `SELECT INTO`, owned by postgres, and invokes `public.rls_auto_enable()`.

Current `rls_auto_enable()` is SECURITY DEFINER, owned by postgres, with `search_path=pg_catalog` and owner-only EXECUTE ACL. It reads `pg_event_trigger_ddl_commands()`, filters to table-creation command tags and table/partitioned-table objects in schema `public`, and executes `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` for the newly created relation; it logs and catches errors. Its exact original creation SQL/time remains unresolved. Preserve this event trigger and function; do not disable or replace them during baseline recovery.

### Exact current core RLS policy snapshot

- `orders`: authenticated SELECT only where `auth.uid() = user_id`.
- `profiles`: authenticated SELECT own row and UPDATE own row with matching WITH CHECK.
- `wallets`: authenticated SELECT own row only.
- `wallet_transactions`: authenticated SELECT own rows only.
- `deposit_requests`: authenticated SELECT own rows only.
- `order_status_events`: authenticated SELECT only when the parent order belongs to auth.uid(); anon/authenticated INSERT, UPDATE, DELETE are explicitly denied.
- `suppliers`, `supplier_products`, `order_fulfillment`: anon/authenticated ALL policies explicitly return false.
- All nine relations have RLS enabled; FORCE ROW LEVEL SECURITY is false in the current catalog. Do not change FORCE based on this observation alone.

### Signup and policy reconstruction warning

The recovered 2026-11-04 policy summary gives policy names and owner predicates for the original profile, wallet, order, and transaction policies, but does not recover every role/command clause byte-for-byte. The current policy snapshot includes later hardened deny policies and order-event ownership logic. Therefore the current policy set must not be substituted wholesale for the initial bootstrap policy set.

No production data or application rows were read. No trigger, function, policy, privilege, or schema object was changed.


### Provenance refinement: the loyalty insert is a tracked later change

The current third insert in `handle_new_user()` is now positively traced to migration `20261121154653_create_loyalty_account_for_new_auth_users.sql`. That migration replaces the function with the current three-insert body (profiles, wallets, customer_loyalty). Separately, the first production migration `20261105004511` revokes browser-role EXECUTE on the pre-existing zero-argument `handle_new_user()` and `rls_auto_enable()`, confirming both function signatures existed before that migration.

This narrows the timeline:
- Before `20261105004511`: both zero-argument functions already existed.
- The 2026-11-04 conversation summary describes initial signup provisioning of profiles and wallets.
- On `20261121154653`: the signup function was replaced to also provision `customer_loyalty`.
- Current live definition matches that later migration.

The original full body of `handle_new_user()`, and exact creation provenance/body for `rls_auto_enable()`, remain unverified. The current `on_auth_user_created` trigger is live and enabled, but the original trigger creation statement has not been recovered byte-for-byte.
