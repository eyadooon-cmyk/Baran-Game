# BARAN CLUB — QA matrix and release gates

Status: visual prototype plus isolated earning, tier-aware calculation, coupon lifecycle, and checkout-contract test drafts. The visual prototype is not connected to customer accounts. Current PR-head disposable PostgreSQL validation passed. The checkout test is an isolated contract model, not integration with the live production checkout RPC. Reversal balance projection, production coupon checkout integration, customer tier reads/expiry refresh, and completed-order refund/debt behavior remain unimplemented.

## A. Current environment checks (2026-12-18; latest PR-head verification)

- Production project `Baran-Game` and the existing isolated project `Baran-Restore-Test` were previously reported ACTIVE_HEALTHY by project metadata. The earlier read-only SQL connection to `Baran-Restore-Test` timed out twice; CI success below uses disposable PostgreSQL 17 and does not prove that Supabase test-project SQL connectivity is available.
- No new Supabase branch was created because development branches can incur hourly compute charges.
- PR #775 remains open, Draft, and unmerged.
- On PR HEAD `779005d71972b2941bba51c03b30aafe1f3b8d35`, all 9 distinct check categories completed successfully: Cloudflare Pages, full regression/syntax, real mobile browser smoke, Master Engineering Control, CodeQL, JavaScript/TypeScript analysis, reward-calculation unit tests, PostgreSQL ledger guards, and disposable PostgreSQL live-cost checkout tests. The PostgreSQL ledger-guards workflow also runs the BARAN CLUB isolated PostgreSQL integration scripts listed below.
- Mobile coverage: all 24 admin panels passed isolated Chromium DOM/mobile inspection and screenshot comparison against the successful main baseline; public storefront mobile smoke and responsive/accessibility audits passed. Authenticated live-admin acceptance was explicitly skipped because no protected admin session was configured. Do not claim authenticated-admin coverage.
- No production or Supabase test-project schema/data was modified by these CI checks. The PostgreSQL integration runs use disposable CI containers.

## B. Visual/mobile acceptance (prototype only)

Test on a real Android Chrome device at narrow mobile width and at 200% text zoom:
- RTL direction is consistent on every view.
- Bottom navigation switches exactly one view and marks the active item.
- Header and bottom navigation do not cover content or device safe areas.
- No horizontal overflow, clipped labels, overlapping cards, or unreadable small text.
- Each view has a clear page title and a visible demo-only disclaimer.
- Buttons have keyboard focus styles and meaningful accessible names.
- Reduced-motion preference disables smooth scrolling.
- Refreshing the page returns to a safe default view; no state is implied to be persisted.
- Verify all four views: home, rewards, tiers, history.
- Verify the rewards terms action clearly says no points are deducted and no coupon is issued.

The current prototype is a static mock with hard-coded sample values. It must not be presented as a connected customer account or as proof of the final production design.

## C. Financial correctness tests (earning path tested; remaining cases are future implementation)

| Case | Expected result |
|---|---|
| Any completed profitable BARAN automatic-store order (any category) | One earning event, exact fractional points |
| Newly introduced/unrecognized category | Included automatically; category metadata is not an eligibility gate |
| Product created manually after launch | Included automatically when verified order economics/fulfillment pass |
| Product imported by supplier catalog sync | Same eligibility as manually created product |
| Product from a newly added supplier | Same eligibility; supplier identity is not a gate |
| Same order processed repeatedly | Same event returned; no duplicate credit |
| Category allowlist/denylist or hard-coded product exclusion introduced | Test must fail; no taxonomy-based exclusions are allowed |
| Missing fulfillment | No award; explicit rejection reason |
| Supplier status not completed | No award |
| Dispatch not succeeded | No award |
| Refund not settled / refund flag present | No award until refund policy explicitly resolves it |
| Missing/zero/negative supplier cost | No award |
| Unknown non-USD currency or missing recorded rate | No award; no guessed conversion |
| Sale equals cost | Zero points |
| Sale below cost | Zero points |
| New, missing, or unrecognized category | Included automatically when verified order economics/fulfillment pass |
| Tiny profit with fractional points | Fraction retained in numeric ledger/account |
| Full refund after earning | No automatic reversal until an authoritative completed-order refund record and approved recovery rule exist |
| Partial refund | Blocked until authoritative refunded sale and supplier-cost recovery allocation exist; never guess a proportion |
| Redemption with insufficient points | Reject without writes |
| Two concurrent redemptions | Cannot overspend; at most one successful reservation |
| Replayed redemption request | Return original coupon; no second deduction |
| Coupon expired or reserved by another order | Reject |
| Coupon applied to order with non-positive post-discount profit | Reject |
| Customer A requests customer B data | Denied |
| Client tries to write account/ledger/coupon | Denied |

## D. Data integrity assertions

- Exactly one earning event per eligible source order and policy version.
- Every reversal points to an existing original earning event and is itself unique/idempotent.
- Account available points equal the sum of ledger deltas, subject to explicit holds/reservations; reconcile on every test run.
- Lifetime earned is gross earned, not current available balance.
- Rolling 365-day realized profit is computed independently of point balance and redemption; the order's pre-award tier determines its reward rate.
- Every event records policy version and auditable source.
- No binary floating-point types for point or monetary accounting.
- No direct table exposure or client-side write grants.

