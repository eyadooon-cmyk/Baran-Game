# Legacy points and loyalty coupons retirement

**Cutover record:** 2026-12-24  
**Scope:** retire the former lifetime-points and loyalty-coupon experience while BARAN CLUB is rebuilt independently.

## Production access changes applied

The following legacy customer RPCs no longer grant execution to `PUBLIC`, `anon`, or `authenticated`:

- `public.redeem_loyalty_coupon()`
- `public.get_my_loyalty_coupons()`
- `public.get_my_loyalty_reward_config()`
- `public.get_my_baro_coupon_quote(text,text,text)`
- `public.admin_adjust_loyalty(uuid,uuid,bigint,text)` (including `service_role`, preventing the retired admin adjustment path)

Direct customer reads were also revoked from `public.customer_loyalty`, `public.loyalty_transactions`, and `public.loyalty_tiers`. Verification confirmed authenticated and anon cannot execute the old RPCs or select these ledgers; `service_role` retains read access for controlled administrative/audit work.

## Historical data retained

No points, coupons, transactions, wallets, orders, or finance rows were deleted or edited. The read-only production check returned 11 legacy membership rows, aggregate points balance 0, 0 loyalty transactions, and 0 loyalty coupons. The separate `store_coupons` promotion system is untouched.

## Application retirement

The customer rewards page, customer drawer/account entry points, old coupon input, legacy customer script loading, old admin loyalty controls are replaced with an inert retirement notice, its hub/shortcut is removed, and the customer-experience shortcut is removed. The notice has no data bindings or mutation controls. Admin overview no longer renders the old loyalty summary.

## Important residual control

The automatic BARAN order-points trigger is already disabled in production. The old BARO manual-order points trigger is still enabled at the database catalog level, but the `leo_manual_orders` table currently has no rows. It was not changed here because the repository's migration-provenance gate currently blocks a safe canonical schema migration. BARO remains retired/hidden; do not create or complete legacy BARO orders. Disable this trigger through a reviewed migration after migration history is reconciled.

The production privilege revokes were applied as a reversible access-control cutover; a canonical migration still needs to be added when migration provenance is cleared so a future rebuild cannot re-grant the old RPCs.

## BARAN CLUB replacement boundary

BARAN CLUB remains a separate Draft prototype. Do not import legacy balances, lifetime points, or coupons. No new points awards, coupon issuance/redemption, checkout integration, cron, RPC deployment, or customer activation is authorized by this retirement change.
