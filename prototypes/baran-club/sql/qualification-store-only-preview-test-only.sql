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
    o.supplier_cost_exchange_rate_snapshot,
    o.supplier_cost_fx_source_a_id,
    o.supplier_cost_fx_source_b_id,
    o.supplier_cost_fx_captured_at,
    s_a.provider as supplier_fx_source_a_provider,
    s_b.provider as supplier_fx_source_b_provider,
    s_a.city as supplier_fx_source_a_city,
    s_b.city as supplier_fx_source_b_city,
    s_a.currency as supplier_fx_source_a_currency,
    s_b.currency as supplier_fx_source_b_currency,
    s_a.fetched_at as supplier_fx_source_a_fetched_at,
    s_b.fetched_at as supplier_fx_source_b_fetched_at,
    s_a.source_updated_at as supplier_fx_source_a_updated_at,
    s_b.source_updated_at as supplier_fx_source_b_updated_at,
    s_a.sell_new as supplier_fx_source_a_rate,
    s_b.sell_new as supplier_fx_source_b_rate,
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
      when cc.activated_at is not null and (o.created_at is null or o.created_at < cc.activated_at) then 'before_launch'
      when o.status <> 'completed' then 'order_not_completed'
      when p.id is null then 'product_unmatched'
      when f.order_id is null then 'missing_fulfillment'
      when f.supplier_status is distinct from 'completed' then 'supplier_not_completed'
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
      when coalesce(fe.usd_sale_rows, 0) <> 1
        then 'finance_usd_sale_snapshot_missing_or_duplicated'
      -- Match the finance-posting precision: telecom uses 8 USD decimals; other categories use 2.
      when fe.usd_sale_amount is distinct from round(
        o.total_price_usd,
        case when p.category = 'telecom' then 8 else 2 end
      ) then 'finance_usd_sale_snapshot_mismatch'
      when coalesce(fe.syp_sale_rows, 0) <> 1
        then 'finance_syp_sale_snapshot_missing_or_duplicated'
      when fe.syp_sale_amount is distinct from round(o.total_price_syp, 2)
        then 'finance_syp_sale_snapshot_mismatch'
      when f.supplier_total_cost is null or f.supplier_total_cost <= 0
        then 'missing_or_invalid_supplier_cost'
      when f.supplier_cost_currency is null then 'missing_supplier_cost_currency'
      when f.supplier_cost_currency = 'USD'
        and (o.supplier_cost_exchange_rate_snapshot is null
          or o.supplier_cost_exchange_rate_snapshot <= 0
          or o.supplier_cost_fx_source_a_id is null
          or o.supplier_cost_fx_source_b_id is null
          or o.supplier_cost_fx_source_a_id = o.supplier_cost_fx_source_b_id
          or o.supplier_cost_fx_captured_at is null)
        then 'legacy_unverified_supplier_fx_provenance'
      when f.supplier_cost_currency = 'USD'
        and (s_a.id is null or s_b.id is null
          or s_a.provider is distinct from 'Liraty'
          or s_b.provider is distinct from 'LiraScope'
          or s_a.city is distinct from 'damascus'
          or s_b.city is distinct from 'damascus'
          or s_a.currency is distinct from 'USD'
          or s_b.currency is distinct from 'USD'
          or s_a.fetched_at is distinct from o.supplier_cost_fx_captured_at
          or s_b.fetched_at is distinct from o.supplier_cost_fx_captured_at
          or o.supplier_cost_fx_captured_at < o.created_at - interval '8 hours'
          or o.supplier_cost_fx_captured_at > o.created_at + interval '5 minutes'
          or s_a.source_updated_at is null or s_b.source_updated_at is null
          or s_a.source_updated_at > o.supplier_cost_fx_captured_at + interval '5 minutes'
          or s_b.source_updated_at > o.supplier_cost_fx_captured_at + interval '5 minutes'
          or s_a.source_updated_at < o.supplier_cost_fx_captured_at - interval '24 hours'
          or s_b.source_updated_at < o.supplier_cost_fx_captured_at - interval '24 hours'
          or s_a.sell_new is null or s_a.sell_new <= 0
          or s_b.sell_new is null or s_b.sell_new <= 0
          or round((s_a.sell_new + s_b.sell_new) / 2, 6)
             is distinct from o.supplier_cost_exchange_rate_snapshot)
        then 'supplier_fx_source_snapshot_mismatch'
      when f.supplier_cost_currency = 'USD'
        and f.supplier_cost_exchange_rate is distinct from o.supplier_cost_exchange_rate_snapshot
        then 'fulfillment_supplier_fx_snapshot_mismatch'
      when f.supplier_cost_currency not in ('USD', 'SYP')
        then 'unsupported_supplier_cost_currency'
      when f.supplier_cost_currency = 'USD'
        and fe.syp_cost_amount is distinct from round(f.supplier_total_cost * o.supplier_cost_exchange_rate_snapshot, 2)
        then 'finance_syp_cost_snapshot_mismatch'
      when f.supplier_cost_currency = 'SYP'
        and fe.syp_cost_amount is distinct from round(f.supplier_total_cost, 2)
        then 'finance_syp_cost_snapshot_mismatch'
      when o.total_price_syp is null or o.total_price_syp <= 0
        then 'missing_syp_sale_snapshot'
      -- Owner-confirmed current policy (2026-12-25): no additional direct
      -- order costs exist in the current automatic-store flow beyond supplier
      -- cost. Do not allocate unlinked general overhead to orders. If a new
      -- direct fee is introduced later, add verified order-linked evidence
      -- before qualifying affected orders.
      else 'evidence_complete_candidate_only'
    end as evidence_state
  from public.orders o
  left join public.products p on p.product_code = o.product_code
  left join public.order_fulfillment f on f.order_id = o.id
  left join public.fx_rate_snapshots s_a on s_a.id = o.supplier_cost_fx_source_a_id
  left join public.fx_rate_snapshots s_b on s_b.id = o.supplier_cost_fx_source_b_id
  left join payment_evidence pe on pe.order_id = o.id
  left join finance_evidence fe on fe.order_id = o.id
  cross join club_control cc
)
select
  order_evidence.*,
  case
    when activated_at is null then 'club_not_launched'
    when evidence_state <> 'evidence_complete_candidate_only'
      then 'excluded_or_needs_reconciliation'
    else 'store_evidence_candidate_pending_policy_and_ledger_review'
  end as qualification_gate
