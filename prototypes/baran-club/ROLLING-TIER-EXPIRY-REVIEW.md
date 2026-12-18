# BARAN CLUB — Rolling 365-Day Tier Expiry Review

Status: isolated engineering review only. This document does not approve production activation, tier grace periods, or a scheduled database job.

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

Before any release, decide whether admin reporting requires a materialized snapshot that is refreshed daily. If yes, design a narrowly scoped, idempotent refresh operation that:
- updates only derived tier snapshot fields;
- processes bounded batches;
- uses a stable lock order and safe retry semantics;
- records the calculation timestamp and policy version;
- cannot touch points, wallets, orders, supplier state, or customer balances;
- is tested with stale snapshots, expired profit events, concurrent order settlement, and retry/replay.

No scheduler, cron entry, migration, production RPC, or production data change is introduced by this review. A grace period or delayed downgrade remains an unapproved policy decision.
