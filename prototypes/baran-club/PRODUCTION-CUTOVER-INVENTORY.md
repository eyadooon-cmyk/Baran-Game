# BARAN CLUB Replacement: Production Cutover Inventory

**Read-only inventory date:** 2026-12-19
**Direction:** replace the old lifetime-points loyalty program with BARAN CLUB. Do not run both as permanent programs.
**No production changes were made.**

## Additional production findings

- The legacy trigger `public.orders.baran_award_order_loyalty_points` exists but its PostgreSQL trigger state is `D` (disabled) at inspection time. It is an AFTER UPDATE OF status trigger for transition to `completed`.
- Do not assume it is actively awarding points. Keep it disabled during design and verify its state again immediately before any cutover.
- Aggregate legacy loyalty balances are zero: 7 account rows, total `points_balance = 0`, total `lifetime_earned = 0`; `loyalty_transactions` has 0 rows.
- The legacy customer/admin frontend still contains reads from `customer_loyalty`, `loyalty_transactions`, and `loyalty_tiers`; the replacement must cover these customer/admin presentation surfaces rather than only adding new SQL tables.
- Legacy coupon redemption was previously paused by revoking execute on `redeem_loyalty_coupon()` from PUBLIC/anon/authenticated. Do not reactivate it as part of BARAN CLUB.
- `store_coupons` is a separate store promotion coupon system. It is not the same as the legacy loyalty coupon ledger and must not be deleted or disabled by the loyalty replacement.

## Replacement workstreams

### A. Customer experience
- Replace old lifetime-points display, old tier ladder, old multiplier copy, old points history, and old coupon redemption entry point with BARAN CLUB views.
- Show the new 365-day realized-profit qualification and approved tier/reward rate.
- Clearly show that redemption is unavailable until coupon value, conversion, limits, and checkout atomicity are approved and implemented.
- No fake balances, fabricated activity, or claims of live membership before server integration.

### B. Admin experience
- Replace old lifetime-tier and multiplier controls with BARAN CLUB policy/version visibility.
- Provide read-only member snapshots, signed profit ledger, points ledger, recovery-due balance, refund impact preview, and audit/release status.
- Keep financial approval, customer balance adjustment, coupon issuance, and redemption outside this read-only prototype until a separately reviewed authorization design exists.

### C. Database and server operations
- Implement BARAN CLUB authoritative event tables and service-role-only earn/reversal operations only after schema/provenance review.
- Keep old legacy tables read-only during initial cutover for audit; do not drop them in the first release.
- Verify old trigger remains disabled and legacy redemption remains revoked.
- Ensure exactly one award path: BARAN CLUB only after it is ready; never enable legacy and new award paths together.
- Add a post-deploy verification query for trigger state, function grants, RLS, and one-award idempotency.

### D. Release sequence
1. Finish BARAN CLUB policy and redemption decisions.
2. Finish production-shaped schema/RPC implementation and disposable PostgreSQL integration tests.
3. Replace customer/admin frontend references in a dedicated branch and prove there are no active legacy UI calls on the new experience.
4. Verify current legacy trigger is disabled and legacy redemption remains revoked.
5. Deploy new schema/RPCs behind a server-side feature gate; no customer-visible activation yet.
6. Verify ledger provenance and server-side award behavior against synthetic/staging data.
7. Switch the customer/admin experience to BARAN CLUB and activate one award path only after owner approval.
8. Keep legacy tables as read-only audit evidence; later deletion requires a separate retention/backup review.

## Explicit non-actions

- No trigger was enabled or disabled.
- No function grants were changed.
- No production tables, rows, coupons, wallets, orders, or balances were changed.
- No cron or scheduled job was activated.
- No store promotion coupons were modified.
- PR #775 remains Draft and unmerged.
