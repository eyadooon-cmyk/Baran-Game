# BARAN CLUB — Points Engine Readiness Review

**Status:** isolated engineering review on the Draft PR branch. This document is not a production approval, policy approval, migration, or release authorization.

## Scope reviewed

- `prototypes/baran-club/reward-calculation.js`
- `prototypes/baran-club/sql/001_isolated_schema_draft.sql`
- Customer prototype and `CUSTOMER-EXPERIENCE-CONTRACT.md`
- Reward-calculation tests, ledger guards, recovery-due award integration, customer activity read integration, and the completed-refund blockers.

## Confirmed engineering behavior in the isolated draft

1. An earning requires a completed order, completed supplier status, successful dispatch, no unresolved refund, and a positive verified supplier cost.
2. USD supplier cost is used directly. SYP supplier cost is converted using the exchange-rate snapshot stored with fulfillment; missing or non-positive FX is rejected.
3. The tier-specific reward rate is read from the immutable policy version and snapshotted from the member's pre-order rolling-365-day tier.
4. Only positive realized profit earns points. Verified zero-profit and loss events are still recorded separately so losses reduce rolling tier qualification.
5. The ledger is append-only, duplicate order earnings are rejected/idempotent, and client roles cannot invoke the server-only award function.
6. Future positive earnings offset an existing recovery-due balance before any remainder becomes spendable. The disposable PostgreSQL test verifies partial and final settlement, replay idempotency, customer-visible due separation, and the redemption guard.
7. Customer membership and activity reads derive identity from `auth.uid()`; the activity read is paginated and excludes internal supplier/order metadata.
8. The customer prototype is explicitly fixture-only, makes no external requests, and exposes no live coupon redemption action.

## Confirmed gaps — points

### A. Authoritative refund correction is still missing

The draft has a recovery-due settlement path, but no authoritative completed/partial-refund workflow creates a reversal or due event from settled customer-refund evidence and independently verified supplier-cost recovery. The existing production refund path reviewed is failed-supplier-only and does not support completed-order refunds. Do not create recovery due from an admin click, a pending refund, or an assumed supplier credit.

Before implementing this capability, design a separate append-only refund-event ledger with provider settlement references, per-event idempotency, cumulative refund bounds, exact payment/order linkage, and independently evidenced supplier recovery. Keep the existing one-refund-per-order protection unchanged until a separately reviewed migration is approved.

### B. Customer points UI is still static fixture data

The four customer views contain hardcoded demo values. They are not connected to the membership/activity read functions or real customer accounts. This is intentional for the current prototype. The next safe UI step is to finish the read-only customer experience using fixture contracts and explicit loading, empty, unavailable, and partial-data states; live Supabase integration remains a separate approval gate.

### C. Owner policy decisions remain open

Do not invent defaults for points expiry, tier downgrade grace, refund correction evidence, coupon conversion, minimum redemption, discount caps, coupon expiry/restoration, stacking, or customer notifications. The 1,000-points-per-$1 value remains a simulation assumption only, not a customer promise.

## Next isolated engineering sequence

1. Finish the read-only points summary and activity UI states against fixture contracts only; ensure available points and recovery due are always separate.
2. Add/retain acceptance tests for loading, empty history, unavailable data, partial data, and recovery-due messaging; ensure no false zero is shown when data is unavailable.
3. Keep refund reversal blocked until authoritative refund and supplier-recovery evidence is designed and tested independently.
4. Re-run all relevant unit, disposable PostgreSQL, browser, security, and regression gates on the final PR head.
5. Review the unresolved owner policy decisions separately. No production migration, cron, RPC, points award, redemption, or cutover is authorized by this review.

## Release boundary

- PR #775 remains Draft and unmerged.
- No production database read/write, migration, cron, or RPC activation.
- No customer points are awarded or redeemed.
- No checkout, wallet, order, supplier, pricing, balance, or fulfillment path is changed.
