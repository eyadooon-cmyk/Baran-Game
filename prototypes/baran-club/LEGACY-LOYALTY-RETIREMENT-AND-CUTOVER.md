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

At the latest documented read-only recheck on 2026-12-24:
- `customer_loyalty`: 11 account rows.
- Sum of `points_balance`: 0.
- Sum of `lifetime_earned`: 0.
- `loyalty_transactions`: 0 rows.
- `loyalty_coupons`: 0 rows.
- The legacy automatic-order award trigger remains disabled.
- The legacy coupon redemption function `public.redeem_loyalty_coupon()` still has EXECUTE permission for `authenticated`; its body retains the legacy 1,000-points-to-$1 coupon behavior. An earlier pause migration was followed by a later migration that re-granted this permission.
- Existing legacy tiers are lifetime-point thresholds (Bronze 0, Silver 1,000, Gold 5,000, Platinum 15,000).
- No BARAN CLUB tables exist in production `public` or `private`.

The aggregate check found no current legacy points balance or loyalty-coupon rows to migrate at the time of inspection. It does not establish that ordinary store promotion coupons are absent or unused; those are a separate coupon system and must not be deleted as part of loyalty retirement.

**Important:** do not rely on the older pause migration as proof that legacy redemption is disabled. A reviewed cutover migration must explicitly revoke EXECUTE from PUBLIC, anon, and authenticated as appropriate, then verify effective privileges after all migrations. This is a documented blocker only; no production privilege was changed.

## Retirement and replacement sequence

1. **Freeze the legacy loyalty feature at the application-design boundary.** New customer-facing work must target BARAN CLUB only. Do not remove production trigger/function/table objects yet.
2. **Finish BARAN CLUB policy gates.** Confirm the rolling 365-day realized-profit tiers/rates, all automatic-store product eligibility, BARO manual exclusion, loss treatment, refund correction, points expiry, tier grace/downgrade, and redemption conversion/limits.
3. **Establish authoritative event provenance.** Build the new profit ledger from completed order + verified fulfillment + saved sale/cost/FX evidence. Never infer historical supplier costs from current catalog data.
4. **Build the new isolated production-shaped schema and RPCs.** Keep earn/reversal/recovery-due/redemption server-side, append-only, idempotent, atomic, and protected by RLS/grants.
5. **Validate the new program in disposable PostgreSQL and staging.** Prove all automatic product categories and suppliers are included, BARO manual is excluded, and the old trigger cannot award legacy points during the cutover.
6. **Prepare a cutover migration plan.** In one reviewed release, revoke the legacy redemption privilege, disable the legacy award trigger/function path, activate BARAN CLUB earning, switch customer/admin UI and notifications, and verify exactly one active award path. Avoid a window with both systems awarding.
7. **Retain legacy schema/history initially as read-only audit evidence.** Do not drop legacy tables/functions immediately. A later cleanup requires separate backup/retention review and explicit approval.
8. **Activate scheduled rolling tier snapshot refresh only after BARAN CLUB schema and RPCs are deployed and verified.** Proposed 02:15 UTC remains a draft; no cron is active.
9. **Release only after explicit owner approval.** This note does not authorize production DDL/DML, disabling triggers, deploying functions, scheduling jobs, merging PR #775, or publishing the prototype.

## Safety boundary

- No production objects have been disabled, deleted, or altered.
- No production data was modified.
- Existing store promotion coupons are outside this retirement scope.
- Current checkout, wallet, supplier, pricing, and order fulfillment paths remain untouched.
- PR #775 remains Draft and unmerged.


## Reviewed cutover preflight — required before any production change

This checklist is a sequencing and evidence contract, not executable authorization. Every item must be completed and reviewed against the live production schema immediately before a separately approved release. Do not run these operations as part of this PR.

### A. Preserve and measure the current state

1. Confirm a recent, restorable production backup/restore point and record its timestamp, scope, and restore-test evidence. A backup job marked successful is not enough without a known recovery path.
2. Take a read-only, timestamped baseline export/snapshot of legacy loyalty account, transaction, tier, coupon, trigger, function, grant, and dependency metadata. Record row counts and stable checksums where practical; do not export secrets or unnecessary personal data.
3. Reconcile snapshot counts with the latest documented baseline (11 customer_loyalty rows; zero points/lifetime-earned totals; zero loyalty_transactions; zero loyalty_coupons). If live counts differ, stop and investigate rather than overwriting the baseline or discarding rows.
4. Inventory all direct callers, wrappers, triggers, scheduled jobs, views, and application references to legacy award/redemption functions. Include dependency and privilege inspection; do not assume the function name is the only entry point.

