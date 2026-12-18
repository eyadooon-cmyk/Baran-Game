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

**Current SQL draft finding:** `prototypes/baran-club/sql/001_isolated_schema_draft.sql` has the spendable `available_points` account and immutable points ledger, but no `points_recovery_due` table, balance, settlement event, or redemption guard for outstanding recovery due. Therefore the recovery-due design is not yet implemented in SQL and must not be described as production-ready.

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
