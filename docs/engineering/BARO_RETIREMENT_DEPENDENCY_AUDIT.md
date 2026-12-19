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

**Status on this branch: completed.**

`supabase/functions/baran-assistant/index.ts` no longer reads `leo_manual_orders` or `leo_manual_products`, merges manual orders, or adds `manual_products` to its context. Free Fire price answers now use the active automatic `public.products` catalog. Profile, wallet, automatic orders, deposits, and support ticket behavior remain in the assistant.

Regression coverage is in `tests/baran-assistant-no-baro.test.mjs`, including automatic-catalog Free Fire lookup and preservation of the customer wallet/deposit/order/support paths.

### BARO-only Edge Functions

The live Supabase project currently reports these BARO-only functions ACTIVE:

- `baran-baro-manual` — deployed version 25, `verify_jwt=false`.
- `baro-ai` — deployed version 16, `verify_jwt=true`.
- `baro-ai-admin` — deployed version 9, `verify_jwt=true`.

The following shared Edge Functions are also ACTIVE in production and their deployed versions still read BARO manual tables. Their updated source on this branch removes those reads, but it has not been deployed:

| Shared function | Live version | Current deployed source reads BARO? | Branch source reads BARO? |
|---|---:|---|---|
| `baran-assistant` | 37 | Yes | No |
| `baran-admin-assistant` | 49 | Yes | No |
| `baran-admin-offline` | 24 | Yes | No |
| `baran-finance-report` | 2 | Yes | No |

These four shared functions must be redeployed from the reviewed branch and smoke-tested before any migration drops the BARO tables. Keep their generic automatic-order, finance, support, deposit, wallet, and monitoring behavior; do not delete these shared functions.

A read-only line-level comparison of each deployed bundle with its branch source was completed. The differences in all four files are confined to BARO manual reads, joins, combined-order counts, and BARO-only financial summaries/assistant context. The branch retains the generic automatic-order, fulfillment, official finance RPC/ledger, support, deposit, wallet, loyalty, and monitoring paths described by the regression tests. This is a source review only; it does not prove runtime deployment or replace the required smoke tests.

The public `baran-baro-manual` endpoint still accepts unauthenticated catalog GET requests. Its live manual-products table currently has zero rows and the settings row is disabled, but the endpoint remains deployed and must be retired before dropping the tables it queries. This is a pending exposure, not a reason to perform an unreviewed production change.

A read-only source parity comparison was also performed between the deployed Edge Function bundles and the tracked branch files:
- `baran-baro-manual` v25: exact match with tracked `index.ts`.
- `baro-ai-admin` v9: exact match with tracked `index.ts`.
- `baro-ai` v16: differs only by a TypeScript type annotation on `productNumbers` (`string[]` in Git, inferred type in the deployed bundle); after normalizing that annotation, the source text matches exactly. No behavioral difference was found in that comparison.


They are BARO-specific and must be retired only after the customer/admin UI and all callers are removed. A staged release is required: remove callers and UI first; deploy and verify the frontend; then retire these Edge Functions; only then apply the DB migration that removes their dependencies. Do not disable or alter any other Edge Function.

### Admin UI

**Status on this branch: active UI routes removed; legacy source retained temporarily.**

- `index.html` no longer contains BARO customer/manual or admin panel sections and cards.
- `baran-admin-module-loader.js` and `baran-admin-lazy-tools.js` no longer expose BARO routes or lazy modules.
- `community.js` no longer routes legacy BARO notifications to a removed panel.
- `supabase/functions/baran-admin-offline/index.ts` no longer reads manual BARO orders or BARO finance entries; its generic automatic-order and admin-finance reporting remains.
- Dormant `baro.js` and `baro-management.js` source files remain in the repository temporarily because legacy regression tests still inspect their historical safety behavior. They are no longer loaded by the application; keep them until the Edge Function/source retirement stage is ready.
- Removed the obsolete BARO catalog, manual checkout, and BARO AI CSS from `index.html` and the shared assistant stylesheet. Shared BARAN assistant styles remain.