### B. Close the legacy redemption exposure

5. Specifically inspect public.redeem_loyalty_coupon() and every wrapper/caller that can reach it. The known historical state is that authenticated regained EXECUTE after an earlier pause migration. Do not infer safety from the old pause migration or from a function being absent from the UI.
6. In a reviewed, versioned cutover migration only, revoke EXECUTE on this exact legacy redemption function from PUBLIC, anon, and authenticated as appropriate to the confirmed dependency graph. Do not apply a blanket revoke to unrelated coupon or promotion functions.
7. After all migrations have run, verify effective privileges for each relevant role using has_function_privilege and inspect information_schema.routine_privileges (plus applicable default/public grants). Confirm that no inherited role, wrapper, or security-definer path leaves legacy redemption callable. Capture the verification output in the release evidence.
8. Test that ordinary store promotion coupons still work through their separate intended paths. Legacy loyalty coupon retirement must not disable general store promotions.

### C. Stop the old award path without destroying history

9. Confirm the exact legacy award trigger(s), their target tables, and all functions they invoke from the live schema. The latest documented baseline says the automatic-order award trigger is disabled; verify that again immediately before cutover.
10. Ensure no active trigger, scheduled job, wrapper, or application path can invoke the legacy award routine. If any are found, stop and map them before changing state.
11. In the reviewed cutover migration, explicitly keep the legacy award trigger path disabled and prevent accidental re-enablement through migration ordering or later grants. Do not drop its function or tables.
12. Keep legacy loyalty tables and historical functions retained and read-only initially for audit/retention. Do not delete, truncate, rewrite, or convert legacy points into realized-profit events.

### D. Prove the replacement is ready before switching

13. Require the new BARAN CLUB schema, server-side RPCs, RLS policies, role grants, immutable policy versioning, and authoritative order/profit evidence to be deployed and independently reviewed before enabling any new award path.
14. Close the open business gates: reward policy/rates, trusted FX source and snapshot timing/rounding, eligible order scope, completed-order refund evidence, supplier-credit evidence, and any remaining customer-facing promises. Silver 10,000 new SYP remains the only approved numeric tier threshold; do not infer other thresholds or reward rates.
15. Verify all supported automatic-store categories and supplier cost evidence paths. Keep BARO manual excluded. Supplier settlement timing must remain separate from loyalty qualification.
16. Prove in staging/disposable integration tests that a completed eligible order can enter exactly one new award path, an ineligible/unverified order cannot earn, and duplicate/replayed events cannot double-award. These tests do not substitute for production evidence-source verification.

### E. Atomic cutover, rollback, and post-release verification

17. Use one reviewed release sequence to close legacy redemption, keep legacy award disabled, switch the customer/admin surfaces, and enable the new award path only after its schema and permissions are ready. Avoid any interval in which both award paths can issue value.
18. Before release, document the exact rollback trigger, operator, and tested steps. The safe default is to disable the new award path while preserving its append-only ledger and audit records. Do not re-enable legacy coupon redemption or the old award trigger as an automatic rollback shortcut; that requires separate explicit approval and a fresh privilege review.
19. After release, verify effective grants, trigger states, active award callers, one-path-only behavior, event counts, idempotency, and customer/admin visibility. Compare against the preflight snapshot and retain the evidence with the release record.
20. Keep legacy data read-only through the agreed retention period. Any later archive/drop proposal requires a separate backup, legal/retention, dependency, and owner-approval review.

### Explicit exclusions

- No production SQL, privilege revocation, trigger changes, migrations, function deployment, scheduler changes, or data writes are authorized by this document or PR #866.
- Do not change checkout, wallet, order finalization, pricing, supplier integrations, HomsCard, or supplier settlement.
- Do not delete legacy records or ordinary store promotion coupons.
- Do not merge PR #866, publish the prototype, or activate production points/redemption based only on passing isolated tests.
