-- BARAN CLUB store-only qualification preview
-- TEST/DESIGN ONLY. SELECT-only; not a migration, view, RPC, or award engine.
-- Candidate classification only; never post realized profit or points from this query.
-- Launch timestamp comes only from the immutable server-side club control row.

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
finance_evidence as (
  select
    afe.order_id,
    count(*) filter (where afe.entry_type = 'sale' and afe.currency = 'USD') as usd_sale_rows,
    count(*) filter (where afe.entry_type = 'sale' and afe.currency = 'SYP') as syp_sale_rows,
    min(afe.amount) filter (where afe.entry_type = 'sale' and afe.currency = 'USD') as usd_sale_amount,
    min(afe.cost_amount) filter (where afe.entry_type = 'sale' and afe.currency = 'USD') as usd_cost_amount,
    min(afe.amount) filter (where afe.entry_type = 'sale' and afe.currency = 'SYP') as syp_sale_amount,
    min(afe.cost_amount) filter (where afe.entry_type = 'sale' and afe.currency = 'SYP') as syp_cost_amount,
    count(*) filter (where afe.entry_type = 'expense') as linked_direct_expense_rows
  from public.admin_finance_entries afe
  where afe.order_id is not null
  group by afe.order_id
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
    coalesce(fe.usd_sale_rows, 0) as finance_usd_sale_rows,
    coalesce(fe.syp_sale_rows, 0) as finance_syp_sale_rows,
    fe.usd_sale_amount as finance_usd_sale_amount,
    fe.usd_cost_amount as finance_usd_cost_amount,
    fe.syp_sale_amount as finance_syp_sale_amount,
    fe.syp_cost_amount as finance_syp_cost_amount,
    coalesce(fe.linked_direct_expense_rows, 0) as linked_direct_expense_rows,
    cc.activated_at,
    case
      when cc.activated_at is null then 'not_launched'
      when o.created_at is null or o.created_at < cc.activated_at then 'before_launch'
      when o.status <> 'completed' then 'order_not_completed'
      when p.id is null then 'product_unmatched'
      when f.order_id is null then 'missing_fulfillment'
      when f.dispatch_state is distinct from 'succeeded' then 'delivery_not_confirmed'
      when f.refund_status is distinct from 'not_required' or f.refund_transaction_id is not null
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
      when coalesce(fe.usd_sale_rows, 0) <> 1 or coalesce(fe.syp_sale_rows, 0) <> 1
        then 'finance_sale_snapshot_missing_or_duplicated'
      when fe.usd_sale_amount is distinct from round(o.total_price_usd, case when p.category = 'telecom' then 8 else 2 end)
        or fe.syp_sale_amount is distinct from round(o.total_price_syp, 2)
        then 'finance_sale_snapshot_mismatch'
      when f.supplier_total_cost is null or f.supplier_total_cost <= 0
        then 'missing_or_invalid_supplier_cost'
      when f.supplier_cost_currency is null then 'missing_supplier_cost_currency'
      when f.supplier_cost_currency = 'SYP' and (f.supplier_cost_exchange_rate is null or f.supplier_cost_exchange_rate <= 0)
        then 'missing_or_invalid_supplier_fx'
      when f.supplier_cost_currency = 'SYP' then 'missing_immutable_cost_fx_provenance'
      when f.supplier_cost_currency <> 'USD' then 'unsupported_supplier_cost_currency'
      when fe.usd_cost_amount is distinct from round(f.supplier_total_cost, case when p.category = 'telecom' then 8 else 2 end)
        then 'finance_usd_cost_snapshot_mismatch'
      when fe.syp_cost_amount is distinct from round(f.supplier_total_cost * f.supplier_cost_exchange_rate, 2)
        then 'finance_syp_cost_snapshot_mismatch'
      when o.payment_currency = 'SYP'
        and (o.exchange_rate is null or o.exchange_rate <= 0 or o.total_price_usd is null or o.total_price_usd <= 0)
        then 'missing_sale_usd_or_fx_snapshot'
      -- A linked expense row alone does not prove completeness: it may cover
      -- only one fee or a partial allocation. Keep all orders blocked until a
      -- separately approved order-type completeness policy and reconciliation
      -- rule exists, regardless of whether a row happens to be present.
      else 'direct_cost_completeness_policy_unresolved'
    end as evidence_state
  from public.orders o
  left join public.products p on p.product_code = o.product_code
  left join public.order_fulfillment f on f.order_id = o.id
  left join payment_evidence pe on pe.order_id = o.id
  left join finance_evidence fe on fe.order_id = o.id
  cross join club_control cc
)
select
  order_evidence.*,
  case
    when evidence_state <> 'evidence_complete_candidate_only'
      then 'excluded_or_needs_reconciliation'
    else 'store_evidence_candidate_pending_policy_and_ledger_review'
  end as qualification_gate
from order_evidence
order by order_created_at desc nulls last;

-- Interpretation and deliberate limits:
-- 1) Product eligibility is universal across automatic-store categories; category
--    names never gate eligibility. Only an unmatched product identity is rejected.
-- 2) A successfully fulfilled completed order does not require supplier-credit
--    evidence to validate its original cost snapshot.
-- 3) USD sale and USD supplier-cost snapshots are compared directly in USD;
--    no FX conversion is needed for either amount. The order's sale USD amount
--    and exchange_rate are persisted snapshots captured at order creation.
-- 4) SYP supplier costs require an exact immutable source-FX link; the current
--    fulfillment row has only a numeric rate and no source snapshot ID, so those
--    rows fail closed as missing_immutable_cost_fx_provenance.
-- 5) Finance ledger must contain exactly one USD and one SYP sale snapshot per
--    order, and both sale/cost values must reconcile to the immutable order and
--    fulfillment snapshots using the original category precision policy.
-- 6) Direct-expense completeness has no approved order-type policy or complete
--    allocation contract. A mere expense row is insufficient evidence; all
--    otherwise valid orders remain blocked as direct_cost_completeness_policy_unresolved.
-- 7) BARAN-local refund/reversal indicators must be complete and consistent.
-- 8) This is not an approved profit calculation, points award, tier update,
--    or production ledger.
-- 9) Supplier recovery is never inferred from aggregate balance or assumed zero.
-- 10) SELECT only: no ledger writes, awards, tier changes, or store/supplier effects.