## E. Regression protection

Before any production rollout, run the repository's required checks plus:
- Existing full regression suite.
- Syntax/lint/type checks for changed files.
- Real mobile browser smoke test.
- Purchase and checkout regression.
- Wallet and payment regression.
- Supplier fulfillment and retry regression.
- Free Fire and PUBG delivery regression.
- FX/pricing regression.
- Existing legacy loyalty/BARO isolation regression.
- RLS and authorization tests.
- Database migration drift review.

## F. Activation sequence

1. Confirm isolated test project SQL connectivity and migration baseline.
2. Run only the v2 schema migration in the isolated project.
3. Validate constraints, indexes, RLS, and service-only write boundary.
4. Extend the isolated implementation for reversal balance projection, redemption, coupon settlement, and refund/debt behavior; wire a read-only tier refresh path and scheduled expiry refresh before customer display.
5. Compare dry-run earning results to independent fixtures, including Rahaf's 51-point arithmetic fixture; do not credit her in production during this stage.
6. Run concurrent redemption, coupon lifecycle, full/partial refund, and reconciliation tests.
7. Run all regression checks and mobile browser smoke, including authenticated-admin coverage when a protected test session is available.
8. Enable read-only customer preview only after the remaining implementation and security gates pass.
9. Obtain explicit activation authorization before any production migration, backfill, points award, coupon issuance, or notification.

## G. Stop conditions

Stop and do not proceed if:
- Isolated database cannot be reached or its migration baseline is uncertain.
- Any test can mint duplicate points or overspend.
- Supplier cost conversion is ambiguous.
- Refund reversal can create an unapproved negative balance.
- Customer isolation/RLS is not proven.
- Any unrelated purchase, wallet, supplier, pricing, Free Fire, PUBG, or BARO test regresses.
- Required CI or mobile smoke evidence is missing.


## H. Latest verification boundary and next implementation gate (2026-12-18)

The successful checks above validate the isolated earning/ledger model, coupon state-machine reference RPCs, source-level checkout/settlement contracts, and existing purchase regression suites. They do **not** prove that a BARAN CLUB coupon can discount a real checkout.

The current production HomsCard selected-order checkout still has no coupon parameter, discount snapshot, or discounted wallet-debit logic. The isolated `reserve_coupon` reference RPC expects an already-created order, so it is not yet atomic with production order creation and wallet debit. Coupon redemption in the reference model is not wired into the production settlement finalizer.

Required next isolated-only work:
1. Build a disposable PostgreSQL fixture that models the actual checkout transaction boundary: order snapshot, wallet lock/debit, `order_payment`, fulfillment, and supplier-attempt creation.
2. Add a proposed discounted checkout contract that reserves the coupon and snapshots list amount, discount amount, and net paid amount in the same transaction as order creation and wallet debit.
3. Exercise duplicate checkout replay, concurrent use of one coupon, insufficient wallet balance, rollback at every failure point, unknown supplier result, verified supplier failure/full refund, and successful finalization/replay.
4. Assert exactly one wallet debit, one reservation, and one redemption/release event; assert the wallet debit and `order_payment` equal net paid amount, and post-discount realized profit remains positive.
5. Keep the fixture and proposed SQL isolated under `prototypes/` and `tests/`. Do not modify production checkout/finalizer migrations or any Supabase project as part of this stage.

Separate unresolved gates remain: reversal of points after completed-order refunds, point redemption/issuance, a customer-facing tier read/expiry-refresh path, current PR-head PostgreSQL validation of tier-aware SQL, and a verified authenticated-admin mobile acceptance session. No points have been awarded to customers; Rahaf's historical 51-point figure remains a calculation fixture only.


## Universal product coverage gate (mandatory)

- BARAN CLUB covers every product sold through the automatic BARAN store, including all current and future categories, all suppliers, catalog-synced products, manually created products, and products added after BARAN CLUB launches.
- Category and supplier are reporting dimensions only. Neither may be used as an earning, tier-spend, or coupon-redemption allowlist/denylist.
- Tests must include an unknown category value and a product created after the loyalty policy version was published. Both must be covered without policy edits.
- Only order lifecycle and verified economics can prevent earning: not completed, fulfillment not succeeded, unresolved/settled refund state, missing verified supplier cost/FX, or non-positive realized profit.
- BARO manual orders remain outside scope; this does not exclude any automatic BARAN-store product.


## Owner-confirmed five-tier QA additions — 2026-12-18

- Exact tier boundaries: $0 Bronze, $100 Silver, $300 Gold, $750 Platinum, $1,500 Diamond VIP; thresholds are inclusive and based on rolling 365-day verified realized profit.
- Reward-rate mapping: 2.0%, 2.1%, 2.2%, 2.3%, 2.4% respectively, applied using the tier before the current order's award.
- Rolling-window cutoff, future-dated event rejection, tier boundary transitions, and next-order application of the newly reached tier must be covered. Reversal effects on qualifying profit remain blocked until an authoritative refund/cost-recovery event exists.
- Points expiry and downgrade grace are not approved; do not write tests that imply either policy has been selected.
- Tier-aware SQL reads tier rates from the immutable policy version and records the tier/rate snapshot; the current PR-head disposable PostgreSQL integration run passed.


