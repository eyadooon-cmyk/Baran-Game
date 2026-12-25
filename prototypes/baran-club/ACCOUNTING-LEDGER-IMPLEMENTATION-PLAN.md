# BARAN CLUB — isolated accounting-ledger implementation plan

**Status:** design baseline. The tiers-only phase-one production candidate is now under review in PR #900 and is stored at supabase/migration-recovery/candidates/20261225165317_baran_club_tier_profit_ledger_phase1.sql. It has not been applied to production. Points, rewards, and historical backfill remain unauthorized.

## 1. Non-negotiable separation

The implementation must use three independent append-only domains:

1. **Membership-profit ledger** — signed, verified net realized profit events used only for rolling 365-day tier qualification.
2. **Points ledger** — points earned, reversed, placed into recovery due, settled against future earnings, and (only after separate approval) redeemed. No points rate or award formula is currently approved, so no earning amount may be calculated or written.
3. **Redemption/liability ledger** — future coupon or redemption obligations. This remains out of scope and disabled until conversion, margin limits, checkout atomicity, and refund restoration are separately approved.

A profit event is not a points event. A tier change is not a points award. A customer wallet transaction is not a points ledger entry.

## 2. Membership-profit event contract

Each immutable event should include:
- unique event UUID and deterministic idempotency key;
- BARAN order ID and customer ID;
- event kind: initial realization or separately verified signed correction;
- signed normalized profit amount in **SYP**, the BARAN customer-pricing and BARAN CLUB accounting currency, using exact decimal/numeric arithmetic;
- order-linked direct related costs with source transaction IDs and currency/FX provenance. Current owner-confirmed policy (2026-12-25): there are no additional direct order costs at present beyond the verified supplier cost already captured in the order finance snapshot. Therefore direct costs are currently not applicable (zero) for the existing automatic-store order flow; do not invent or allocate general overhead to an order. If a new direct fee/cost is introduced later, it must be linked and verified before qualification.
- original sale amount in SYP and original payment transaction ID; retain other currency snapshots only as reconciliation/audit evidence;
- original supplier cost amount/currency and fulfillment record ID;
- the persisted order-time SYP supplier-cost snapshot from `admin_finance_entries` as the accounting input. When supplier source cost is USD, retain the original USD fulfillment cost and order-time FX rate as audit provenance and require the SYP finance cost snapshot to reconcile to them. Never use today's FX rate to recalculate a past order;
- product identity resolved from the order, with no category allowlist;
- activation timestamp and club/pause eligibility decision captured at event time;
- accounting policy version, calculation version, evidence references/digests, actor/source, and recorded timestamp.

Uniqueness: at most one initial realization event per order and policy version. Corrections are separate append-only events with unique source-evidence identity and stable idempotency keys. Replaying the same key and payload returns the prior result; the same key with changed payload is rejected.

Only automatic-store orders are in scope. Every current and future product category and supplier inherits eligibility automatically. Product identity must resolve, but category labels must never be used as an allowlist or exclusion switch. Non-automatic/manual flows are outside this store-order pipeline.

## 3. Qualification gate

An initial membership-profit event is eligible only when all are verified:
- immutable server-side club activation timestamp exists and order completion is at/after activation;
- whole-club pause is off at the eligible event timestamp;
- order is completed and fulfillment dispatch is terminal succeeded;
- exactly one original customer payment matches order, user, currency, and amount;
- supplier cost snapshot is positive and attributable to that exact fulfillment;
- for USD supplier cost, the order's immutable `supplier_cost_exchange_rate_snapshot`, `supplier_cost_fx_source_a_id`, `supplier_cost_fx_source_b_id`, and `supplier_cost_fx_captured_at` resolve to the exact Liraty/LiraScope `fx_rate_snapshots` rows from the same capture batch; validate provider, Damascus/USD identity, source freshness at capture, and the two-source average. The fulfillment FX must equal the order snapshot. Never infer provenance from the numeric rate or use current/nearest FX. Pre-migration orders missing these fields remain `legacy_unverified`;
- refund/reversal evidence is complete, explicit, and consistent;
- resulting signed realized profit is calculated under a versioned, approved accounting/rounding policy. Under the current direct-cost policy, profit is SYP sale snapshot minus SYP supplier-cost snapshot, with no additional direct-cost deduction unless a new verified order-linked cost is introduced.

