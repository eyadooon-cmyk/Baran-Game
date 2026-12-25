# BARAN CLUB — owner-confirmed policy direction and open gates

Status: isolated implementation policy draft. This records decisions and historical design context for development and tests. It is not a production activation authorization.

> **Current-policy precedence (2026-12-24):** The final section titled “Current policy correction” is authoritative and supersedes any conflicting historical table, example, proposal, or dated note in this file. No reward percentage/rate, points-to-currency conversion, coupon issuance, coupon redemption, or FX rate is currently approved. Silver at 10,000 new SYP is the only approved numeric tier threshold. Any historical 2.0%–2.4% rates or 159.75 SYP/USD references below are archival context only: do not display them to customers, use them as a current FX rule, or treat them as an active policy. Supplier settlement remains separate from loyalty earning. This document and PR remain non-production design only.


## 1. Confirmed policy and unresolved tier thresholds

Membership is based on BARAN's signed, verified net realized profit from the customer's automatic-store purchases over a rolling 365-day window. Verified gains increase the total and verified losses reduce it. It is not based on customer spend, points balance, lifetime points, or supplier identity.

| Tier | Rolling 365-day realized profit | Reward rate on the eligible order's realized profit |
|---|---:|---:|
| Bronze | Starting tier | Not approved |
| Silver | 10,000 ل.س جديدة | Not approved |
| Gold | Not approved | Not approved |
| Platinum | Not approved | Not approved |
| Diamond VIP | Not approved | Not approved |

Only the Silver threshold of 10,000 new SYP is owner-confirmed. Gold, Platinum, and Diamond VIP thresholds must remain unset and must not be shown to customers or used for production tier selection. Tier is calculated before the current order's earning is awarded; the order's own profit affects the next tier evaluation, not its own reward rate. No retroactive repricing of earlier reward events.

## 2. Universal coverage

Every product sold through the BARAN automatic store is covered regardless of current/future category, supplier, manual catalog creation, supplier synchronization, import method, or creation date. Category and supplier are analytics dimensions only. BARO manual remains outside the automatic-store scope. Examples of possible future categories are not claims that those categories currently exist in BARAN.

## 3. Verified profit basis

Use the order's immutable sale snapshot and the fulfillment's verified supplier-cost snapshot. USD cost is used directly. SYP cost is converted using the exchange-rate snapshot stored with that fulfillment/order. Missing or invalid financial evidence, unverified delivery, or unresolved refund state prevents a profit event from being accepted. Verified losses reduce rolling tier qualification; zero or negative realized profit earns no points.

## 4. Reward calculation direction

The selected tier rate applies only to verified positive realized profit, not the customer's full purchase amount. Verified losses still reduce the rolling 365-day net-profit tier total. Calculations must retain fractional points exactly and must not round each order down independently. The 2.0%–2.4% schedule may be used only as a labelled development/simulation assumption; it is not a production entitlement or customer promise. The exact rates are stored in each immutable policy version; they are not hard-coded as a live production setting.

The existing 1,000 points per $1 coupon-face-value conversion remains a test assumption only; it has not been separately approved as a customer promise. Coupon issuance/redemption must remain disabled until conversion, minimum redemption, discount caps, and atomic checkout integration are approved.

## 5. Selected engineering policy for spent-point reversals

For an order whose earned points must later be reversed after a confirmed completed-order refund, use this conservative policy in design and isolated tests:

1. Never make the customer's spendable points balance negative.
2. Reverse any points still available immediately; record any remainder in a separate append-only `points_recovery_due` ledger linked to the original earning and confirmed refund correction.
3. Offset future earned points against the due amount before adding any remainder to spendable points.
4. While a due amount remains, block loyalty-point redemption only; do not block normal store purchases or wallet use.
5. Show the due and each offset transparently in loyalty history. Disputes and exceptional waivers require an audited support/owner decision; never silently erase a due.
6. A duplicate refund or earning event must never create a second reversal or offset.

Example: 120 points need reversal and only 45 remain spendable. Reverse 45 and record 75 due. A later 30-point earning clears 30 of that due, leaving 45 due and zero new spendable points.

This is the selected design direction because it avoids negative customer balances and protects the points ledger without affecting paid purchases. It is not production authorization: the behavior remains unimplemented until the refund evidence source, dispute process, owner approval, and a separate release review are complete.