## I. Repository-wide engineering findings from read-only CI reports (2026-12-18)

These are pre-existing repository integrity/maintainability findings, not BARAN CLUB changes and not proof of a defect in the club prototype. They must be handled as separate engineering work, with no automatic cleanup:

1. **Migration version collisions — release blocker for migration work.** The read-only inventory found 5 duplicate migration version prefixes across 123 migration files:
   - `20261117210000`: BARO player-ID/status notifications and customer account controls.
   - `20261127000100`: HomsCard automatic game cost mappings and variable order lifecycle.
   - `20261127000200`: HomsCard fixed order lifecycle and new SYP currency/HomsCard prices.
   - `20261202100000`: telecom product category and HomsCard catalog purchase controls.
   - `20261202120000`: manager-selected storefront categories and retirement of legacy supplier adapters.
   Do not rename or reorder any migration that may already have been applied. Reconcile against authoritative production migration history first, then prepare a reviewed compatibility plan.

2. **Production schema provenance is incomplete in the archived migration ledger.** The index lists 73 expected current public tables, but 18 have no literal `CREATE TABLE` in the scanned archive. Nine are classified as altered without a matching literal create; nine are mention-only. The second-pass scanner found references inside helper/dynamic/function text, but explicitly treats each hit as a lead, not proof of object creation. This archive is not a bootstrap schema and must never be used for `db push`, restore, migration repair, or production DDL.

3. **Large storefront entrypoint — maintainability risk, not an instruction to refactor now.** `index.html` is 848,077 bytes and contains 56 inline style blocks and 11 inline scripts. Extract only bounded responsibilities after dependency mapping and regression coverage; no mass split or broad rewrite.

4. **Visual baseline gap.** The inventory found no committed screenshot baselines under `tests/e2e`. Current CI screenshot comparisons use the available successful main baseline artifact; a durable reviewed baseline strategy still needs to be established before strict pixel-diff blocking is enabled.

5. **Safety boundary.** These findings were generated by read-only scans. No source files, production data, secrets, deployment settings, Supabase projects, or migration history were changed to produce them. Resolve each item in its own reviewed workstream; do not bundle unrelated migration or storefront refactoring into BARAN CLUB.

The current PR-head checks validate the isolated club SQL contracts and regression suite. They do not close these repository-wide migration-provenance findings, authenticate the live admin session, or make production coupon checkout available.

## J. Final browser and release-gate evidence for commit `53e9a54406961a8017886169194a4a09ddda73f6` (2026-12-18)

All seven required GitHub check categories completed successfully on this exact PR head:

- Cloudflare Pages preview deployment.
- Master Engineering Control.
- Full regression and syntax checks.
- Real mobile browser smoke test.
- Reward-calculation tests.
- Disposable PostgreSQL live-cost checkout contract tests.
- PostgreSQL ledger guards.

### Browser evidence

- The isolated Chromium inspection covered all 24 expected admin panels. It found zero horizontal overflow, zero undersized tap targets under the configured 24px threshold, zero broken images, zero clipped elements, and zero axe accessibility violations in the static DOM inspection.
- Pixel comparison covered 24/24 admin screenshots against successful main baseline commit `54c29cdd6269df6ff5f602da374c47f4e2c2ea56`: zero changed pixels, zero changed screenshots, no missing screenshots, no dimension changes, and no comparison errors. This means the PR made no unintended visual changes to these admin panels; it is not evidence that every admin interaction was exercised.
- Public storefront mobile audit at 390×844 returned HTTP 200, no horizontal overflow, 31 visible interactive controls, zero controls below 24px, zero broken images, zero axe violations, zero page errors, and no failed local assets. LCP was 312ms and CLS 0.0307 in this CI run.
- Public storefront desktop audit at 1440×900 returned HTTP 200, no horizontal overflow, zero broken images, zero axe violations, zero page errors, and no failed local assets. LCP was 428ms and CLS 0.0109 in this CI run.
- The mobile drawer keyboard audit passed: inert state before open, close-button focus, Escape close, focus return to toggle, focus trap, and zero critical/serious focus violations.
- Browser performance budgets remain report-only. The mobile run transferred approximately 1.20 MB total, with `assets/baran-logo-original.png` accounting for approximately 930 KB. This is a separate optimization opportunity; it is not a release failure and was not changed in this stability-focused PR.

### Explicit coverage limits

- Protected live-admin acceptance was skipped because no protected admin session was configured. The 24-panel result is isolated static-DOM/mobile coverage, not an authenticated live-admin session test.
- The visual diff is review evidence, not a strict blocking pixel baseline.
- The live-cost checkout test remains a disposable contract reproduction, not execution of the deployed production RPC body. No real purchase, wallet debit, supplier API call, or production mutation was performed.
- The PR remains Draft and must not be merged or promoted to production without explicit owner approval.