Any missing or ambiguous evidence is quarantined with a reason; it must not create a zero-profit or points event. SYP is the canonical accounting currency. The SYP sale and supplier-cost values already persisted in `admin_finance_entries` are the calculation inputs; USD supplier cost remains original source/audit evidence only. For USD supplier costs, the SYP cost snapshot must reconcile to the immutable fulfillment USD cost and its order-time FX snapshot; for SYP supplier costs, it must reconcile directly to the fulfillment SYP cost. The inspected 13 completed orders have paired USD/SYP snapshots and all values reconcile. The owner confirmed on 2026-12-25 that there are currently no additional direct costs beyond supplier cost. Treat direct costs as not applicable for the current automatic-store flow; do not allocate the unlinked general USD expense to individual orders. Reopen this gate only if a new order-attributable fee/cost is introduced.

## 4. Pause and launch semantics

- Pre-activation orders are permanently excluded; no backfill.
- Whole-club pause excludes both membership profit and points events during the interval permanently.
- Points-only pause does not stop membership-profit qualification, but points are not accrued during that interval and are never backfilled.
- Reactivation resumes prospectively; prior history and balances remain unchanged.
- Pause transitions are server-authorized, timestamped, and audited. They do not affect store, catalog, pricing, checkout, orders, wallet, fulfillment, or supplier processing.

## 5. Points ledger contract — no award until policy approval

When and only when a separate numeric award policy is approved, a points event must reference the exact qualifying profit event and immutable policy version. Preserve fractional points with exact numeric arithmetic. Enforce one award per eligible order, idempotency, append-only history, and row-level serialization.

A reversal must reference the original earning, be append-only and idempotent, and never exceed original points after prior reversals. Available points must never become negative. If previously spent points exceed remaining available points, record the exact shortfall as recovery due; do not debit the customer's wallet. Future earnings settle recovery due before becoming spendable. No redemption or coupon issuance is part of this plan.

## 6. Rolling tier projection

Tier is derived from signed verified membership-profit events in the rolling 365-day window, beginning no earlier than club activation. Verified losses reduce the total. The only approved numeric threshold is Silver at 10,000 new SYP; Bronze is the starting tier. Higher thresholds remain unset.

The projection must be recomputable from the append-only profit ledger and one authoritative policy version. Corrections append signed deltas and trigger recalculation; they never rewrite prior events. Do not claim automatic expiry/downgrade until a server-side refresh/read path is implemented and tested.

## 7. Atomic correction workflow

A future server-only correction operation must:
1. validate authoritative refund/cost-correction evidence and unique event identity;
2. lock the order and original profit/earning events in a stable lock order;
3. compute cumulative corrected economics from independently verified customer refunds and supplier credits/cost changes;
4. append the signed profit correction;
5. calculate any permitted points reversal using the original earning policy snapshot;
6. reverse available points or append recovery due for the exact shortfall;
7. refresh the rolling tier projection;
8. commit all writes atomically, or roll back all of them.

Do not reuse the existing failed-supplier full-wallet-refund routine as a completed-order correction path. Do not weaken the existing one-refund-per-order uniqueness guard.

## 8. Required disposable-PostgreSQL tests

