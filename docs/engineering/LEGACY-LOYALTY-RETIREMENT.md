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

## Production trigger cutover — verified 2026-12-24

The production migration ledger records `20261224164352` as `retire_legacy_baro_coupon_triggers_20261224`. The migration SQL explicitly disabled these two triggers:

| Table | Trigger | Change in migration |
| --- | --- | --- |
| `public.leo_manual_orders` | `baro_coupon_completion_margin_guard` | Disabled |
| `public.leo_manual_orders` | `baro_release_coupon_on_failed_order` | Disabled |

A separate post-cutover catalog check confirmed all four legacy award/coupon triggers below are disabled. The other two were already disabled and were verified as such; they are not claimed as changes made by this migration.

| Table | Trigger | Verified state |
| --- | --- | --- |
| `public.leo_manual_orders` | `baro_coupon_completion_margin_guard` | Disabled |
| `public.leo_manual_orders` | `baro_manual_award_loyalty_points` | Disabled |
| `public.leo_manual_orders` | `baro_release_coupon_on_failed_order` | Disabled |
| `public.orders` | `baran_award_order_loyalty_points` | Disabled |

The trigger functions and historical tables were retained; this was a reversible trigger cutover, not a data deletion.

## Migration provenance boundary

The repository's migration freeze remains active because the deployable `supabase/migrations/` history is not yet reconciled with production. The production ledger confirms the applied version above, but this documentation update does not add a runnable migration file, alter the migration guard, or repair/rewrite the ledger. Do not copy recovery-archive SQL into the deployable migration directory or bypass the guard. Preserve the exact applied SQL in the production recovery evidence and complete the repository's approved provenance/reconciliation procedure before any future canonical migration work.

## BARAN CLUB replacement boundary

BARAN CLUB remains a separate Draft prototype. Do not import legacy balances, lifetime points, or coupons. No new points awards, coupon issuance/redemption, checkout integration, cron, RPC deployment, or customer activation is authorized by this retirement change.
