#!/usr/bin/env bash
set -euo pipefail

ORDER_ID="10000000-0000-0000-0000-000000000012"

# Capture the member's current balance and the exact pre-order tier reward.
# The same expected amount must be reflected once, regardless of concurrent callers.
BEFORE_BALANCE="$(psql -Atq -v ON_ERROR_STOP=1 -c "
select available_points from baran_club_private.accounts
 where user_id = '00000000-0000-0000-0000-000000000001';
")"
BEFORE_LIFETIME="$(psql -Atq -v ON_ERROR_STOP=1 -c "
select lifetime_earned_points from baran_club_private.accounts
 where user_id = '00000000-0000-0000-0000-000000000001';
")"
EXPECTED_POINTS="$(psql -Atq -v ON_ERROR_STOP=1 -c "
select round(
  (o.total_price_usd - case
     when f.supplier_cost_currency = 'USD' then f.supplier_total_cost
     when f.supplier_cost_currency = 'SYP' then f.supplier_total_cost / f.supplier_cost_exchange_rate
   end) * t.reward_rate * p.points_per_usd, 6)
  from public.orders o
  join public.order_fulfillment f on f.order_id = o.id
  cross join lateral (
    select policy_version, points_per_usd
      from baran_club_private.policy_versions
     where not is_simulation_only and effective_from <= now()
     order by effective_from desc, created_at desc
     limit 1
  ) p
  cross join lateral baran_club_private.tier_snapshot(o.user_id, p.policy_version, now()) t
 where o.id = '\${ORDER_ID}';
")"

# Session A deliberately holds the order row lock before invoking the earn RPC.
# Session B starts while A owns that lock and must wait, then observe A's ledger row.
psql -v ON_ERROR_STOP=1 -c "
begin;
select id from public.orders where id = '${ORDER_ID}' for update;
select pg_sleep(1);
set role service_role;
select baran_club_private.award_completed_order('${ORDER_ID}');
commit;
" > /tmp/baran-club-earn-a.log &
PID_A=$!

sleep 0.15
psql -v ON_ERROR_STOP=1 -c "
set role service_role;
select baran_club_private.award_completed_order('${ORDER_ID}');
" > /tmp/baran-club-earn-b.log &
PID_B=$!

wait "$PID_A"
wait "$PID_B"

RESULT="$(psql -Atq -v ON_ERROR_STOP=1 -c "
select
  (select count(*) = 1
     from baran_club_private.ledger
    where source_order_id = '${ORDER_ID}' and event_type = 'earn')
  and
  (select abs(available_points - (\${BEFORE_BALANCE} + \${EXPECTED_POINTS})) < 0.000001
          and abs(lifetime_earned_points - (\${BEFORE_LIFETIME} + \${EXPECTED_POINTS})) < 0.000001
     from baran_club_private.accounts
    where user_id = '00000000-0000-0000-0000-000000000001');
")"

if [[ "$RESULT" != "t" ]]; then
  echo "Concurrent earning idempotency failed: $RESULT"
  cat /tmp/baran-club-earn-a.log
  cat /tmp/baran-club-earn-b.log
  exit 1
fi

echo "BARAN CLUB concurrent earning idempotency: PASS"
cat /tmp/baran-club-earn-a.log
cat /tmp/baran-club-earn-b.log