The new UI regression test checks the removed routes, the absence of BARO-only CSS, and the absence of BARO Edge Function/table references in active storefront/admin/customer-assistant entry points.

### BARO AI functions

`baro-ai` and `baro-ai-admin` read BARO catalog/orders/settings and are BARO-only. Current production inventory still reports `baran-baro-manual`, `baro-ai`, and `baro-ai-admin` as ACTIVE. The audited active frontend entry points no longer call these functions; the old calls survive only in dormant legacy source files retained for rollback and historical tests. Retire the deployed functions only after the frontend smoke-test stage and a separate explicit deployment approval. Preserve the general behavior of `baran-assistant` and `baran-admin-assistant`; remove only their BARO-specific data reads. These are shared active functions, not functions to delete.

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

1. **Completed in PR #795 — frontend route/caller removal:** remove BARO customer/admin UI routes and notification links, remove BARO data reads from `baran-assistant`, remove obsolete BARO CSS, and add guards. The dormant historical source files remain unreferenced and retained temporarily.
2. **Pending — deploy and smoke-test:** deploy the reviewed BARO-free source for the four shared functions (`baran-assistant`, `baran-admin-assistant`, `baran-admin-offline`, `baran-finance-report`), then verify storefront, automatic catalog, Free Fire/PUBG checkout entry, customer/admin assistants, finance center, support, and HomsCard workspace. No real purchases or balance changes.
3. **Pending — Edge Functions:** retire only `baran-baro-manual`, `baro-ai`, and `baro-ai-admin` after confirming no active callers and after separate deployment approval.
4. **Pending — forward-only DB migration:** unschedule BARO backup cron; remove BARO-only triggers/functions/FKs/tables; remove internal Lio row/settings; preserve 19 snapshots as read-only archive; strip only the BARO branch from the shared health monitor.
5. **Pending — read-only verification:** confirm no BARO runtime tables/functions/jobs except the intentionally retained archive, no BARO references in active app code, and unchanged HomsCard/automatic order/treasury/loyalty/deposit paths.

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
- No production Cloudflare deployment was initiated; the PR may still receive an automatic Pages preview build.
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

**Still not performed:** no merge or production Cloudflare deployment, Supabase production DDL/DML, cron change, Edge Function deletion, wallet/order/finance change, or HomsCard operation.


- Updated the BARAN CLUB admin copy to state accurately that coupon issuance remains available, but coupon application has no supported purchase path after BARO retirement. Existing points and coupon records remain untouched; no automatic-checkout discount was enabled.
- Updated the isolated admin panel registry and browser inspection to use the current registered panel list (21 panels after retiring the three BARO panels), rather than a hard-coded count of 24.

- Fixed one pre-existing malformed empty `prefers-reduced-motion` CSS rule in `baran-ai-assistants-readable.css`; shared BARAN assistant styling was preserved. The next CSS audit must confirm zero parse errors.


## 7. Exact forward-migration dependency plan — read-only catalog refresh

The following object names were checked directly against the live PostgreSQL catalogs on 2026-12-20. This section is a migration design checklist only; it is not executable SQL and no production DDL has been run.

### 7.1 Cron