- duplicate initial completion event and replay with changed payload;
- universal product coverage, including a previously unseen category and supplier;
- pre-launch and whole-club-pause exclusion with no backfill;
- points-only pause continues tier qualification but awards nothing;
- exact order-time FX snapshot/source-ID mismatch or missing provenance quarantines the order; modern orders must resolve the two persisted source IDs, while pre-migration rows remain legacy-unverified;
- mismatched/duplicate/missing payment evidence;
- pending, ambiguous, or duplicate refund evidence;
- zero/negative profit and signed loss reducing rolling tier total;
- partial correction races, cumulative refund bounds, and reversal cap;
- already-spent points create recovery due without negative available balance;
- failure injection between each ledger/projection write rolls back atomically;
- original failed-supplier refund behavior and its uniqueness constraint remain unchanged;
- no client role can insert or mutate any ledger or evidence record.

## 9. Current release blockers

1. SYP sale/cost finance snapshots must be present exactly once and reconcile to immutable order/fulfillment snapshots; no current-rate recalculation is permitted.
2. The current BARAN refund path is only a full failed-supplier refund, not a general completed-order/partial-refund evidence model.
3. No numeric points award rate/formula is approved.
4. No points conversion, coupon, or redemption policy is approved.
5. Pre-migration orders without immutable order-time supplier-FX source IDs remain legacy-unverified; do not restate them with current FX.
6. The 13-order pre-launch sample is not a sufficient cohort for reward-cost simulation.

**Current decision:** continue isolated design and synthetic tests only. Keep the club and points disabled. No production schema/RPC/function, activation, financial write, supplier call, or customer-facing reward promise.


## Production finance evidence note (read-only, 2026-12-24)
- The 13 completed orders each have one USD and one SYP `admin_finance_entries` sale row, with the sale amount and corresponding supplier cost snapshot embedded in each row.
- Across all finance entries, there are 7 deposits in SYP, 1 USD expense not linked to an order, and the 26 sale rows (13 USD + 13 SYP).
- No direct-expense row is linked to any of the 13 completed orders. The owner confirmed on 2026-12-25 that there are currently no additional direct order costs beyond supplier cost; the unlinked USD expense remains general overhead and is not allocated.
- The owner-confirmed current policy treats additional direct costs as not applicable for the existing automatic-store flow. Reopen this only if a new order-attributable fee/cost is introduced; do not allocate general overhead to orders.


## Finance-ledger reconciliation findings (read-only, 2026-12-24)
- All 13 reviewed completed orders have exactly one USD sale entry and exactly one SYP sale entry in `admin_finance_entries`.
- All 13 match the immutable order sale amounts and the supplier-cost amounts in both currencies exactly at the existing precision policy: 0 sale mismatches and 0 cost mismatches.
- The finance table's service-role grants include SELECT and INSERT but not UPDATE or DELETE; anon/authenticated are denied by RLS. No update/delete trigger exists. This supports the ledger as a historical snapshot for normal service paths, but does not make it an immutable cryptographic evidence source against privileged database operators.
- There are zero order-linked expense rows. The one recorded USD expense is unlinked and remains a general expense; no allocation is inferred. The owner confirmed there are currently no additional direct order costs beyond supplier cost, so this absence is governed as not applicable for the current automatic-store flow.


## Supplier submit-event cross-check (read-only, 2026-12-24)
- All 13 reviewed completed orders have exactly one private supplier `order_submit` event.
- Its `details.estimated_cost` is an estimate captured at submission time, not the final posted supplier cost. For all 13 reviewed orders it differs from the later `order_fulfillment.supplier_total_cost` snapshot; currency matches for all 13.
- Therefore the submit-event estimate must never be substituted for final supplier cost or treated as an additional expense/fee. Qualification uses the final fulfillment cost snapshot only.
- The reviewed completed cohort consists of 12 game orders and 1 telecom order; all use `homscard_fixed` catalog group and USD supplier cost. The owner-confirmed no-additional-direct-cost policy applies to the current automatic-store flow, not as a claim about future fee changes.
- The inspected schema exposes no separate fee/commission column in the core order, fulfillment, wallet-transaction, or finance-entry records. This is a bounded schema inspection, not proof that no external payment or operational fees exist.


