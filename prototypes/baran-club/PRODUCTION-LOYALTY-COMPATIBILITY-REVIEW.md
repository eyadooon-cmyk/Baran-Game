# Production Loyalty Compatibility Review

**Status:** read-only production inspection; no production writes, migrations, cron changes, or customer-facing behavior changes.
**Scope:** compare the isolated BARAN CLUB rolling-tier / recovery-due prototype with the current BARAN GAME production database.

## Executive finding

The current production loyalty system is a different program and is not compatible with directly applying the isolated BARAN CLUB daily tier snapshot refresh draft.

Do not deploy `002_tier_snapshot_refresh_draft.sql` or schedule its cron example against production. The prototype assumes BARAN CLUB account, profit-event, policy-version, and tier-snapshot structures that do not exist in production.

## Read-only production evidence

Inspected Supabase project `yabpmdzsiuyxxkcqakfs` using read-only catalog queries and table metadata.

### Existing production model

Production currently has these loyalty tables:

- `public.customer_loyalty`: `user_id`, `points_balance`, `lifetime_earned`, `updated_at`.
- `public.loyalty_transactions`: positive `points` entries with transaction types `earn`, `redeem`, and `adjust`; references existing orders/manual orders.
- `public.loyalty_tiers`: thresholds named `min_lifetime_points`, with active Bronze/Silver/Gold/Platinum tiers.

The inspected production tier thresholds are based on lifetime points:
- Bronze: 0
- Silver: 1,000
- Gold: 5,000
- Platinum: 15,000

No matching `baran_club` tables were found in `public` or `private`.

### Existing production reward behavior

The production trigger function `public.baran_award_order_loyalty_points()`:

- awards on the order transition to `completed`;
- restricts eligibility to product categories `game`, `ai`, `vpn`, and `app`;
- requires a completed supplier fulfillment with verified supplier cost and currency/exchange-rate evidence;
- calculates positive realized profit from order sale USD less supplier cost USD;
- uses the existing lifetime-points multiplier ladder (1.0x / 1.25x / 1.5x / 2.0x);
- caps points using the existing sale/profit formula;
- inserts an idempotent earn transaction keyed by order before increasing the customer's points balance and lifetime earned.

The current customer reward configuration function exposes the existing 1,000-points-to-$1 coupon model and the old multipliers. The existing coupon redemption function deducts 1,000 points and issues a $1 coupon.

### Current data footprint (counts only)

At inspection time:
- 7 customer loyalty account rows
- 0 loyalty transaction rows
- 0 earn transaction rows
- 0 redeem transaction rows

These are aggregate counts only; no customer-identifying records were retrieved for this review.

## Why the prototype daily refresh cannot be deployed as-is

The isolated prototype expects:
- BARAN CLUB account rows with rolling 365-day realized-profit snapshots;
- signed, authoritative realized-profit events;
- a versioned tier policy and tier codes/rates;
- a persisted refresh cursor/state table;
- separate points recovery-due events and redemption guards.

Production instead has lifetime-points balances and tiers. It has no production BARAN CLUB tables, no authoritative rolling-profit event ledger for this model, and no recovery-due ledger. Running the prototype refresh against production would therefore either fail due to missing objects or, if adapted carelessly, risk mixing incompatible loyalty rules.

The current production award trigger also has category restrictions that do not represent the proposed BARAN CLUB rule of including all automated-store products while excluding BARO manual orders. This policy difference must be resolved explicitly before any production transition.

## Required safe path before production implementation

1. **Keep the current production loyalty program unchanged.** No DDL, DML, cron, grants, RPC changes, coupon changes, or checkout changes as part of this review.
2. **Approve the product policy separately.** Confirm the new tiers, rolling 365-day profit basis, eligible product scope, reward rate, loss treatment, refund correction, expiry/grace rules, and how existing lifetime points/coupons are treated.
3. **Design a migration boundary.** Decide whether BARAN CLUB replaces the legacy loyalty program, runs alongside it temporarily, or is introduced through a controlled cutover. Do not silently reinterpret `lifetime_earned` or existing coupon balances.
4. **Build a production-shaped schema only after the boundary is approved.** Derive tables, indexes, RLS, grants, and SECURITY DEFINER boundaries from the real production schema and authorization model; do not copy the prototype draft verbatim.
5. **Prove historical profit provenance.** Define the authoritative source for realized sale, supplier cost, currency conversion, completed fulfillment, and later corrections. Do not backfill from approximate or current catalog costs.
6. **Keep refund correction and recovery-due logic separate from legacy coupon redemption.** The new redemption guard must not accidentally block purchases, wallet operations, or existing coupon settlement.
7. **Test against a disposable clone/fixture database.** Include backfill reconciliation, concurrent awards, rolling expiry, recovery due, partial refunds, idempotency, RLS/grants, and rollback. Then perform a separate reviewed production migration plan.
8. **Only after explicit approval** prepare production migration and scheduler activation. The proposed 02:15 UTC schedule remains a draft and is not active.

## Release boundary

This review is documentation only. The isolated BARAN CLUB prototype and its CI contract tests remain separate from production. PR #775 remains Draft and must not be merged or deployed as a production loyalty release without explicit approval.


## 2026-12-24 recheck — legacy redemption privilege mismatch

A fresh read-only production catalog inspection found that `public.redeem_loyalty_coupon()` currently has ACL `{postgres=X/postgres,authenticated=X/postgres}`; `has_function_privilege('authenticated', ... , 'EXECUTE')` returns true. Its deployed body still deducts 1,000 legacy points and creates a $1.00 coupon. The migration history shows the pause migration `20261121153953` was followed by `20261121193000_barangame_loyalty_rewards_v2`, whose final ACL statements explicitly grant EXECUTE on the legacy redemption function to `authenticated`. This later grant overrides the earlier pause.

Current production counts at this recheck: 11 `customer_loyalty` rows, aggregate points balance 0, aggregate lifetime earned 0, 0 `loyalty_transactions` rows, and 0 `loyalty_coupons` rows. The legacy automatic-order award trigger remains disabled (`tgenabled='D'`).

This is a real cutover blocker. Do not rely on the older pause migration as proof that redemption is disabled. A reviewed cutover migration must explicitly revoke EXECUTE from PUBLIC, anon, and authenticated (and verify effective privileges after all migrations); the production function must not be changed during this prototype-only work. The CLUB prototype remains isolated and no production privileges or data were modified by this inspection.
