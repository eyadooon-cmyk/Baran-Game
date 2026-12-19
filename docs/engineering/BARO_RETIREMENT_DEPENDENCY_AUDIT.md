# BARO manual retirement — live dependency audit

**Status:** read-only audit; proposal only; no production writes  
**Branch:** `baro-retirement-audit-plan`  
**Scope approved by operator:** retire BARO manual inside BARAN and remove the internal Lio Universe Store reference. Do not interact with Lio's external account/provider.  
**Hard invariants:** preserve HomsCard, automatic catalog, checkout, supplier dispatch, wallets, deposits, finance history, customer loyalty balances, and all unrelated admin/support functions.

## 1. Live production facts (read-only, 2026-12-20)

### BARO tables and row counts

| Table | Rows | Proposed handling |
|---|---:|---|
| `leo_manual_products` | 0 | Drop with BARO schema retirement |
| `leo_manual_orders` | 0 | Drop with BARO schema retirement |
| `leo_manual_order_events` | 0 | Drop with BARO schema retirement |
| `baro_manual_settings` | 1 | Remove stale BARO settings row/table; includes disabled state and stale Lio price-source text |
| `baro_manual_product_price_history` | 0 | Drop |
| `baro_manual_supplier_events` | 0 | Drop |
| `baro_staff_permissions` | 0 | Drop |
| `baro_manual_finance_entries` | 0 | Drop |
| `baro_manual_supplier_products` | 0 | Drop |
| `baro_manual_suppliers` | 1 | Remove the internal Lio Universe Store row and drop BARO-only table; no external provider action |
| `baro_manual_wallet_holds` | 0 | Drop |
| `baro_manual_external_sales` | 0 | Drop |
| `baro_manual_backup_snapshots` | 19 | **Retain as read-only historical archive**; no new snapshots |

The 19 retained snapshots document that product/order rows were already absent from live tables while the archive still retained earlier state. In particular, snapshots on Dec 1 and Dec 2 recorded 27 products; Dec 3 onward recorded zero products. The archive is not to be restored into the live catalog. Keeping it avoids unnecessary destruction of historical evidence.

The BARO settings row is disabled. Its `settings_json` still names “Lio Universe Store - Free Fire Robot public catalog”; this is an internal stale reference only. The sole `baro_manual_suppliers` row is Lio Universe Store, with no external contact details. User clarified Lio is an external supplier not connected to BARAN; only BARAN's internal stale record is in scope.

### Cron

One active job remains:

- `baro-manual-daily-backup`
- schedule `30 2 * * *`
- command `select public.baro_manual_create_backup_snapshot();`

It must be unscheduled in the reviewed forward migration. Do not run ad-hoc production SQL.

## 2. Shared-table dependencies — preserve unrelated data and behavior

### Wallet / treasury

- `wallet_transactions.baro_manual_order_id` is nullable; current non-null count is 0.
- Its FK points to `leo_manual_orders`.
- Current `baro_manual_wallet_charge` transaction count is 0.
- Trigger `baran_treasury_allocate_baro_wallet_charge` on `wallet_transactions` calls `baran_allocate_baro_wallet_charge_to_treasury()`; this function handles only BARO wallet charges.
- Current `admin_treasury_entries` count for `baro-wallet-allocation:%` references is 0.
- The other two triggers on `wallet_transactions` are unrelated and must remain:
  - `baran_wallet_order_payment_record`
  - `wallet_transactions_link_deposit_request`

Proposed: remove only the BARO-specific treasury trigger/function and BARO FK/column after code-reference tests. Do not drop or rewrite `wallet_transactions`, `wallets`, `admin_treasury_entries`, generic treasury functions, or any finance rows. Keep the Sham Cash deposit and wallet-advance treasury triggers intact. Preserve any historical treasury rows if later found; this audit observed zero BARO allocation references.

### Loyalty / coupons

- `loyalty_transactions.manual_order_id` is nullable; current non-null count is 0; FK points to `leo_manual_orders`.
- `baro_award_manual_order_loyalty_points()` is a BARO-only trigger function on `leo_manual_orders`.
- `baran_award_order_loyalty_points()` is the separate automatic-order loyalty function and must remain.
- `baro_release_coupon_on_failed_baro_order()`, `baro_coupon_completion_margin_guard()`, and `get_my_baro_coupon_quote()` are BARO-only.
- `loyalty_coupons`, `customer_loyalty`, `loyalty_transactions`, automatic-order loyalty, coupon redemption, points, and existing balances are shared live systems.