## 6. Still undecided — do not invent defaults

- Points expiry: 12 months, 24 months, or no expiry.
- Tier downgrade grace: immediate rolling-window recalculation or a grace period.
- Authoritative completed-order refund and partial-refund representation and settlement evidence.
- Coupon face value conversion, redemption minimum, caps, expiry, and restoration policy.
- Whether tier benefits include non-points privileges and their cost limits.
- Customer notification timing and wording.

Until each item is explicitly approved, keep its behavior unimplemented or disabled. In particular, do not implement a grace period or expiry policy based on an assumption.

## 7. Implementation status

- Pure JavaScript tier calculation and reward-rate mapping are isolated prototype code.
- The isolated SQL draft selects the tier-specific rate from the immutable policy version and records signed verified profit separately from the points ledger. Current PR-head PostgreSQL ledger, loss-offset, coupon lifecycle, checkout-contract, finalizer/refund-definition isolation, and concurrency tests pass.
- Production schema, orders, wallets, checkout, suppliers, prices, loyalty accounts, and customer balances remain untouched.
- The existing production supplier refund path only refunds an order after supplier failure and explicitly rejects orders already marked completed. The admin refund action calls that same failed-supplier-only path. No supported completed-order or partial-refund workflow was found in the production code reviewed. Therefore the prototype deliberately rejects profit reversal/adjustment events; it must not guess refund amounts, supplier cost recovery, or reverse points until a separate authoritative completed/partial-refund ledger workflow is designed and approved.
- The PR must stay Draft and must not merge or deploy to production as part of this work.

## 8. Net realized profit decision — isolated development

Tier qualification uses **net verified realized profit** over the rolling 365-day window: every verified completed automatic-store order contributes signed profit. Gains increase qualification profit; verified losses reduce it. A negative total remains Bronze. A loss-making or zero-profit order earns no points, but its verified loss still reduces tier qualification. Reward rates apply only to positive realized profit, using the tier held before the current order.

The JavaScript calculator and isolated SQL draft now use a separate signed realized-profit event per verified completed order. The SQL award function selects the pre-order tier, awards points only for positive realized profit, records zero/loss events without points, and refreshes the rolling tier atomically. The disposable PostgreSQL integration test now covers a loss-driven Silver-to-Bronze downgrade, the next order using Bronze rate, and a negative rolling total. This SQL work is still isolated draft code; it is not deployed to production. Reversal events remain blocked until authoritative refund and supplier-cost recovery evidence is available. The completed-order and partial-refund production paths are not currently implemented in the reviewed flow. All current PR-head checks pass, but the refund evidence and other policy decisions remain open; PR #775 remains Draft.

## 9. Conservative owner-review proposals — NOT APPROVED

The following are recommendations to make the remaining decisions easier. They are proposals only, not owner-confirmed policy, customer promises, or implementation permission.

### 9.1 Points expiry
**Recommendation: no expiry for earned points at launch.** This is the least surprising customer rule and avoids silent loss of loyalty value. Revisit only after BARAN has reliable customer-facing expiry notices and a complete append-only expiry ledger. If an expiry policy is later selected, it must apply prospectively to new earning events only, with advance notices and a visible per-lot expiry date; never silently expire old balances.

### 9.2 Tier downgrade
**Recommendation: use the already-defined rolling 365-day calculation with no separate grace period.** Recalculate after each verified profit event and on a scheduled daily refresh so a customer can move up or down as older profit naturally leaves the window. Show the next review/threshold clearly. This avoids two competing clocks (rolling window plus grace window). If the owner prefers protection from short-term fluctuations, decide a grace period explicitly before implementation.

### 9.3 Coupon value and redemption
**Recommendation: do not launch point-to-coupon conversion in the first release.** Keep earning and tier visibility separate from redemption until the owner approves the economics and checkout can apply a discount atomically with the wallet/order transaction. The 1,000 points = $1 assumption is suitable only for disposable simulations, not a live promise. Before enabling redemption, approve all of: conversion currency and FX treatment, minimum points, maximum discount per order, eligible categories, stacking rules, coupon expiry, cancellation/refund restoration, and abuse limits.

### 9.4 Tier benefits
**Recommendation: launch with the points rate as the only financial benefit.** Do not promise free products, discounts, priority supplier handling, or support SLAs until their cost and operational ownership are measured. Tier badges, progress indicators, and history can be informational UI and do not create a financial entitlement.