- Active job: `baro-manual-daily-backup`, job id `3`, schedule `30 2 * * *`.
- Its command calls `public.baro_manual_create_backup_snapshot()`.
- Planned action: unschedule by the stable job name with `cron.unschedule('baro-manual-daily-backup')`.
- Keep the `pg_cron` extension and every unrelated scheduled job. The unschedule operation removes the job row; historical run records remain in `cron.job_run_details`. See the [Supabase Cron guide](https://supabase.com/docs/guides/cron/quickstart).

### 7.2 BARO-only triggers

Remove only these triggers after the dependent Edge Function callers have been retired:

| Table | Trigger |
|---|---|
| `wallet_transactions` | `baran_treasury_allocate_baro_wallet_charge` |
| `leo_manual_orders` | `baro_coupon_completion_margin_guard` |
| `leo_manual_orders` | `baro_manual_award_loyalty_points` |
| `leo_manual_orders` | `baro_manual_capture_payment_fx_trigger` |
| `leo_manual_orders` | `baro_manual_order_finance_notification_trigger` |
| `leo_manual_orders` | `baro_manual_wallet_settlement_after_status` |
| `leo_manual_orders` | `baro_manual_wallet_settlement_guard` |
| `leo_manual_orders` | `baro_release_coupon_on_failed_order` |
| `leo_manual_orders` | `block_banned_customer_baro_orders` |
| `leo_manual_products` | `baro_manual_product_price_history_trigger` |

The `block_banned_customer_baro_orders` trigger uses the shared `public.block_banned_customer_writes()` function. Drop the BARO trigger only; keep the shared function. On `wallet_transactions`, preserve `baran_wallet_order_payment_record` and `wallet_transactions_link_deposit_request` unchanged.

### 7.3 Shared-table foreign keys — detach only BARO references

The live catalog confirmed two BARO foreign keys on shared tables:

- `wallet_transactions_baro_manual_order_id_fkey` → `leo_manual_orders`.
- `loyalty_transactions_manual_order_id_fkey` → `leo_manual_orders`.

The first retirement migration should drop those two foreign keys but leave the nullable `wallet_transactions.baro_manual_order_id` and `loyalty_transactions.manual_order_id` columns in place. Both currently have zero non-null references. Keeping the columns avoids unnecessary changes to shared financial/loyalty table shape. Preserve all wallet transactions, loyalty transactions, balances, coupons, deposits, orders, and treasury rows.

Other BARO-internal foreign keys were catalogued across the BARO tables. Drop child BARO tables before their referenced BARO parent tables; do not use broad `CASCADE` against shared tables.

### 7.4 BARO-only database functions

The live catalog lists these BARO-only functions for removal after their triggers and callers are gone:

- `public.baran_allocate_baro_wallet_charge_to_treasury()`
- `public.baro_award_manual_order_loyalty_points()`
- `public.baro_coupon_completion_margin_guard()`
- `public.baro_manual_add_supplier_event_atomic(...)`
- `public.baro_manual_capture_payment_fx()`
- `public.baro_manual_capture_price_history()`
- `public.baro_manual_create_backup_snapshot()`
- `public.baro_manual_create_customer_order(...)`
- `public.baro_manual_create_customer_order_intake(...)`
- `public.baro_manual_create_customer_order_on_completion(...)`
- `public.baro_manual_create_customer_order_with_coupon(...)`
- `public.baro_manual_create_customer_order_without_global_gate(...)`
- `public.baro_manual_external_sale_create_atomic(...)`
- `public.baro_manual_finance_entry_atomic(...)`
- `public.baro_manual_has_permission(...)`
- `public.baro_manual_order_admin_update_atomic(...)`
- `public.baro_manual_order_admin_update_wallet_aware(...)`
- `public.baro_manual_post_finance_and_notify()`
- `public.baro_manual_product_configure_atomic(...)`
- `public.baro_manual_product_save_atomic(...)`
- `public.baro_manual_product_save_complete_atomic(...)`
- `public.baro_manual_product_update_atomic(...)`
- `public.baro_manual_set_enabled_atomic(...)`
- `public.baro_manual_settings_save_atomic(...)`
- `public.baro_manual_staff_permission_save_atomic(...)`
- `public.baro_manual_supplier_product_save_atomic(...)`
- `public.baro_manual_wallet_settle_after_status()`
- `public.baro_manual_wallet_settlement_guard()`
- `public.baro_release_coupon_on_failed_baro_order()`
- `public.get_my_baro_coupon_quote(...)`

Use the exact identity argument signatures from the production catalog when preparing individual `DROP FUNCTION` statements. Do not use `CASCADE` as a substitute for dependency review.

### 7.4a BARO table drop order

After the shared foreign keys are detached, BARO triggers are removed, the shared health-monitor function is replaced, and BARO-only RPCs are dropped, remove the BARO child tables before their parents. The verified internal FK graph supports this order:

1. `baro_manual_finance_entries` (self-reference plus references to external sales and manual orders).
2. `baro_manual_supplier_events`, `baro_manual_supplier_products`, `baro_manual_product_price_history`, and `baro_manual_wallet_holds` (references to manual orders/products/suppliers and shared wallet transactions).
3. `leo_manual_order_events` and `baro_manual_external_sales`.
4. `leo_manual_orders` (references manual products and shared loyalty coupons).
5. `leo_manual_products`.
6. `baro_staff_permissions` and `baro_manual_settings`.
7. `baro_manual_suppliers` last, after all BARO child references are gone.

Use explicit `DROP TABLE IF EXISTS ... RESTRICT` statements in the reviewed migration rather than `CASCADE`. Keep `baro_manual_backup_snapshots` outside this drop list. This order intentionally does not delete or alter any shared parent table.

### 7.5 Shared objects and historical evidence to preserve

- Preserve `private.run_baran_service_health_monitor()` and `private.run_baran_monitor_all()`. Replace only the BARO-specific `UNION ALL` branch in the service-health monitor (the `leo_manual_orders` / `baro_manual_suppliers` query); keep automatic supplier attempts, automatic order failures, supplier events, alert upserts, notifications, and run persistence.
- Preserve `public.baran_award_order_loyalty_points()`, generic coupon redemption, all customer loyalty tables/balances, all generic wallet/treasury/deposit functions, and `public.block_banned_customer_writes()`.
- Drop BARO runtime tables only after all BARO-only triggers/functions and internal foreign keys are handled. Remove the internal Lio row/settings by retiring their BARO-only tables; do not contact or modify the external Lio provider.
- Preserve `baro_manual_backup_snapshots` and all 19 historical rows as a read-only archive. Stop future snapshots by unscheduling the cron; do not drop the archive table.

### 7.6 Migration gate and accepted baseline

The operator has accepted the evidence-based current-schema baseline documented in PR #794, including `PRE_LEDGER_BASELINE_ACCEPTED_DECISION.md`. The historical search for a verbatim pre-ledger SQL dump is closed; it is not a blocker and must not be reopened. The accepted forward path is to engineer against the verified current production schema plus the 282-entry applied migration ledger, without guessing or replaying the pre-ledger bootstrap.

The repository's `scripts/check-migration-freeze.mjs` still blocks every PR that changes `supabase/migrations/`. That technical guard has not yet been revised. This BARO retirement PR remains source/tests/docs only and does not bypass or weaken the guard. Before a BARO database migration is proposed, a separate reviewed engineering change must update the guard to permit only a new forward-only migration based on the accepted current schema, while continuing to block historical migration rewrites, replay, `db push`, and ledger repair. The 282-row evidence archive in PR #793 remains useful provenance, but merging it is not a prerequisite for the source-only review or shared-function release stages.

No production DDL/DML, cron change, Edge Function deployment/deletion, or data mutation has been performed.

## Follow-up audit — shared offline admin report

A deeper full-repository caller scan found an additional dependency that was not in the initial storefront/UI list:

- The shared `baran-admin-offline` Edge Function still queried `leo_manual_orders` and `baro_manual_finance_entries`, merged manual orders into the admin report, and emitted BARO-specific finance/order summaries.
- This function is **not BARO-only**. It also serves general admin reporting for automatic orders, fulfillment, suppliers, support tickets, deposits, wallet transactions, finance, loyalty, security events, push delivery, and admin work-plan data.
- The retirement branch now removes only the two BARO data reads and BARO-only merge/summary fields. Automatic `orders` and `order_fulfillment` reporting remain; support, deposits, wallet, generic finance, loyalty, security, push, and work-plan reads remain intact.
- Added `tests/baran-admin-offline-no-baro.test.mjs` to guard the no-BARO boundary and preserve the shared report's important read-only data sources.
- Updated `tests/communication-center-wiring.test.mjs`: the ban-guard assertion now covers ShamCash and automatic order preflight without requiring the retired BARO function. Separate existing assertions continue to cover the customer assistant, push registration, customer center, and support center.

This is a source-only branch change. The deployed `baran-admin-offline` function has **not** been deployed or changed in production. Its updated source must pass the full Edge Function and release gates before any deployment is considered.

## Follow-up audit — remaining shared admin and finance entry points

A broader repository-wide scan identified two more shared Edge Functions that still referenced BARO manual tables:

- `baran-admin-assistant` contained BARO manual order reads in its operations briefing, order report, store-health report, and main assistant context. The branch now removes those reads and BARO-only sales summaries while preserving the general admin assistant, official finance RPCs, automatic `orders`, supplier fulfillment, support ticket lookup/reply flow, deposits, wallet transaction reads, monitoring, and admin memory.
- `baran-finance-report` read `leo_manual_orders` and `baro_manual_finance_entries` and appended a separate BARO ledger section. The branch now reports only the current automatic `orders`, `order_fulfillment`, and generic `admin_finance_entries` sources. Currency separation, cost completeness warnings, and read-only behavior remain.
- Added `tests/shared-admin-paths-no-baro.test.mjs` to assert that both shared functions no longer depend on BARO manual tables and that the generic finance, order, support, deposit, and wallet paths remain.

These are shared functions, not BARO-only functions. They must be deployed with their updated source before the database retirement migration can drop the referenced BARO tables. No production Edge Function has been deployed or disabled.

## Release-gate follow-up — approved visual retirement evidence

The first release-gate run for this branch passed the complete regression/syntax job and CodeQL, but the mobile smoke job stopped in the visual-baseline comparison because the main baseline still contained three retired admin panel screenshots (`baro.png`, `baro-orders.png`, `baro-finance.png`). The current isolated Chromium report correctly inspected 21/21 panels; it also reported zero horizontal overflow, zero-size controls, small tap targets, broken images, or clipped elements in the inspected sections. The failure was the comparison script treating the three expected removals as unapproved missing screenshots.

Added `tests/e2e/visual-baseline-retirements.json` with the exact three explicitly retired BARO panels and PR #795 as the audit reference, plus `tests/visual-baseline-retirements.test.mjs` to assert that these IDs are absent from the current admin panel registry. `scripts/baran-visual-diff.mjs` now distinguishes these approved retirements from unexpected missing screenshots. Any other missing current screenshot, any new screenshot without a baseline, invalid image, or duplicate allowlist entry still fails the gate. Pixel differences remain review evidence and are not silently waived. Stale allowlist entries after the main baseline is regenerated are reported but do not block unrelated later changes.

This change only corrects release-test accounting for the already-approved removal of BARO panels. It does not alter application behavior, production data, or deployment configuration.

## Live Edge Function inventory — verified 2026-12-20

A fresh Supabase function inventory confirms the following deployed production versions are still active and have not been changed by this PR:

| Function | Live version | JWT requirement | Retirement action |
|---|---:|---|---|
| `baran-baro-manual` | 25 | off | Retire endpoint; it still has a public unauthenticated GET catalog branch. |
| `baro-ai` | 16 | on | Retire dedicated BARO customer assistant; no active storefront script calls it. |
| `baro-ai-admin` | 9 | on | Retire dedicated BARO admin assistant; its old admin asset is no longer loaded by the current module loader. |
| `baran-assistant` | 37 | on | Keep; its branch source no longer queries BARO tables and still supports generic customer support ticket creation. |
| `baran-admin-assistant` | 49 | on | Keep; redeploy the branch source before dropping BARO tables. |
| `baran-admin-offline` | 24 | on | Keep; redeploy the branch source before dropping BARO tables. |
| `baran-finance-report` | 2 | on | Keep; redeploy the branch source before dropping BARO tables. |

Caller scan of the current `index.html` script tags and `baran-admin-module-loader.js` confirms neither `baro.js` nor `baro-management.js` is loaded. Their remaining function strings are confined to those retired, unreferenced assets. The three dedicated BARO Edge Functions remain active in production until a separately approved retirement/deployment step. The four shared functions remain active at the versions listed above; do not delete them.

## Execution sequence after the draft PRs are reviewed

This section is an execution plan only. It authorizes no production action by itself.

### Gate 0 — migration provenance freeze

- Keep PR #793 and PR #794 open/draft until their migration recovery and accepted-baseline work is reviewed and merged under the repository's migration policy.
- Do not add a production migration, replay old migration history, run `db push`, or edit the live schema while that freeze remains active.
- PR #795 is source/tests/docs only and contains no `supabase/migrations/` changes.

### Gate 1 — deploy shared-function source before removing tables

After PR #795 is approved and merged, deploy the exact tested source for `baran-assistant`, `baran-admin-assistant`, `baran-admin-offline`, and `baran-finance-report`. Verify deployed function versions and run read-only smoke tests for customer assistant responses/support ticket creation, admin operational summaries, automatic-order reports, and generic finance reports. Do not execute purchases, wallet changes, supplier dispatches, approvals, or deposits.

### Gate 2 — retire BARO-only endpoints and dead UI assets

After confirming no live caller remains, disable the dedicated production endpoints `baran-baro-manual`, `baro-ai`, and `baro-ai-admin`. `baran-baro-manual` currently has `verify_jwt=false` and a public catalog GET branch, so it must be disabled deliberately rather than left exposed. Verify each endpoint is unavailable/retired and that customer support continues through the generic `baran-assistant` and `baran-support-center` paths. The current HTML/module loader no longer loads `baro.js` or `baro-management.js`; keep their source until the endpoint retirement/deployment procedure is completed, then remove the dead assets and their now-obsolete executable tests in a separate reviewed commit while retaining historical SQL migrations as provenance.

### Gate 3 — one forward-only database retirement migration

Only after Gate 0 is cleared and Gates 1–2 are verified, create a new forward-only migration through the repository's normal migration workflow. Its dependency order must:

1. Unschedule `baro-manual-daily-backup` by its verified job name, stopping new snapshots.
2. Preserve all 19 existing `baro_manual_backup_snapshots` as a read-only audit archive; do not restore the 27 old catalog rows and do not delete the snapshots as part of operational cleanup.
3. Remove BARO-only triggers from shared tables before dropping their BARO-only trigger functions. Preserve unrelated `wallet_transactions` triggers and shared `block_banned_customer_writes()`.
4. Remove only BARO-specific sections from `private.run_baran_service_health_monitor()` while retaining the shared monitor and `private.run_baran_monitor_all()` caller.
5. Drop BARO-only functions after confirming no callers remain, including the treasury allocation trigger function, manual order/finance/supplier RPCs, BARO-only coupon guards/quote functions, and backup writer. Preserve generic order loyalty, generic coupon, wallet, treasury, and finance functions.
6. Drop BARO-only child tables before parents, respecting the audited foreign keys: order events, supplier events/products, product price history, wallet holds, finance entries, external sales, staff permissions, then the manual orders/products/settings and internal supplier record as applicable. Preserve shared `wallets`, `wallet_transactions`, `admin_treasury_entries`, `loyalty_transactions`, `loyalty_coupons`, `customer_loyalty`, generic `orders`, `order_fulfillment`, and the active HomsCard supplier row.
7. Remove the `wallet_transactions.baro_manual_order_id` column/FK only after the deployed source scan proves no caller remains and the production count remains zero. Drop the `loyalty_transactions.manual_order_id` FK only if required to drop `leo_manual_orders`; leave the nullable legacy column and all loyalty rows untouched unless a separate reviewed decision says otherwise.
8. Remove only the BARO-specific internal `Lio Universe Store` row and BARO settings. Do not contact or change the external Lio provider/account.

### Gate 4 — post-migration verification

- Verify the BARO cron is absent, operational BARO tables/functions/triggers are absent, and the 19 snapshot rows remain preserved/read-only.
- Verify generic wallet, finance, loyalty, coupon, support, customer notifications, automatic orders, and HomsCard supplier/catalog/checkout paths remain available.
- Run full regression, Edge Function type-check, CodeQL, mobile browser smoke, Supabase security/performance/health checks, and read-only production queries.
- Any unexpected wallet/loyalty row change, missing snapshot, HomsCard diff, automatic-order diff, or support regression is a stop condition; do not proceed to further cleanup.

No gate in this plan permits financial actions, customer wallet edits, supplier purchases, or changes to HomsCard prices/configuration.
