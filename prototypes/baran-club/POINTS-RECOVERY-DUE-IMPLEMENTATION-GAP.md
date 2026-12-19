# BARAN CLUB — Recovery Due and Rolling-Tier Engineering Gap

**Status:** Design/QA note only. Not an implementation, migration, production approval, or policy approval.

**Scope:** Isolated BARAN CLUB prototype on `baran-club-visual-prototype`. Production schema, customer balances, wallet, checkout, suppliers, prices, orders, and notifications remain untouched.

## 1. Confirmed gap: points recovery due is not implemented in the SQL draft

The approved conservative design says that when a points reversal is required but the customer has already spent some of the earned points:

- Never allow spendable points to become negative.
- Reverse the points still available.
- Record the unrecovered remainder in a separate append-only `points_recovery_due` balance/ledger.
- Apply future earned points to this due amount first; only the remainder becomes spendable.
- While due is outstanding, block points redemption only. Do not block purchases, wallet use, or unrelated account activity.
- Expose the due amount and its settlements separately in the customer loyalty history.
- Any exceptional waiver requires an authorized, documented support/owner decision.

**Previous gap:** the original SQL draft had no recovery-due balance or settlement path. This has now been partially addressed on the isolated branch: `accounts.recovery_due_points` and append-only `recovery_due_events` exist; `award_completed_order()` settles future positive earnings against due before crediting spendable points; the membership read exposes due separately; and coupon redemption rejects accounts with due. A dedicated disposable PostgreSQL integration test now exercises the actual draft award function, full settlement, replay idempotency, membership exposure, and the redemption guard.

**Still not implemented:** no authoritative completed/partial-refund correction RPC creates a recovery due from confirmed customer refund and supplier recovery evidence. The separate contract-model tests still do not substitute for that missing authoritative refund workflow. Thus the due settlement path is an isolated draft capability, not a production-ready refund/reversal system.

## 2. Required isolated implementation contract (future work only)

Before any implementation, preserve these invariants:

1. Reversal requests are idempotent and reference the original earning event.
2. The amount reversed cannot exceed the original earning amount after prior reversals.
3. Reversal and recovery-due creation are atomic.
4. Spendable points never become negative.
5. The due ledger is append-only and every settlement references its originating due event.
6. New eligible earnings settle outstanding due first, under the same per-account lock, before crediting spendable points.
7. Redemption is rejected while due is positive; ordinary checkout and wallet flows remain unaffected.
8. Concurrent earn/reversal/redeem operations cannot double-settle, over-reverse, or bypass the due guard.
9. Replay of the same event key produces no second balance movement.
10. Customer read models expose spendable points and recovery due as distinct values; no supplier cost, internal profit, or staff-only metadata is exposed.

## 3. Required disposable PostgreSQL scenarios

Add coverage only to the isolated test database:

- **Partial availability:** reversal due 120 points with 45 spendable; spendable becomes 0 and due becomes 75.
- **Future earn settlement:** a later 30-point earning reduces due from 75 to 45 and awards zero spendable points.
- **Final settlement:** a later 60-point earning clears due 45 and credits only 15 spendable points.
- **Redemption guard:** redemption is blocked while due is positive, then allowed after due is fully settled.
- **Idempotency:** replay each reversal/settlement key; no duplicate movement.
- **Over-reversal:** reject cumulative reversals above the original earning.
- **Atomic rollback:** force a failure after due creation/settlement begins; no partial balance or ledger mutation remains.
- **Concurrency:** race a reversal against a new earning and a redemption; final balances must be serializable and invariant-preserving.
- **No unrelated lockout:** verify normal checkout/wallet contract tests remain unchanged and pass.

## 4. Separate rolling-tier refresh gap

The SQL draft computes a rolling 365-day snapshot when its membership read function is called and refreshes the account snapshot during an award operation. No scheduled daily tier-refresh job was found in the isolated draft.

Because the 365-day window changes as old events age out even when no new order arrives, a future implementation needs a server-side refresh mechanism and tests for:
- A qualifying event crossing the 365-day boundary with no new purchase.
- Correct upgrade/downgrade after refresh.
- Stable pre-order tier rate when an order is awarded.
- Idempotent repeated refreshes.
- Correct policy-version selection.

A daily refresh is currently only a documented proposal, not an approved policy or deployed job. Do not add a scheduler or automatic downgrade behavior until the owner explicitly approves the downgrade timing/grace rule.

## 5. Release boundary

- Keep the PR Draft.
- Do not merge or deploy this draft.
- Do not run migrations against the production Supabase project.
- Do not enable coupon redemption, points reversal for completed refunds, or points recovery due in production.
- Completed/partial refund corrections remain blocked until authoritative customer-refund settlement and supplier-recovery evidence workflows exist.


## 6. Current isolated integration evidence

- `tests/baran-club/sql/recovery-due-award.integration.sql` runs after the isolated ledger-guard setup and tests the actual `baran_club_private.award_completed_order(uuid)` function.
- It verifies 30 points settle 30 of 75 due with zero spendable points, then 60 points settle the remaining 45 and credit 15 spendable points.
- It verifies same-order replay creates no second settlement, recovery-due events are append-only, the membership read exposes the outstanding due separately, and coupon redemption is blocked while due remains.
- The test runs only in the disposable PostgreSQL CI service. It is not a production RPC integration or authorization to deploy.