from order_evidence
order by order_created_at desc nulls last;

-- Preview intentionally reports financial evidence even while the club is disabled.
-- qualification_gate separately reports club_not_launched; do not hide legacy
-- evidence gaps behind a not_launched evidence_state.
-- Interpretation and deliberate limits:
-- 1) Product eligibility is universal across automatic-store categories; category
--    names never gate eligibility. Only an unmatched product identity is rejected.
-- 2) A successfully fulfilled completed order does not require supplier-credit
--    evidence to validate its original cost snapshot.
-- 3) SYP is the canonical BARAN CLUB accounting currency. Use the persisted
--    SYP sale and SYP supplier-cost snapshots from admin_finance_entries; do not
--    calculate qualification in USD or reprice an old order at today's FX rate.
-- 4) For USD supplier costs, use the immutable FX evidence on public.orders:
--    supplier_cost_exchange_rate_snapshot, source_a_id, source_b_id, and
--    captured_at. Resolve those exact IDs to fx_rate_snapshots and verify the
--    Liraty/LiraScope providers, Damascus/USD identity, common capture batch,
--    source freshness at capture, and the rounded two-source average. Also
--    require the fulfillment rate to equal the order snapshot. Never infer
--    provenance from the numeric rate alone. Pre-migration rows without these
--    fields remain legacy_unverified; never substitute today's or a nearby rate.
--    For SYP supplier costs, reconcile the SYP finance cost directly to the
--    fulfillment SYP amount. The stored SYP finance amount is the calculation
--    input; the USD source remains audit evidence only.
-- 5) Finance ledger must contain exactly one SYP sale snapshot per order, and
--    its sale/cost values must reconcile to immutable order/fulfillment snapshots.
-- 6) Owner-confirmed current policy: no additional direct order costs exist
--    beyond supplier cost in the current automatic-store flow. The unlinked
--    general USD expense is not allocated to orders. Revisit this policy if a
--    new order-attributable fee/cost is introduced.
-- 7) BARAN-local refund/reversal indicators must be complete and consistent.
-- 8) This is not an approved profit calculation, points award, tier update,
--    or production ledger.
-- 9) Supplier recovery is never inferred from aggregate balance or assumed zero.
-- 10) SELECT only: no ledger writes, awards, tier changes, or store/supplier effects.