Proposed: remove BARO-only triggers/functions and the FK from `loyalty_transactions.manual_order_id`. Prefer leaving the nullable legacy column and its existing rows untouched in this first retirement, unless a separate verified code/schema review proves column removal is both necessary and safe. Never delete or recalculate loyalty transactions, points, coupons, or balances as part of BARO retirement.

### Shared health monitor

`private.run_baran_service_health_monitor()` contains a BARO-specific query joining `leo_manual_orders` to `baro_manual_suppliers`. It is called by the shared `private.run_baran_monitor_all()` flow.

Proposed: remove only that BARO-specific monitoring block and its output fields, preserving the function, all automatic supplier/order monitoring, alert persistence, notifications, and the shared monitor schedule. Do not drop or replace the shared monitor with a BARO-only implementation.

## 3. Application and Edge Function references

### Customer assistant

`supabase/functions/baran-assistant/index.ts` currently:
- reads `leo_manual_orders` and `leo_manual_products` in the customer context query;
- merges manual orders into the recent-order list;
- adds `manual_products` to assistant context;
- uses the manual catalog for Free Fire price answers.

The retirement patch must remove those manual reads/branches and use the active automatic `public.products` catalog for Free Fire and other product answers. Keep profile, wallet, automatic orders, deposits, support ticket creation, and all unrelated assistant behavior unchanged. Add regression tests for Free Fire lookup through automatic products and for no dependency on either BARO table.

### BARO-only Edge Functions

The live Supabase project currently reports these functions ACTIVE:

- `baran-baro-manual` (verify_jwt=false)
- `baro-ai` (verify_jwt=true)
- `baro-ai-admin` (verify_jwt=true)

They are BARO-specific and must be retired only after the customer/admin UI and all callers are removed. A staged release is required: remove callers and UI first; deploy and verify the frontend; then retire these Edge Functions; only then apply the DB migration that removes their dependencies. Do not disable or alter any other Edge Function.

### Admin UI

The BARO UI is admin-deferred, not in the visitor's eager storefront path:
- `baran-admin-module-loader.js` maps `baro`, `baro-orders`, and `baro-finance` to `baro.js` and `baro-management.js`.
- `index.html` retains hidden BARO/manual admin sections and the BARO panel entry.
- BARO UI assets: `baro.js`, `baro-management.js`.

Remove BARO admin panel routes, hidden manual sections, deferred module mappings, and assets as one consistent frontend change. Preserve all non-BARO admin modules, the storefront, customer center, support center, finance center, and HomsCard workspace.

### BARO AI functions

`baro-ai` and `baro-ai-admin` read BARO catalog/orders/settings and are BARO-only. Remove their client invocations and UI before retiring their deployed functions. Do not touch the main `baran-assistant`, `baran-admin-assistant`, or any unrelated assistant.

## 4. Database functions / triggers classified

BARO-only functions identified in the live catalog include:
- `baro_manual_create_backup_snapshot()`
- BARO customer-order RPC variants (`baro_manual_create_customer_order*`)
- BARO order admin update RPCs
- BARO product/settings/staff/supplier/finance RPCs
- `baro_manual_capture_price_history()`
- `baro_manual_capture_payment_fx()`
- `baro_manual_post_finance_and_notify()`
- `baro_manual_wallet_settlement_guard()`
- `baro_manual_wallet_settle_after_status()`
- `baro_award_manual_order_loyalty_points()`
- `baro_release_coupon_on_failed_baro_order()`
- `baro_coupon_completion_margin_guard()`
- `get_my_baro_coupon_quote()`
- `baran_allocate_baro_wallet_charge_to_treasury()`

Remove only after callers, triggers, and object dependencies have been verified in the final migration test.

Shared functions that must remain:
- `private.run_baran_service_health_monitor()` (remove only BARO branch)
- `private.run_baran_monitor_all()`
- `public.baran_award_order_loyalty_points()`
- `public.redeem_loyalty_coupon()`
- `public.get_my_loyalty_reward_config()`
- `public.baran_post_verified_customer_deposit_to_treasury()`
- `public.baran_post_wallet_advance_settlement_to_treasury()`
- `public.baran_record_wallet_order_payment()`
- `public.link_wallet_transaction_to_deposit_request()`
- `public.block_banned_customer_writes()` (shared trigger function)

## 5. Safe release order