## Owner accounting-currency decision (2026-12-24)
- BARAN CLUB accounting and tier qualification are denominated in Syrian pounds (SYP), matching customer-facing product prices and embedded product margin.
- Under the current policy, realized order margin is the immutable SYP sale snapshot minus the immutable SYP supplier-cost snapshot. No additional direct costs are deducted unless a new verified order-linked cost is introduced.
- Supplier USD values are retained as source/audit evidence only. The existing SYP finance cost snapshot is the accounting input; it must reconcile to the original supplier cost and order-time FX snapshot. Never use a current FX rate to restate a historical order.
- Points, once a numeric award policy is separately approved, must derive only from positive verified SYP net profit—not order value, order count, or activity. No numeric points rate is approved by this decision.


## Owner-approved five-tier thresholds — 2026-12-25 (supersedes prior upper-tier statements)

The owner approved the complete internal tier ladder: Bronze is the starting tier; Silver 10,000; Gold 25,000; Platinum 50,000; Diamond VIP 100,000 new SYP. These are internal qualification thresholds based on signed, verified net realized profit over a rolling 365-day window beginning no earlier than activation. Verified losses reduce the total. This decision supersedes earlier statements in this document that upper-tier thresholds were unset or unapproved.

**Customer privacy:** Never expose any threshold amount, BARAN profit, supplier cost, direct cost, or margin in customer-facing UI or copy. Customer messaging may refer only to qualifying activity and membership levels; do not show financial amounts or financial progress bars. Thresholds belong in the internal policy engine and authorized admin views only.

This policy approval does not activate the club or authorize points, coupons, discounts, reward rates, production writes, migrations, function deployments, or changes to checkout, wallet, orders, pricing, or suppliers. Canonical decision file: prototypes/baran-club/OWNER-APPROVED-TIER-THRESHOLDS-2026-12-25.md.


## Isolated membership-profit ledger prototype — 2026-12-25

The prototype in `membership-profit-ledger.js` is an in-memory reference model for the initial realization event only. It is not a database ledger and is not production-ready. It deliberately has no Supabase dependency, migration, RPC, trigger, points calculation, coupon, redemption, or correction/refund write path.

- It accepts only automatic-store orders with a resolved product, post-activation completion, successful dispatch, one matching settled SYP payment, exactly one USD and one SYP sale snapshot, and explicit `refund_status=not_required` evidence.
- The USD supplier cost must match the final fulfillment cost; the SYP supplier-cost snapshot must link to the same immutable order-time FX snapshot as the fulfillment and finance row. The two FX source IDs must be distinct, from one batch, one each from Liraty/LiraScope, Damascus/USD, fresh at capture, within 2%, and the captured rate must match their average within the stored six-decimal precision.
- Monetary arithmetic uses decimal strings and integer micro-SYP units (six fractional places). Values with more than six fractional places are rejected; there is no implicit rounding. This is a prototype representation constraint, not a production accounting-rounding approval.
- The deterministic key is order ID plus accounting policy version. Same-key/same-payload replay returns the original event; changed payload is rejected. The evidence digest is retained with the immutable event.
- Only verified, order-linked SYP direct costs are deducted. An empty direct-cost list represents the currently confirmed no-additional-direct-cost policy. General overhead is never allocated.
- Whole-club pause and pre-activation activity are excluded. Points-only pause does not stop tier qualification, but this prototype does not award or model points.
- Refunds, reversals, partial corrections, supplier credits, and ambiguous evidence are not written as events here; they remain quarantined until a separately reviewed atomic correction design and verified evidence workflow exist.
- Tier projection reads the approved five-tier policy and sums signed events in the rolling 365-day window. No customer-facing financial values are produced.