### 9.5 Customer notifications
**Recommendation: notify only on meaningful, confirmed events:** tier upgrade/downgrade after the authoritative recalculation, points earned after fulfillment and profit verification, points reversed only after confirmed refund settlement, and points expiry only if an expiry policy is later approved. Use in-app notification history as the source of truth; avoid duplicate push sends and avoid announcing pending/unverified events.

### 9.6 Refund and correction safety
**Recommendation: keep completed/partial refund point corrections disabled until a separately reviewed refund-and-supplier-recovery ledger exists.** Customer refund settlement and supplier cost recovery must remain separate evidence events. Never reverse points merely because an admin clicked a refund button or because a supplier-failure refund path ran.

### Approval gate
No proposal in this section becomes confirmed until the owner explicitly approves it. No schema migration, production write, customer-facing redemption, coupon activation, or release may be inferred from this proposal section.


## 10. Historical owner-delegated design baseline — 2026-12-20 (not current authorization)

The coupon expiry, stacking, discount ceiling, restoration, and conversion details in this historical section are not current approvals. The 2026-12-24 correction below supersedes them: coupon conversion, issuance, and redemption remain unapproved and disabled.

The owner delegated conservative engineering choices for isolated design/testing only. These choices do not create new tier thresholds or authorize production activation or customer-facing promises.

1. **Points expiry:** no expiry at initial launch. This avoids silently removing earned value. Reconsider only after per-earning-lot expiry tracking, customer-visible history, advance notifications, and an append-only expiry process exist.
2. **Tier downgrade:** no extra grace period. Use the already-defined rolling 365-day verified net-realized-profit calculation. Recalculate after verified profit events and via a daily refresh; display progress clearly. Do not introduce a second grace clock.
3. **First release redemption:** do not enable point-to-coupon conversion in the first release. Customers may see earned points and tier progress, but points are not spendable and no cash-equivalent conversion is promised until a separate economic review approves it.
4. **Coupon expiry when redemption is later enabled:** 30 calendar days from issuance, with the exact expiry timestamp visible at issuance. No silent extension; any support exception must be an audited replacement/reissue, not mutation of the original event history.
5. **Coupon stacking:** one BARAN CLUB coupon per order; no stacking with another CLUB coupon. Any compatibility with store promotions must be separately tested against the final order margin before being allowed.
6. **Discount ceiling:** the applied CLUB discount must not exceed the lesser of the coupon's approved face value and 25% of the order's verified pre-discount gross profit. The order must retain strictly positive verified gross profit after discount. If reliable cost evidence is missing, reject the discount.
7. **Eligibility:** only completed-eligible automatic-store catalog items with verified supplier cost and positive pre-discount profit. BARO/manual-retired items, uncosted items, pending fulfillment, and refund-pending orders are excluded. Supplier/category must not override the evidence gates.
8. **Refund restoration:** never restore both coupon value and points for the same discount. For a full settled refund, restore one equivalent value only after an authoritative refund event and exact original discount allocation are available. Partial refunds remain blocked until line/item-level discount allocation is authoritative. The current production refund evidence gap keeps all redeemed-coupon recovery disabled.
9. **Abuse and idempotency:** one coupon per order, one redemption per coupon, deterministic idempotency keys, server-only state transitions, append-only event history, and fail-closed handling for ambiguous settlement. Repeated callbacks must not issue, debit, redeem, release, or restore twice.
10. **Minimum redemption and points conversion:** intentionally not set yet. They remain disabled until a broader synthetic liability analysis includes realistic customer cohorts, redemption rates, FX treatment, per-order margin caps, and worst-case concentration. The prior 1,000 points = $1 fixture remains simulation-only.

These choices are the selected engineering baseline for the next isolated design/test pass. Any production schema, checkout, wallet, order, points balance, customer promise, or deployment still requires a separate release decision and complete regression evidence.


## 11. Historical Syrian-pound display proposal — 2026-12-20 (superseded; do not use)

Historical note only — superseded by the 2026-12-24 current-policy correction below. The earlier prototype used a 159.75 SYP/USD display assumption and a 2.0%–2.4% development schedule. Neither is approved for current use, customer display, conversion, or production policy.