1. **Frontend and callers:** remove BARO UI/assets and BARO client calls; remove BARO data reads from `baran-assistant`; update tests. No DB migration in this stage.
2. **Deploy and smoke-test:** verify the storefront, automatic product catalog, Free Fire/PUBG checkout entry, customer assistant, admin login, finance center, support, and HomsCard workspace. Do not place real purchases or modify balances.
3. **Edge Functions:** retire only `baran-baro-manual`, `baro-ai`, and `baro-ai-admin` after confirming no callers remain.
4. **Forward-only DB migration:** unschedule the BARO backup cron; remove BARO-only triggers/functions/FKs/tables; remove internal Lio row/settings; preserve the 19 snapshots as read-only archive; strip only the BARO branch from the shared service health monitor.
5. **Post-migration read-only verification:** confirm zero BARO runtime tables/functions/jobs except the intentionally retained archive, no BARO references in app code, and unchanged HomsCard/automatic order/treasury/loyalty/deposit paths.

## 6. Required regression gates

- No references from active frontend or Edge Functions to `leo_manual_*`, `baro_manual_*`, or the three BARO-only Edge Function names, except archive/audit docs and explicit retirement tests.
- `baran-assistant` answers Free Fire prices from the active automatic catalog and continues to read automatic orders, wallets, deposits, and support tickets.
- Shared health monitor still checks automatic supplier/order health and writes normal monitor runs/alerts.
- Generic treasury triggers for deposits, wallet order payments, and wallet advances remain unchanged.
- Automatic loyalty earning and generic coupon redemption remain unchanged.
- HomsCard supplier config, catalog sync, balance poll, reconcile, connector, order gateway, purchase controls, and all current product/shipping paths remain unchanged.
- No changes to prices, FX, customer/admin balances, orders, deposits, or financial ledger rows.
- Static tests, SQL migration tests in a disposable database, full repository tests, and existing mobile smoke tests pass.

## 7. Explicit non-actions in this audit

- No production DDL/DML or cron changes.
- No migration applied, replayed, or repaired.
- No Edge Function deployed or deleted.
- No Cloudflare deployment.
- No product, order, wallet, deposit, loyalty, or finance data changed.
- No external Lio account/provider contacted.
- No HomsCard API call or purchase test.

**Current conclusion:** the BARO retirement scope is technically bounded. The most important shared dependencies have been identified. Proceed with code-first retirement and a reviewable forward migration; do not combine this with unrelated financial, supplier, or loyalty refactors.


## 8. Code-first retirement progress — 2026-12-20

Completed on `baro-retirement-audit-plan` (review-only; not deployed):

- Removed the BARO customer manual-games entry and customer order/checkout/assistant section from `index.html`.
- Removed BARO catalog, BARO manual orders, and BARO finance cards and admin panels.
- Removed BARO-only wording from the general finance summary and made the loyalty eligibility label generic.
- Removed the BARO section allowlist/label/loader branch from `showSection()`.
- Removed the three BARO deferred module mappings from `baran-admin-module-loader.js`.
- Removed the BARO panel handlers from `baran-admin-lazy-tools.js`.
- Removed customer and admin notification deep-links for `leo_manual_order` from `community.js`; generic customer order, wallet, and support routing remains.
- Added `tests/baro-retirement-ui.test.mjs` to guard the removed routes and preserve automatic storefront, HomsCard, and general finance entry points.
- Updated legacy BARO tests so they no longer require retired UI navigation.

The legacy source files `baro.js` and `baro-management.js` remain in the repository temporarily as dormant code; the active admin module loader no longer references them. They are not loaded through the customer or admin UI. Deletion is deferred until the remaining legacy test and Edge Function retirement dependencies are reconciled, avoiding a premature break in the staged release.

**Verification performed:** branch-level source checks confirm the customer/admin BARO panels, route handlers, lazy module mappings, and notification deep-links are absent; automatic PUBG/Free Fire storefront sections, HomsCard admin module, and general finance panel remain present. No new GitHub Actions run was available for the latest branch commits at the time of this update; the new tests are committed but must still pass CI before any deployment.

**Still not performed:** no merge, Cloudflare deployment, Supabase production DDL/DML, cron change, Edge Function deletion, wallet/order/finance change, or HomsCard operation.


- Updated the BARAN CLUB admin copy to state accurately that coupon issuance remains available, but coupon application has no supported purchase path after BARO retirement. Existing points and coupon records remain untouched; no automatic-checkout discount was enabled.
- Updated the isolated admin panel registry and browser inspection to use the current registered panel list (21 panels after retiring the three BARO panels), rather than a hard-coded count of 24.
