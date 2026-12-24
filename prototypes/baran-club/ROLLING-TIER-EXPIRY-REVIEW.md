# BARAN CLUB — Rolling 365-Day Tier Expiry Review

Status: isolated engineering prototype approved for review. The daily refresh implementation and tests below are not deployed to production. Tier grace periods remain undecided.

## Verified behavior in the current prototype SQL

- `baran_club_private.tier_snapshot(user_id, policy_version, as_of)` sums signed verified realized-profit events whose `created_at` is within the rolling 365-day window ending at `as_of`.
- The lower boundary is inclusive (`created_at >= as_of - interval '365 days'`); events older than the boundary and events later than `as_of` are excluded.
- `public.baran_club_get_my_membership()` calls `tier_snapshot(..., now())` every time membership is read. The customer-facing tier and reward rate are therefore calculated from the current rolling window even when no new order arrives.
- The reward-award path also calls `tier_snapshot(..., now())` before applying the rate, so an expired old profit event does not keep granting the previous tier rate on a later order.
- The account row's stored `tier_code`, `rolling_365d_eligible_profit_usd`, and `tier_calculated_at` are updated on reward-award processing, not by a scheduled daily refresh. They can therefore be stale for administrative reporting between orders, even though the membership read is dynamic.

## Test coverage added

The deterministic tier-policy tests now cover:
- A qualifying event that initially places a member at Gold.
- Advancing time beyond the event's 365-day window without adding any new order.
- The resulting downgrade to Bronze and rate change from 2.2% to 2.0%.
- A second case where Platinum expires and the displayed rate changes with the tier.
- Existing exact-cutoff, older-event, future-event, signed-loss, and threshold-boundary cases remain in place.

## Engineering recommendation

Do not add a scheduled production job merely to make the customer-facing tier correct: the current membership RPC recalculates the tier at read time, and the reward path recalculates before applying a rate.

The owner chose to proceed with a daily administrative snapshot refresh. An isolated implementation draft now exists in `sql/002_tier_snapshot_refresh_draft.sql` and is applied only by the disposable PostgreSQL CI workflow.

The prototype refresh:
- recalculates the stored rolling-profit total, tier code, calculation timestamp, and policy version only;
- processes pages of at most 500 accounts, with at most 20 pages per invocation;
- persists a UUID cursor so a later run resumes after the last processed account rather than restarting at the first page;
- serializes refresh invocations through a singleton state row and locks member rows in UUID order;
- uses the same `tier_snapshot(..., as_of)` calculation as membership reads and reward awards;
- does not write points, ledger events, wallets, orders, refunds, supplier state, or customer balances.

The dedicated disposable PostgreSQL test covers expired Gold/Platinum snapshots, cursor pagination, completion and cursor reset, policy/timestamp audit, idempotent replay, invalid batch bounds, and unchanged points/ledger values.

## Schedule and release boundary

Supabase Cron (`pg_cron`) is the intended scheduler. The prototype SQL contains a commented example for a daily 02:15 UTC run. It is intentionally not enabled in CI and has not been installed in the live project. Before production activation, verify that `pg_cron` is enabled on the target project, review the final production migration against the real schema, check expected account volume and runtime, and inspect the created job in Dashboard → Integrations → Cron.

The current customer-facing membership calculation remains dynamic and correct without this refresh. The scheduled job exists only to keep the stored administrative snapshot current. No live migration, cron job, production RPC, or production data change has been made. A grace period or delayed downgrade remains an unapproved policy decision.


## Policy alignment correction — 2026-12-24

The only numeric tier threshold approved for customer-facing policy is Silver at 10,000 new SYP. Earlier references in this review to Gold/Platinum expiry cases describe obsolete simulation fixtures and must not be interpreted as approved thresholds or live tiers. The isolated tier calculator and SQL defaults now leave Gold, Platinum, and Diamond VIP thresholds unset; a profit total above Silver therefore remains Silver until the owner approves additional thresholds. The visual five-level ladder remains a non-binding preview. No production tier, member account, or scheduled job was changed.
