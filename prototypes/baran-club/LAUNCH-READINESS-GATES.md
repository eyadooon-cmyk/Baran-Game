# BARAN CLUB — launch readiness gates

**Status:** preparation only. This document does not authorize production schema changes, ledger writes, reward issuance, activation, merge, or deployment.

## 1. Decisions already fixed

- Customer-facing and qualification currency: **new Syrian pounds (SYP)**.
- Tier qualification is based on verified realized net profit, not customer spend, order count, or points.
- Qualification window: rolling **365 days**, beginning no earlier than the immutable club activation timestamp.
- Bronze is the starting tier.
- Silver threshold: **10,000 new SYP**.
- Gold, Platinum, and Diamond thresholds are not yet approved. Keep them unset; do not infer or convert earlier exploratory USD proposals.
- Points are a separate system from membership tiers. No numeric points award formula is approved.
- Points conversion, coupons, redemption, reward values, and tier benefits are not approved.
- Pre-launch orders are permanently excluded. No backfill.
- Whole-club pause stops tier qualification and points prospectively; orders during the pause are permanently excluded.
- Points-only pause stops points awards while tier qualification continues. No points backfill.
- Reactivation preserves history and resumes prospectively.
- Current automatic-store order policy: realized order profit is the persisted SYP sale snapshot less the persisted SYP supplier-cost snapshot. No additional direct order costs currently exist; do not allocate general overhead. A future order-linked direct fee must be evidenced before it is deducted.
- Never recalculate historical supplier cost using today's FX. USD supplier costs must reconcile to the immutable order-time FX evidence and the persisted SYP finance cost snapshot.

## 2. Production facts already checked

- BARAN CLUB and points are currently disabled: `club_enabled=false`, `points_enabled=false`, `activated_at=null`.
- The previously reviewed production cohort contained 13 completed orders, all before activation was set. They remain excluded permanently.
- The 13 reviewed completed orders had one matching USD and SYP finance sale snapshot each, and their sale/cost snapshots reconciled at the time of review.
- The current failed-supplier full-refund path is not a general completed-order or partial-refund system. Preserve the existing one-refund-per-order guard.
- HomsCard supplier recovery is a separate evidence domain. Aggregate balance changes, customer refunds, and supplier order status are not proof of an order-attributed supplier credit.

These are dated read-only observations, not a guarantee about future production data. Re-run the relevant read-only checks immediately before any launch decision.

## 3. Required implementation work before activation

### A. Membership-profit ledger
- Implement an append-only, server-only ledger for signed verified SYP profit events.
- Require a deterministic idempotency key and at most one initial realization event per order and policy version.
- Corrections must be new signed events with authoritative evidence; never edit prior events.
- Capture order, customer, payment, fulfillment, supplier-cost, finance-snapshot, activation/pause decision, policy version, and evidence provenance.
- Quarantine missing, duplicate, mismatched, legacy-unverified, or ambiguous evidence. Never silently convert uncertainty to zero.

### B. Rolling tier projection
- Derive tier from signed verified events in the rolling 365-day window.
- Verified losses reduce the rolling total.
- Recompute from the append-only ledger; do not rely on a mutable counter as the sole source of truth.
- Define and test downgrade/expiry refresh behavior before promising automatic tier expiry.
- Do not display a personal tier until the customer read path can verify it.

### C. Refund and correction safety
- Keep the existing failed-supplier full-refund path unchanged.
- Do not treat it as a completed-order or partial-refund workflow.
- Before profit corrections or points reversals are enabled, build an independently evidenced, append-only refund/cost-correction path with idempotency, cumulative bounds, and atomic updates.
- Customer refund settlement and supplier recovery evidence must pass independently.
- Until then, ambiguous/refunded/corrected orders remain excluded or quarantined.

### D. Points and rewards
- Keep points awards disabled until a numeric profit-based award policy is approved.
- When approved, points must reference the exact qualifying profit event and immutable policy version.
- Implement reversal and recovery-due handling without negative customer balances or wallet debits.
- Keep coupon/redemption issuance disabled until conversion value, expiry, limits, margin caps, checkout atomicity, and refund restoration are approved and tested.
- Do not promise gifts, coupons, early access, or tier-specific financial benefits before their terms and cost are approved.

### E. Admin and customer experience
- Admin controls must remain server-enforced, authorized, timestamped, and audited.
- Show a dry-run eligibility report with inclusion/exclusion reasons before activation.
- Customer UI must distinguish preview from active membership and must not show simulated balances, progress, points, or unapproved thresholds.
- Pause/resume controls must not affect catalog, pricing, checkout, orders, wallet, fulfillment, or supplier integrations.

## 4. Required isolated test suite

Run against disposable PostgreSQL before any production migration:
- duplicate completion, replay with same payload, and idempotency-key payload conflict;
- automatic-store product coverage across categories and suppliers;
- pre-activation and whole-club-pause exclusion with no backfill;
- points-only pause allows tier qualification but awards no points;
- rolling 365-day boundary, positive profit, zero profit, signed loss, and tier downgrade;
- missing/duplicate/mismatched payment evidence;
- missing fulfillment, non-terminal dispatch, and invalid supplier cost;
- exact order-time FX source-ID, provider, batch, freshness, and rate mismatch;
- legacy orders without immutable FX provenance remain quarantined;
- missing/duplicate SYP finance sale snapshot and sale/cost reconciliation mismatch;
- pending, ambiguous, duplicate, partial, and completed-order refund evidence;
- supplier credit missing, partial, duplicate, reversed, or not attributable to original supplier order;
- correction races, cumulative refund bounds, reversal cap, and recovery-due settlement;
- failure injection proves all ledger/projection writes roll back atomically;
- client roles cannot insert, update, or delete ledger/evidence records;
- existing store checkout, wallet, fulfillment, and failed-supplier refund regressions remain green.

## 5. Owner decisions still required

These are genuine launch blockers; do not fill them with guesses:
1. Numeric Gold threshold in new SYP.
2. Numeric Platinum threshold in new SYP.
3. Numeric Diamond VIP threshold in new SYP.
4. Whether tiers have any non-financial benefits, and their exact terms.
5. Numeric points earning formula/rate, rounding, minimum/maximum, and eligibility.
6. Points conversion value, expiry, caps, and redemption rules.
7. Coupon/reward values, expiry, limits, funding source, and refund treatment.
8. Final downgrade/expiry communication policy.
9. Explicit production launch authorization after all gates pass.

## 6. Release sequence

1. Finish read-only source and refund-path audit.
2. Implement ledger and policy only in an isolated branch/database; no production writes.
3. Complete disposable-PostgreSQL tests and independent code/security review.
4. Run production read-only dry-run and reconcile every candidate/exclusion reason.
5. Review final customer/admin screens and benefit wording.
6. Present exact policy values, dry-run totals, residual risks, and deployment plan for owner approval.
7. Only after explicit approval: apply reviewed production migration, deploy server functions, verify controls and audit trail, then activate prospectively.
8. Monitor the first live qualification/points cycle without changing store purchasing or supplier flows.

**Current release decision:** not launch-ready for activation. Continue preparation only. Keep both club and points disabled. No production writes, customer reward issuance, or activation until all owner decisions and technical gates are complete.
