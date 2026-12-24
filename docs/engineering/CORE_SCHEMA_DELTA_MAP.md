# Core Schema Delta Map — Current Production vs. Later Migrations

**Snapshot date:** 2026-12-12  
**Production project:** Baran-Game, PostgreSQL 17.11  
**Purpose:** Narrow the pre-ledger bootstrap reconstruction by separating columns/constraints added by later tracked migrations from objects visible in the current live schema.

> This is a derived delta map, not a recovered historical schema. It does not contain executable DDL and must not be used as a migration.

## Evidence-backed column deltas

| Core table | Current live columns | Later migration additions / changes established from ledger | Candidate pre-ledger columns |
| --- | --- | --- | --- |
| `public.orders` | `id`, `user_id`, `product_code`, `player_id`, `quantity`, `status`, `created_at`, `exchange_rate`, `unit_price_usd`, `unit_price_syp`, `total_price_usd`, `total_price_syp`, `payment_currency`, `client_request_id` | `20261105201020` adds exchange-rate and four price snapshot columns. `20261108125936` adds `payment_currency` and `client_request_id`. `20261202065218` widens `total_price_usd` precision to `numeric(20,8)`. | `id`, `user_id`, `product_code`, `player_id`, `quantity`, `status`, `created_at` |
| `public.profiles` | `id`, `full_name`, `created_at`, `phone`, `member_code` | `20261105204716` adds `phone`, adds/refreshes full-name and phone length checks, and creates own-profile policies. Later referral tracking references `member_code`; no ledger statement found that adds it. | `id`, `full_name`, `created_at`, `member_code` (candidate; still needs original type/default proof) |
| `public.wallet_transactions` | `id`, `user_id`, `amount`, `currency`, `transaction_type`, `description`, `created_at`, `order_id`, `deposit_request_id`, `baro_manual_order_id` | `20261108125936` adds `order_id`; `20261108212245` adds `deposit_request_id`; `20261120013903` adds `baro_manual_order_id`. `20261202065218` widens `amount` to `numeric(20,8)`. | `id`, `user_id`, `amount`, `currency`, `transaction_type`, `description`, `created_at` |
| `public.wallets` | `user_id`, `balance_usd`, `balance_syp`, `created_at` | `20261105004548` adds nonnegative checks for both balances. `20261202065218` widens `balance_usd` to `numeric(20,8)`. | `user_id`, `balance_usd`, `balance_syp`, `created_at` |

## Additional facts from the current production catalog

- RLS is enabled (not forced) on all four core tables.
- Current customer policies are read-own-orders, read-own-profile, update-own-profile, read-own-transactions, and read-own-wallet.
- Current primary keys are `orders(id)`, `profiles(id)`, `wallet_transactions(id)`, and `wallets(user_id)`.
- Current foreign keys connect orders/profiles/wallets/transactions to auth users, and wallet transactions to orders, deposit requests, and BARO manual orders.
- Current triggers on these tables include order notifications, timeline, finance synchronization, price snapshotting, loyalty/referral processing, banned-customer write blocking, profile registration/referral registration, wallet treasury allocation, wallet payment recording, and deposit transaction linking.

These are observations of the **current** live database only. Most triggers, policies, indexes, and constraints were introduced or changed after the ledger began, so they cannot be assumed to have existed in this form before 2026-11-05.

## Constraints on historical reconstruction

The candidate pre-ledger column list is useful for narrowing investigation, but it does not prove:
- exact SQL types/precision, defaults, generated expressions, identity settings, or column order;
- original primary/foreign keys and their delete/update actions;
- original indexes, policies, grants, triggers, or function bodies;
- the original definitions of `handle_new_user()` and `rls_auto_enable()`;
- whether objects were created manually in the dashboard or by an external bootstrap process.

In particular, current `member_code` depends on `baran_member_number_seq`; this delta map does not establish the sequence's original definition or ownership.

## Next safe recovery step

Compare this candidate with any independently recovered pre-2026-11-05 schema artifact (developer workstation export, archived SQL, deployment bundle, or external repository). If none exists, build a **non-production clean-room reconstruction experiment** in an isolated disposable PostgreSQL environment, clearly mark inferred definitions, and compare its post-ledger schema with the live catalog. Do not connect that experiment to production.

## Production safety

No production DDL, DML, migration, migration-ledger repair, restore, supplier order, wallet operation, or price change is authorized by this document. Keep the migration freeze in place until the original bootstrap baseline is independently verified.


---

## Forward current-state baseline route — 2026-12-24

The missing historical pre-ledger bootstrap has not been recovered, and this delta map must not be presented as that historical source. To avoid a backup restore or application rollback, a separate current-state baseline candidate is now generated from the exact live catalog snapshot:

- Evidence: supabase/migration-recovery/live-catalog/production-public-catalog-2026-12-24.json
- Review-only DDL: supabase/migration-recovery/live-catalog/production-public-schema-baseline.candidate.sql
- Isolated rehearsal: .github/workflows/live-catalog-baseline-rehearsal.yml

This candidate represents the current production schema, not the pre-2026-11-05 schema. It is not to be combined with a replay of later migrations. The rehearsal applies it only to a fresh local Supabase instance and compares object counts. Production migration freeze remains active until the isolated test and detailed object comparison pass.
