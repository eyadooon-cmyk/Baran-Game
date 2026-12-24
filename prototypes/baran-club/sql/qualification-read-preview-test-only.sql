-- BARAN CLUB read-only qualification preview
-- TEST/DESIGN ONLY. This file is a SELECT query, not a migration.
-- Do not run as a production view/function or use it to award points.
-- Launch timestamp is read from the immutable server-side club control row.
-- If launch is not activated, no order can qualify.

with club_control as (
  select activated_at
  from public.baran_club_controls
  where id = 1
),
payment_evidence as (
  select
    wt.order_id,
    count(*) filter (where wt.transaction_type = 'order_payment') as payment_rows,
    min(wt.user_id::text) filter (where wt.transaction_type = 'order_payment') as payment_user_id,
    min(wt.currency) filter (where wt.transaction_type = 'order_payment') as payment_currency,
    min(wt.amount) filter (where wt.transaction_type = 'order_payment') as payment_amount,
    min(wt.id::text) filter (where wt.transaction_type = 'order_payment') as payment_transaction_id,
    count(*) filter (where wt.transaction_type = 'order_refund') as refund_rows
  from public.wallet_transactions wt
  where wt.order_id is not null
    and wt.transaction_type in ('order_payment', 'order_refund')
  group by wt.order_id
),
order_evidence as (
  select
    o.id as order_id,
    o.user_id,
    o.product_code,
    p.category as product_category,
    o.status as order_status,
    o.created_at as order_created_at,
    o.payment_currency,
    o.total_price_usd,
    o.total_price_syp,
    o.exchange_rate as sale_fx_snapshot,
    f.supplier_total_cost,
    f.supplier_cost_currency,
    f.supplier_cost_exchange_rate,
    f.dispatch_state,
    f.supplier_status,
    f.refund_status,
    f.refund_transaction_id,
    coalesce(pe.payment_rows, 0) as payment_rows,
    pe.payment_user_id,
    pe.payment_currency as recorded_payment_currency,
    pe.payment_amount as recorded_payment_amount,
    pe.payment_transaction_id,
    coalesce(pe.refund_rows, 0) as wallet_refund_rows,
    cc.activated_at,
    case
      when cc.activated_at is null then 'not_launched'
      when o.created_at is null or o.created_at < cc.activated_at then 'before_launch'
      when o.status <> 'completed' then 'order_not_completed'
      when f.order_id is null then 'missing_fulfillment'
      when f.dispatch_state <> 'succeeded' then 'delivery_not_confirmed'
      when f.refund_status <> 'not_required' or f.refund_transaction_id is not null
        or coalesce(pe.refund_rows, 0) > 0 then 'refund_or_reversal_review'
      when coalesce(pe.payment_rows, 0) <> 1 then 'payment_missing_or_duplicated'
      when pe.payment_user_id is distinct from o.user_id::text then 'payment_user_mismatch'
      when pe.payment_currency is distinct from o.payment_currency then 'payment_currency_mismatch'
      when o.payment_currency = 'USD'
        and (o.total_price_usd is null or pe.payment_amount is distinct from o.total_price_usd)
        then 'payment_amount_mismatch'
      when o.payment_currency = 'SYP'
        and (o.total_price_syp is null or pe.payment_amount is distinct from o.total_price_syp)
        then 'payment_amount_mismatch'
      when o.payment_currency not in ('USD', 'SYP') or o.payment_currency is null
        then 'unsupported_sale_currency'
      when f.supplier_total_cost is null or f.supplier_total_cost <= 0
        then 'missing_or_invalid_supplier_cost'
      when f.supplier_cost_currency is null then 'missing_supplier_cost_currency'
      when f.supplier_cost_exchange_rate is null or f.supplier_cost_exchange_rate <= 0
        then 'missing_or_invalid_supplier_fx'
      when f.supplier_cost_currency <> 'USD' then 'supplier_currency_needs_policy_review'
      when o.payment_currency = 'USD'
        and (o.exchange_rate is null or o.exchange_rate <= 0)
        then 'missing_sale_fx_snapshot'
      else 'evidence_complete_candidate_only'
    end as evidence_state
  from public.orders o
  left join public.products p on p.product_code = o.product_code
  left join public.order_fulfillment f on f.order_id = o.id
  left join payment_evidence pe on pe.order_id = o.id
  cross join club_control cc
)
select *
from order_evidence
order by order_created_at desc nulls last;

-- Important interpretation:
-- 1) "evidence_complete_candidate_only" is not a realized-profit posting.
-- 2) Refund settlement and supplier-credit evidence for completed orders are not
--    comprehensively modeled by the current production contract. A candidate
--    must remain quarantined if any such event is pending, disputed, or unknown.
-- 3) Supplier cash settlement timing is not a qualification input.
-- 4) This query intentionally creates no rows, writes no ledgers, awards no points,
--    changes no tier, and does not modify orders, wallet, checkout, catalog, or supplier.
