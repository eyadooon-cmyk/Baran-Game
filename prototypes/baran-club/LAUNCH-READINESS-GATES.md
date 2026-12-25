# BARAN CLUB — phase-one tiers-only launch gates

**Status:** implementation candidate in review. Production remains disabled until the reviewed migration and customer read path are deployed and verified. This document describes the phase-one release boundary; it does not authorize points or rewards.

## 1. Owner-approved membership policy

- Currency: new Syrian pounds (SYP).
- Qualification: signed, verified net realized order profit, not customer spend, order count, deposits, or points.
- Window: rolling 365 days, beginning no earlier than the immutable first activation timestamp.
- Bronze: starting tier (0+).
- Silver: 10,000 SYP.
- Gold: 25,000 SYP.
- Platinum: 50,000 SYP.
- Diamond VIP: 100,000 SYP.
- Verified positive profit increases the rolling total; verified losses reduce it.
- Customer-facing UI may show tier names and non-financial membership messaging only. Never expose thresholds, sale amounts, supplier cost, profit, margin, or financial progress bars.
- Phase one is recognition and membership levels only. Points, points conversion, coupons, discounts, reward rates, redemption, and monetary promises remain disabled and unapproved.
- Pre-activation orders are permanently excluded. No historical backfill.

## 2. Accounting and order evidence

- SYP is the canonical membership accounting currency.
- Profit is the persisted SYP sale snapshot less the persisted SYP supplier-cost snapshot.
- The owner-confirmed current automatic-store policy has no additional direct order costs beyond supplier cost. General overhead is not allocated. If a new order-linked direct cost appears, the order is quarantined pending a separately reviewed policy and evidence path.
- A candidate order must be a mapped automatic-store product with a supplier-product mapping, terminal supplier completion, successful dispatch, and a recorded order completion transition.
- Exactly one matching SYP customer wallet payment and one matching paid wallet intent are required.
- Exactly one USD sale snapshot and one SYP sale snapshot must reconcile to the immutable order values. USD sale precision follows the finance posting rule: telecom 8 decimals; other categories 2 decimals.
- Refund indicators must remain not_required, with no refund transaction. Ambiguous or changed refund evidence is quarantined.
- For USD supplier cost, require the immutable order-time FX rate, both source IDs, common capture batch, Liraty/LiraScope provider identity, Damascus/USD identity, freshness, <=2% source divergence, matching two-source average, and equality with the fulfillment FX snapshot. Never use today's FX or the legacy fulfillment rate as a substitute.
- For SYP supplier cost, reconcile the SYP finance cost directly to the fulfillment cost.
- The event is append-only, idempotent, one initial realization per order and policy version, with the exact source references and evidence digest retained.
- Any missing, duplicate, mismatched, unsupported, or ambiguous evidence is quarantined; it must never block the paid order or create a guessed profit event.

## 3. Activation and pause behavior

- The immutable first activation timestamp starts qualification.
- The order completion timestamp is captured only on the real transition to completed; it cannot be backfilled or edited.
- The completion trigger records an event only when the order was created, paid, and completed while the club was enabled. Server audit history is checked at each lifecycle timestamp so a later resume cannot backfill an order or payment created during a whole-club pause.
- Whole-club pause hides membership data and excludes activity during the pause permanently.
- Points-only pause is not used in phase one because points are disabled at the database, admin API, and admin UI layers.
- Re-enabling the club preserves the original activation timestamp and prior verified events, and resumes prospectively.
- Pause and activation do not alter catalog, prices, checkout, orders, wallets, fulfillment, or supplier processing.
- The legacy loyalty-award trigger remains disabled; phase one does not read or write legacy loyalty balances.

## 4. Customer and admin experience

- The authenticated customer read RPC returns only active state and tier identity. It does not return profit, thresholds, supplier cost, margin, or a progress amount.
- The customer page shows the verified current tier and the five level names. It does not show threshold amounts or financial progress.
- The points section remains explicitly disabled.
- The admin controls allow club on/off only; the points control is disabled and server requests to enable points are rejected.
- The database check constraint prevents points_enabled=true during phase one, even if a service caller bypasses the admin UI.
- The internal event ledger, policy table, and quarantine table are private, RLS-enabled, append-only, and inaccessible directly to client and service roles.

## 5. Known exclusions and future work

- The 13 reviewed production orders all predate activation. All 13 lack the newer immutable order-level supplier-FX source evidence. They remain legacy-unverified and permanently excluded; do not backfill them using current FX.
- The existing refund path supports full failed-supplier refunds only and rejects completed orders. No completed-order or partial-refund correction workflow is enabled. If such a workflow is introduced later, an independently evidenced atomic signed correction ledger must be implemented before it can affect membership profit.
- No supplier-side credit/recovery endpoint or order-linked supplier credit evidence was identified. Supplier top-ups and aggregate balance changes are not supplier credits.
- No points ledger, award formula, redemption, coupon, discount, or reward obligation is part of phase one.

## 6. Release sequence

1. Complete PR unit, regression, mobile, security, and disposable production-schema clone checks.
2. Merge only the exact tested head SHA.
3. Apply the reviewed phase-one migration to production.
4. Deploy baran-club-public with JWT verification enabled.
5. Verify the private ledger/policy objects, RLS/ACLs, append-only triggers, completion timestamp guard, points-off constraint, and customer RPC.
6. Run read-only production checks: all pre-launch orders remain without membership events; the legacy points trigger remains disabled; controls remain off until the final activation step.
7. Confirm the customer page returns only a verified tier identity and no financial values.
8. Activate prospectively through the audited admin control with club_enabled=true and points_enabled=false.
9. Verify the first activation timestamp, audit event, customer read path, and points-off state. Do not write member rows or create historical events manually.

**Phase-one target:** five membership levels only. Keep the club off until steps 1–7 pass; then perform the explicit tiers-only activation in step 8.