The half-SYP Platinum display result (119,812.5) is rounded up to the next whole SYP. This is a presentation conversion only: the underlying tier engine, immutable profit evidence, and accounting remain in integer USD cents. The display rate is not a live FX feed and must not revalue historical profit or change tier qualification when market FX moves. Any change to this fixed display rate requires a separate owner decision. This remains prototype-only and does not activate customer accounts or production loyalty behavior.


## 12. Historical Syrian-pound tier note — 2026-12-20 (superseded; do not use)

Historical note only — superseded by the 2026-12-24 current-policy correction below. Silver at 10,000 new SYP remains the only approved numeric tier threshold. The earlier 159.75 SYP/USD reference is not a current FX rule and must not be used for display, conversion, or calculations. No production policy or account was changed.


## Current policy correction — 2026-12-24 (supersedes earlier tables and examples)

The only approved numeric tier threshold is Silver at **10,000 new SYP**; Bronze is the starting tier. Gold, Platinum, and Diamond VIP thresholds are unapproved and must not be encoded as numeric eligibility thresholds or shown as confirmed. Reward rates (including the historical 2.0%–2.4% development schedule), points-to-currency conversion, coupons, and redemption are unapproved and must not be treated as policy. Historical examples and tables above are retained as design history only.

The isolated JavaScript tier calculator now consumes signed, verified SYP-normalized profit events and applies a 10,000 SYP Silver threshold. A USD-source event must carry immutable FX snapshot provenance (snapshot ID, source, rate, capture timestamp, and policy version). The calculator does not select a rate, fetch live FX, or define fractional-SYP rounding. The trusted conversion rule and rounding method remain explicit open gates. Production stays unchanged and the PR remains Draft.


## Launch-date eligibility correction — owner-confirmed 2026-12-24

The new BARAN CLUB is prospective only. Its effective start is the actual production activation/launch timestamp recorded by the server, not the PR creation date, prototype preview date, current development date, or any earlier store activity.

- Do not backfill membership qualification from orders completed before the club's actual activation timestamp. The rolling 365-day membership window is bounded by the activation timestamp at launch; only eligible, verified automatic-store profit events occurring at or after activation may contribute.
- Begin points earning only from the actual club launch timestamp onward. No points are awarded retroactively for pre-launch orders, even if those orders remain within a later rolling window.
- Keep the membership-profit ledger and points ledger distinct: post-launch verified losses may affect tier qualification under the approved signed-net-profit rule, while points are only considered for separately approved eligible positive-profit events. No award rate, conversion, redemption, or coupon entitlement is approved by this timing decision.
- Persist the effective activation timestamp and policy version server-side and audit the activation. If activation time or evidence is missing, fail closed; do not infer it from deployment timestamps or historical order dates.
- This decision does not authorize activation, production writes, migration, backfill, or deployment. The existing Draft PR remains non-production until separately approved and all evidence gates pass.


## Read-only evidence audit and pause semantics — 2026-12-24

The following are release blockers from the read-only review; this section does not authorize a database change or a production calculation.

- The reviewed sample contains 13 completed orders with fulfillment-cost and sale-snapshot evidence.
- None of those 13 orders has a linked refund/reversal ledger entry. This is not sufficient proof that all future or out-of-band refund cases are represented; the production eligibility engine must require authoritative refund/reversal evidence and fail closed when it is missing or ambiguous.
- The reviewed orders do not carry an explicit immutable foreign key to the exact FX snapshot used for cost normalization. Nearby provider snapshots are candidates only; their capture/source timestamps and values do not prove which rate was applied. Do not attach the nearest snapshot, substitute today's rate, or infer provenance from the order's protected store exchange rate.
- Until each eligible USD-cost event can resolve an immutable FX evidence record (snapshot ID, provider/source, rate, source/capture timestamps, and policy version), do not calculate or award membership profit from that event.
- Keep the membership-profit ledger and points ledger separate. The points-award percentage and award formula remain unapproved, so no point amounts may be calculated or written even after the launch timestamp is recorded.

### Owner-approved pause semantics — 2026-12-24

The owner approved the conservative pause policy below for isolated implementation and tests. This approval does not authorize production activation, migration, deployment, or financial ledger writes.

