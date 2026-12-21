# HomsCard checkout lock-order proposal

**Status:** proposal only; not a production migration.  
**Created:** 2026-12-20  
**Target PR:** #775 draft branch `baran-club-visual-prototype`

## Problem observed in production definitions

The live six-argument and seven-argument `baran_create_homscard_selected_order` overloads acquire the product row and preferred supplier mapping before taking `private.baran_supplier_api_configs` `FOR UPDATE`.

The live `baran_admin_set_freefire_launch(boolean,uuid,text)` takes the supplier config `FOR UPDATE`, updates the seven managed products, then locks purchase-control rows in this order: store, supplier, game, product.

The live `sync_homscard_product_usd_price()` AFTER trigger runs on supplier mapping updates and updates the linked product. Therefore a safe checkout order must also avoid taking the product before the supplier mapping.

## Candidate global order

1. HomsCard supplier API config — `FOR UPDATE`.
2. Preferred HomsCard supplier mapping — `FOR SHARE`.
3. Product row — `FOR SHARE`.
4. Relevant purchase-control rows — `FOR SHARE`, ordered explicitly: store, supplier, game, product.

This gives the checkout the same supplier-config-first boundary as Free Fire launch/stop, while matching the mapping-before-product order used by the live cost-sync trigger. The purchase-control locks are acquired after the product, matching the launch RPC's product-before-controls order. The existing `baran_homscard_selected_purchase_allows` remains the authoritative three-scope boolean gate; no policy scope is silently changed.

The candidate preserves both existing checkout signatures:
- six-argument legacy/cache-cost overload;
- seven-argument live-verified-cost overload.

It retains the existing idempotency check before new-order locks, cost verification, Player ID/audit checks, FX and price floor, wallet/order writes, supplier preparation call, and return shape. It does not modify supplier preparation functions or the Free Fire launch/stop RPC. `CREATE OR REPLACE` preserves existing ACLs on already-existing functions; the disposable test fixture verifies function creation/compilation.

## Isolated test plan

The PostgreSQL workflow first runs the current captured-production deadlock reproduction unchanged. It then applies the candidate SQL **only to the disposable PostgreSQL service database**, and runs:

- candidate checkout against the exact captured Free Fire stop RPC: both transactions must complete, the checkout order must exist, all seven managed products must be inactive, all eight managed controls must be disabled, and no deadlock may occur;
- candidate checkout against the cost-sync trigger in mapping-first and product-first schedules: both transactions must complete, the committed new mapping cost must be observed by checkout, the upward-only sale-price floor must remain intact, and no deadlock may occur.

The workflow also runs the existing full PostgreSQL integration, unit, release safety, mobile browser smoke, admin prototype, master engineering, live-cost, and CodeQL gates.

## Non-goals and release boundary

- No changes to production, no `db push`, no migration repair, no deploy, no order, wallet, supplier, or price writes.
- No changes to Free Fire/PUBG purchase semantics, pricing policy, supplier calls, or coupon/CLUB behavior.
- Do not move this proposal into `supabase/migrations/` until all isolated tests and complete regression/mobile gates pass and the exact migration is reviewed separately.
- A successful disposable test is evidence for the proposal only; it is not authorization to apply it to production.
