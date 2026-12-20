#!/usr/bin/env bash
set -euo pipefail

USER_ID="00000000-0000-0000-0000-000000000001"
ORDER_ID="20000000-0000-0000-0000-000000000099"
COUPON_ID="30000000-0000-0000-0000-000000000099"

psql -v ON_ERROR_STOP=1 <<SQL
-- Use the product already seeded by the coupon-finalizer fixture, with a
-- matching disposable price snapshot for this 2.00 refund scenario.
update public.products
 set price_usd=2.00,price_syp=30000,is_active=true
 where product_code='TEST-GAME';
do \$fixture\$
begin
 if not exists(select 1 from public.products where product_code='TEST-GAME'
   and is_active=true and price_usd=2.00) then
  raise exception 'FAIL: concurrent refund replacement product fixture is unavailable';
 end if;
end;
\$fixture\$;
insert into public.orders(id,user_id,product_code,status,total_price_usd)
values ('$ORDER_ID','$USER_ID','TEST-GAME','completed',2.000000)
on conflict (id) do nothing;
insert into baran_club_private.coupons
 (id,user_id,code_hash,points_spent,discount_amount_usd,status,reserved_order_id,reservation_token,redeemed_order_id,redeemed_at)
values ('$COUPON_ID','$USER_ID',decode('99','hex'),1000,0.16,'redeemed',
 '$ORDER_ID','40000000-0000-0000-0000-000000000099','$ORDER_ID',now())
on conflict (id) do nothing;
insert into baran_club_private.coupon_events(coupon_id,event_key,event_type,reason_code,metadata)
values ('$COUPON_ID','concurrent-redeemed-event-99','redeemed','supplier_success',
 jsonb_build_object('discount_usd',0.16,'sale_before_discount_usd',2.16,'supplier_cost_usd',2.00))
on conflict (event_key) do nothing;
insert into baran_club_private.refund_settlement_evidence(
 settlement_id,provider_key,provider_event_id,original_coupon_id,original_order_id,
 payment_intent_id,original_payment_transaction_id,original_captured_minor,
 prior_settled_refund_minor,this_settled_refund_minor,cumulative_settled_refund_minor,
 currency,original_currency,final_status,evidence_digest,evidence_source,
 evidence_verified_at,settled_at
) values (
 'concurrent-final-settlement-99','test-provider','evt-concurrent-99',
 '$COUPON_ID','$ORDER_ID','intent-99','wallet-payment-99',
 216,0,216,216,'USD','USD','settled',repeat('e',64),
 'synthetic-concurrency-fixture',now(),now()
) on conflict (settlement_id) do nothing;
SQL

call="select baran_club_private.issue_full_refund_coupon_replacement(
 '$COUPON_ID','concurrent-final-settlement-99',
 'concurrent-replacement-event-99',now()
);"

set +e
psql -v ON_ERROR_STOP=1 -Atc "set role service_role; $call" > /tmp/replacement-a.out 2>&1 &
pid_a=$!
psql -v ON_ERROR_STOP=1 -Atc "set role service_role; $call" > /tmp/replacement-b.out 2>&1 &
pid_b=$!
wait "$pid_a"; status_a=$?
wait "$pid_b"; status_b=$?
set -e

if [[ $status_a -ne 0 || $status_b -ne 0 ]]; then
  cat /tmp/replacement-a.out /tmp/replacement-b.out
  echo "FAIL: concurrent replacement calls did not both resolve safely"
  exit 1
fi

count="$(psql -v ON_ERROR_STOP=1 -Atc "select count(*) from baran_club_private.coupon_replacement_issuances where original_coupon_id='$COUPON_ID';")"
if [[ "$count" != "1" ]]; then
  echo "FAIL: expected exactly one replacement issuance, found $count"
  cat /tmp/replacement-a.out /tmp/replacement-b.out
  exit 1
fi

ids="$(psql -v ON_ERROR_STOP=1 -Atc "select count(distinct replacement_coupon_id) from baran_club_private.coupon_replacement_issuances where original_coupon_id='$COUPON_ID';")"
if [[ "$ids" != "1" ]]; then
  echo "FAIL: concurrent calls created more than one replacement coupon"
  exit 1
fi

echo "BARAN CLUB concurrent full-refund replacement issuance: PASS (one replacement)"
