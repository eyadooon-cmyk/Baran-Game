# BARAN CLUB — customer experience contract

Status: implementation-ready UX specification for an isolated prototype. This is not a production release authorization and does not approve unresolved loyalty policies.

## 1. Scope of the first customer-facing slice

Build an informational, read-only BARAN CLUB experience using clearly labeled fixture data only. It must not read or write production loyalty, wallet, order, or customer data.

The first slice includes:
- Club overview with current tier, verified rolling-365-day net realized profit, and progress to the next tier.
- Tier ladder showing only approved thresholds; unapproved upper tiers may appear as visual placeholders without numeric thresholds or reward promises.
- Points summary with available points and, only when applicable, a separately labeled points-recovery-due amount.
- Append-only points activity history with event date, event type, signed points, and a concise explanation.
- Clear empty, loading, unavailable, and error states.

The first slice excludes:
- Coupon conversion, coupon issuance, coupon redemption, and checkout discounts.
- Any expiry countdown or expiry warning until an expiry policy is approved.
- Downgrade grace-period messaging until that policy is approved.
- Unapproved tier privileges or monetary benefits beyond the agreed reward-rate schedule.
- Refund initiation, refund approval, balance adjustment, points adjustment, or support waiver actions.
- Any change to checkout, wallet, supplier, pricing, or fulfillment.

## 2. Information architecture

### A. Club overview
1. Header: BARAN CLUB identity and a short explanatory subtitle.
2. Current tier card: tier name, badge, reward rate, and the qualifying rolling-365-day net profit.
3. Next-tier progress: current qualifying profit, next threshold, remaining amount, and a progress indicator. Bronze should show progress toward Silver; Diamond VIP should show a completed top-tier state without inventing a next tier.
4. Tier ladder: Bronze, Silver, Gold, Platinum, Diamond VIP; each row displays threshold and reward rate.
5. Points summary: spendable points. If a recovery due exists, display it separately and explain that future earned points offset it before becoming spendable.
6. Recent activity preview with a link to the full history.

### B. Points activity
Each row must show:
- Date/time in the user's locale.
- Event label: earned, spent (only if redemption is later approved), reversal, or recovery offset.
- Signed points amount.
- Status and short reason.
- Related order reference only if the customer is authorized to see it.

Never display internal supplier names, supplier costs, internal profit, fraud signals, or staff-only notes.

### C. Tier details
Explain in plain Arabic:
- Qualification uses verified net realized profit from automatic-store purchases over the last 365 days, normalized through a trusted, auditable historical FX snapshot when source profit is denominated in USD.
- Point-award rules and reward rates are not approved; do not promise or calculate customer rewards.
- Verified losses reduce tier qualification.
- No tier-based reward rate is currently approved.
- BARO manual products are excluded.

Do not imply that tier is based on customer spending or wallet deposits.

## 3. Data contract

The eventual read model should expose only customer-safe, server-calculated fields:
- `tier_code`, `tier_label`
- `qualifying_profit_syp`, `window_start`, `window_end`
- `next_tier_code`, `next_tier_threshold_syp`, `remaining_profit_syp`
- `spendable_points`, `points_recovery_due`
- A paginated activity list with `event_id`, `occurred_at`, `event_type`, `points_delta`, `display_reason`, and an optional authorized customer-visible order reference.

The client must not calculate tier, profit, point awards, reversals, or recovery offsets. It renders server-authoritative values only. Monetary values must use explicit currency labels; never infer currency from locale formatting.

## 4. UX and visual requirements

- Arabic RTL first, mobile-first, and consistent with BARAN's purple/black premium identity.
- Strong visual hierarchy; no dense tables on narrow screens.
- Use cards for tier and points summaries, with readable spacing and clear labels.
- Progress must include a text equivalent; color alone cannot communicate tier/status.
- Support keyboard navigation, visible focus, screen-reader labels, and adequate tap targets.
- Avoid celebratory animation for pending or unverified events.
- Use concise Arabic microcopy and do not expose implementation terminology such as ledger, idempotency key, or RPC to customers.