The tests are synthetic fixtures only. They do not prove production schema compatibility or permit any production write. A future database implementation requires independent schema review, a separately approved accounting precision/rounding contract, server-only authorization, append-only enforcement, concurrency/idempotency guarantees, and disposable-PostgreSQL failure-injection tests before any production proposal.


## Disposable PostgreSQL persistence contract — 2026-12-25

The next-stage SQL files under `tests/baran-club/sql/membership-profit-ledger*` are **test fixtures only** and run only against the PostgreSQL 17 service created by GitHub Actions. They are not Supabase migrations and must never be applied to the BARAN production project.

The contract model verifies:
- a separate append-only membership-profit event table with a deterministic idempotency key and a unique initial event per order/policy;
- an order-row lock before idempotency and uniqueness checks, with a concurrent race test proving only one initial event can be appended for the same order/policy;
- fail-closed eligibility gates for automatic-store identity, completion and successful fulfillment, activation boundary, whole-club pause, one matching SYP payment, explicit no-refund evidence, verified supplier-cost FX provenance, verified direct-cost evidence, and matching evidence digest;
- exact six-decimal SYP reconciliation of sale less supplier cost less explicitly linked direct costs, including signed negative profit;
- append-only enforcement against UPDATE and DELETE, same-payload replay, changed-payload rejection, and rolling 365-day tier projection across the owner-approved five tiers;
- no PUBLIC privileges on the isolated schema.

The SQL model receives already-normalized synthetic evidence fixtures. It does **not** connect to Supabase, query production, authorize an application caller, prove source records cryptographically, implement correction/refund workflows, or approve production precision/rounding. The JavaScript verifier remains the richer source-evidence contract, including the two-source order-time FX provenance checks. These two test layers complement each other; neither alone is production-ready.

**Remaining work before any production proposal:** run the complete CI suite; review SQL security and transaction semantics; test all failure paths and concurrent replay; design a separate atomic correction/refund workflow using authoritative refund and supplier-credit evidence; verify schema mappings against a disposable clone; and only then prepare a production migration for explicit owner review. No production migration, write, activation, points, rewards, customer UI, checkout, wallet, pricing, or supplier change is authorized by this test stage.


## Atomic membership-profit corrections — disposable contract only

The follow-on SQL contract in `tests/baran-club/sql/membership-profit-correction.contract.integration.sql` exercises append-only, signed correction events without introducing a points ledger. It is a synthetic PostgreSQL model only.

- Customer refunds are accepted only as final, verified SYP evidence and reduce the original sale. Cumulative verified refunds may never exceed the original SYP sale.
- Supplier credits may be recorded in SYP or USD. USD credits must reconcile to the exact immutable order-time FX snapshot and rate already used for the supplier cost; current FX or a different snapshot is rejected. The cumulative supplier credit may never exceed the original supplier cost.
- New order-attributable direct costs require separately verified SYP evidence and reduce profit. General overhead is not accepted or allocated.
- Each correction uses its own immutable evidence ID, transaction ID, digest, and idempotency key. The same correction replay returns the original event; reused evidence or changed payload is rejected.
- The function locks the order before calculating cumulative corrections, computes the signed delta against the prior realized total, and appends one correction event. Its qualification settlement timestamp remains anchored to the original order completion; the actual correction time is retained separately as the ledger recorded timestamp.
- A post-insert failure injection proves the event insert rolls back atomically. A two-session race proves cumulative refunds cannot exceed the original sale under concurrency.
- Pending/failed/ambiguous evidence, missing initial realization, wrong FX provenance, duplicate evidence, and over-limit refunds are rejected without ledger writes.

The SQL model is deliberately points-free. It does not create, reverse, or redeem points; it does not change customer wallets; and it does not implement a real BARAN refund workflow. Current application refund support is not sufficient to source all completed-order correction evidence. Until a separately reviewed server-side workflow can prove customer refunds and supplier credits, those cases remain quarantined. No production schema, migration, function, trigger, or accounting write is authorized by this test contract.
