# Core Object Ledger Match Audit

**Snapshot date:** 2026-12-12  
**Production project:** `yabpmdzsiuyxxkcqakfs`  
**Scope:** Read-only comparison of current public objects on `orders`, `profiles`, `wallets`, and `wallet_transactions` against the 279-row production migration ledger.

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