## 5. Required UI states

- Loading: stable skeletons; no false zero balances.
- Empty history: explain that no confirmed points activity exists yet.
- Unavailable: explain that club information is temporarily unavailable; do not show stale values as current without a timestamp.
- Partial data: hide unavailable fields and show a clear partial-data notice; never substitute zero.
- Points recovery due: show available points and due separately, explain future-offset behavior, and disable only points redemption if/when redemption exists. Normal purchases and wallet use remain unaffected.
- Top tier: show Diamond VIP as the highest tier without a fabricated next target.

## 6. Safety and acceptance criteria

- Prototype uses fixture data only and carries a visible non-production label.
- No production database reads or writes are introduced by this UI slice.
- No checkout, wallet, order, supplier, price, or fulfillment files are modified.
- No coupon or redemption action is exposed.
- No client-side calculation can create or mutate points.
- All five tiers render correctly at 360px, 390px, tablet, and desktop widths.
- RTL layout, keyboard focus, contrast, empty/loading/error states, and accessibility are tested.
- Screenshots and tests prove the customer-facing slice only; they do not count as authenticated production acceptance.

## 7. Release gates

This UI contract may be implemented and tested in the existing Draft PR with fixture data. A later production integration requires, at minimum:
1. Owner approval of every unresolved policy listed in `POLICY-DECISIONS-AND-OPEN-GATES.md`.
2. A reviewed server-side customer-safe read model and authorization policy.
3. An immutable policy-version strategy and audit trail.
4. A separate review of refund and supplier-cost recovery evidence before any reversal capability.
5. Coupon lifecycle and atomic checkout integration approval before any redemption UI is enabled.
6. Full regression, syntax, real mobile browser smoke, security, and release-gate checks.

Until those gates are met, this remains a non-production prototype.


## Current policy correction — 2026-12-24

This section supersedes earlier UX language in this file. The only approved numeric tier threshold is Silver at **10,000 new SYP**. Bronze is the starting tier. Gold, Platinum, and Diamond VIP thresholds are not approved. Reward rates, point conversion, coupons, and redemption are not approved; do not display a rate, monetary benefit, or spendability promise. Any fixture points must be visibly marked as sample data. The customer-safe read model uses SYP qualification fields, not USD threshold fields. For USD-source profit events, historical FX provenance is mandatory; the rate-selection and rounding policy remain open and must not be invented by the UI.


## Launch-date behavior — owner-confirmed 2026-12-24

BARAN CLUB starts counting only from its actual server-recorded production activation/launch timestamp. Pre-launch orders and customer activity are not backfilled into the new club's qualifying profit or points history. Points earning begins prospectively at launch only, and only after the earning policy and backend verification gates are separately approved. The UI must not imply that historical purchases earned points. If the effective launch timestamp is unavailable or unverified, show an unavailable state rather than estimating it. This UX decision does not authorize production activation or any points award.


## Owner-approved five-tier thresholds — 2026-12-25 (supersedes prior upper-tier statements)

The owner approved the complete internal tier ladder: Bronze is the starting tier; Silver 10,000; Gold 25,000; Platinum 50,000; Diamond VIP 100,000 new SYP. These are internal qualification thresholds based on signed, verified net realized profit over a rolling 365-day window beginning no earlier than activation. Verified losses reduce the total. This decision supersedes earlier statements in this document that upper-tier thresholds were unset or unapproved.

**Customer privacy:** Never expose any threshold amount, BARAN profit, supplier cost, direct cost, or margin in customer-facing UI or copy. Customer messaging may refer only to qualifying activity and membership levels; do not show financial amounts or financial progress bars. Thresholds belong in the internal policy engine and authorized admin views only.

This policy approval does not activate the club or authorize points, coupons, discounts, reward rates, production writes, migrations, function deployments, or changes to checkout, wallet, orders, pricing, or suppliers. Canonical decision file: prototypes/baran-club/OWNER-APPROVED-TIER-THRESHOLDS-2026-12-25.md.