1. **Whole-club pause:** the server disables both membership and points. Eligible orders completed during the whole-club pause are excluded from membership qualification and points earning permanently. They are not accumulated silently and are never backfilled after reactivation.
2. **Points-only pause:** membership visibility and verified membership-tier qualification continue normally. No points are awarded for events during the points-disabled interval, and no retroactive catch-up occurs after points are re-enabled.
3. **Reactivation:** restore the customer's previously recorded tier/history/points ledger state; do not reset, erase, or recreate prior balances or history. Resume processing prospectively from the reactivation timestamp under the active approved policy. Do not backfill events from either pause interval.
4. **Store independence:** either pause affects only BARAN CLUB behavior. Store catalog visibility, product prices, checkout, orders, wallet, fulfillment, and supplier integrations remain unchanged and operational.
5. **Audit and enforcement:** pause/re-enable transitions must be server-enforced, role-authorized, timestamped, and recorded with actor and before/after state in the admin audit log. Client-side flags or local storage are not authoritative.

The first activation timestamp remains immutable and is never reset by re-enabling the club. The pause timestamps are separate operational events and must not overwrite the original launch timestamp. The points-award percentage/formula and financial evidence requirements remain separate release blockers; this pause decision does not approve any award rate, conversion, redemption, coupon, migration, production write, or deployment.


## Owner-approved accounting direction — 2026-12-24

The owner approved the conservative accounting direction below for isolated design, simulation, and tests. This is not authorization to activate rewards, write production ledgers, change prices, or deploy.

1. **Profit-funded loyalty:** BARAN CLUB rewards must be funded from verified realized profit, never from gross customer spend or supplier balance. Customer purchase value alone is not a reward basis.
2. **Profit evidence:** the accounting basis is the immutable sale snapshot less verified supplier cost and other directly attributable costs supported by evidence. Use the exact immutable FX provenance for USD-denominated costs; if any required cost, rate provenance, fulfillment, or refund/reversal evidence is missing or ambiguous, fail closed and exclude the event from profit-based qualification and rewards until reconciled.
3. **Separate ledgers:** keep signed membership-profit qualification events distinct from points-award events and any future redemption/liability ledger. A verified loss reduces rolling tier qualification; zero or negative realized profit earns no points. No customer wallet or supplier settlement balance may be used as a substitute for a points ledger.
4. **No reward rate yet:** the points percentage/formula remains unapproved. Do not calculate, accrue, display as entitlement, or write points until the owner separately approves a rate after a cohort and worst-case cost simulation using verified profit data.
5. **No unapproved redemption:** points-to-currency conversion, coupons, and redemption remain disabled. Any future redemption requires a separate margin cap, atomic checkout integration, cancellation/refund restoration rules, and explicit owner approval.
6. **No retrospective value:** qualification and earning start only at the server-recorded club activation timestamp. No pre-launch purchases are backfilled. Whole-club and points-only pause intervals follow the owner-approved no-backfill rules in the section above.
7. **Accounting review before launch:** run a read-only simulation against verified eligible post-launch evidence, report excluded/unresolved events separately, model customer cohorts and concentrated redemption scenarios, and demonstrate that projected reward cost remains within the approved share of realized profit before proposing a rate. Do not treat the current 13-order audit sample as a sufficient statistical basis or infer missing FX provenance.

This owner approval confirms the direction and safeguards only. It does not approve any numeric reward percentage, tier threshold beyond Silver at 10,000 new SYP, conversion, coupon, redemption, production migration, financial write, feature activation, merge, or deployment.


## Owner-approved five-tier thresholds — 2026-12-25 (supersedes prior upper-tier statements)

The owner approved the complete internal tier ladder: Bronze is the starting tier; Silver 10,000; Gold 25,000; Platinum 50,000; Diamond VIP 100,000 new SYP. These are internal qualification thresholds based on signed, verified net realized profit over a rolling 365-day window beginning no earlier than activation. Verified losses reduce the total. This decision supersedes earlier statements in this document that upper-tier thresholds were unset or unapproved.

**Customer privacy:** Never expose any threshold amount, BARAN profit, supplier cost, direct cost, or margin in customer-facing UI or copy. Customer messaging may refer only to qualifying activity and membership levels; do not show financial amounts or financial progress bars. Thresholds belong in the internal policy engine and authorized admin views only.

This policy approval does not activate the club or authorize points, coupons, discounts, reward rates, production writes, migrations, function deployments, or changes to checkout, wallet, orders, pricing, or suppliers. Canonical decision file: prototypes/baran-club/OWNER-APPROVED-TIER-THRESHOLDS-2026-12-25.md.
