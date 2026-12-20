# BARAN CLUB Legacy Loyalty Retirement Decision

**Decision recorded from owner direction:** the old lifetime-points loyalty program is not wanted as the future program. BARAN CLUB is intended to replace it, not run as a parallel permanent loyalty program.
**Scope of this commit:** architecture and migration planning only. No production changes.

## Direction

- BARAN CLUB is the sole target loyalty program.
- The legacy lifetime-points tier/multiplier program is to be retired as part of a separately reviewed cutover.
- Do not maintain two competing customer loyalty programs after cutover.
- Do not reuse legacy lifetime points as the new 365-day realized-profit metric. They are different units and cannot be converted into eligible profit.
- Do not carry legacy multipliers, lifetime thresholds, or the old points-to-coupon conversion into BARAN CLUB unless explicitly re-approved.
- Keep ordinary store promotion coupons separate from BARAN CLUB rewards; their existence does not make them legacy loyalty points.

## Production read-only baseline

At the latest read-only inspection:
- `customer_loyalty`: 7 account rows.
- Sum of `points_balance`: 0.
- Sum of `lifetime_earned`: 0.
- `loyalty_transactions`: 0 rows.
- Existing legacy tiers are lifetime-point thresholds (Bronze 0, Silver 1,000, Gold 5,000, Platinum 15,000).
- No BARAN CLUB tables exist in production `public` or `private`.

This aggregate check found no current legacy points balance to migrate. It does not establish that ordinary store promotion coupons are absent or unused; those are a separate coupon system and must not be deleted as part of loyalty retirement.

## Retirement and replacement sequence

1. **Freeze the legacy loyalty feature at the application-design boundary.** New customer-facing work must target BARAN CLUB only. Do not remove production trigger/function/table objects yet.
2. **Finish BARAN CLUB policy gates.** Confirm the rolling 365-day realized-profit tiers/rates, all automatic-store product eligibility, BARO manual exclusion, loss treatment, refund correction, points expiry, tier grace/downgrade, and redemption conversion/limits.
3. **Establish authoritative event provenance.** Build the new profit ledger from completed order + verified fulfillment + saved sale/cost/FX evidence. Never infer historical supplier costs from current catalog data.
4. **Build the new isolated production-shaped schema and RPCs.** Keep earn/reversal/recovery-due/redemption server-side, append-only, idempotent, atomic, and protected by RLS/grants.
5. **Validate the new program in disposable PostgreSQL and staging.** Prove all automatic product categories and suppliers are included, BARO manual is excluded, and the old trigger cannot award legacy points during the cutover.
6. **Prepare a cutover migration plan.** In one reviewed release, disable the legacy award trigger/function path, activate BARAN CLUB earning, switch customer/admin UI and notifications, and verify exactly one active award path. Avoid a window with both systems awarding.
7. **Retain legacy schema/history initially as read-only audit evidence.** Do not drop legacy tables/functions immediately. A later cleanup requires separate backup/retention review and explicit approval.
8. **Activate scheduled rolling tier snapshot refresh only after BARAN CLUB schema and RPCs are deployed and verified.** Proposed 02:15 UTC remains a draft; no cron is active.
9. **Release only after explicit owner approval.** This note does not authorize production DDL/DML, disabling triggers, deploying functions, scheduling jobs, merging PR #775, or publishing the prototype.

## Safety boundary

- No production objects have been disabled, deleted, or altered.
- No production data was modified.
- Existing store promotion coupons are outside this retirement scope.
- Current checkout, wallet, supplier, pricing, and order fulfillment paths remain untouched.
- PR #775 remains Draft and unmerged.
