-- BARAN CLUB: read-only, administrator-only member progress.
-- No writes to orders, wallets, finance entries, profit events, or quarantine.
create or replace function public.admin_baran_club_member_progress(
  p_admin_id uuid,
  p_target_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_control public.baran_club_controls%rowtype;
  v_policy_version constant text := 'baran-club-tiers-v1-2026-12-25';
  v_as_of timestamptz := transaction_timestamp();
  v_window_start timestamptz;
  v_eligible_profit numeric(20,6) := 0;
  v_historical_profit numeric(20,6) := 0;
  v_historical_count integer := 0;
  v_tier_code text := 'bronze';
  v_tier_label text := 'BRONZE';
  v_next_threshold numeric(20,6);
  v_next_tier text;
  v_excluded jsonb := '[]'::jsonb;
  v_quarantined jsonb := '[]'::jsonb;
  v_unposted jsonb := '[]'::jsonb;
  v_history jsonb := '[]'::jsonb;
begin
  if p_admin_id is null or p_target_user_id is null
     or not exists (select 1 from public.admin_users a where a.user_id = p_admin_id) then
    raise exception 'administrator_required' using errcode = '42501';
  end if;

  select * into v_control
  from public.baran_club_controls
  where id = 1;

  if not found then
    raise exception 'club_controls_not_initialized' using errcode = '55000';
  end if;

  v_window_start := greatest(v_as_of - interval '365 days', coalesce(v_control.activated_at, v_as_of));

  select coalesce(sum(e.signed_profit_syp),0)::numeric(20,6)
    into v_eligible_profit
  from private.baran_club_profit_events e
  where e.user_id = p_target_user_id
    and e.policy_version = v_policy_version
    and e.qualification_at >= v_window_start
    and e.qualification_at <= v_as_of;

  select p.tier_code, p.tier_label
    into v_tier_code, v_tier_label
  from private.baran_club_tier_policy p
  where p.policy_version = v_policy_version
    and p.threshold_profit_syp <= v_eligible_profit
  order by p.sort_order desc
  limit 1;

  select p.tier_code, p.threshold_profit_syp
    into v_next_tier, v_next_threshold
  from private.baran_club_tier_policy p
  where p.policy_version = v_policy_version
    and p.threshold_profit_syp > v_eligible_profit
  order by p.sort_order
  limit 1;

  with finance_by_order as (
    select afe.order_id,
      count(*) as finance_entry_rows,
      count(*) filter (where afe.entry_type='sale' and afe.currency='SYP') as syp_sale_rows,
      count(*) filter (where afe.entry_type='sale' and afe.currency='USD') as usd_sale_rows,
      sum(afe.amount) filter (where afe.entry_type='sale' and afe.currency='SYP') as sale_syp,
      sum(afe.amount) filter (where afe.entry_type='sale' and afe.currency='USD') as sale_usd,
      sum(afe.cost_amount) filter (where afe.entry_type='sale' and afe.currency='SYP') as supplier_cost_syp,
      count(*) filter (where afe.entry_type='expense') as direct_expense_rows
    from public.admin_finance_entries afe
    where afe.order_id in (select o.id from public.orders o where o.user_id=p_target_user_id)
    group by afe.order_id
  ),
  reviewed as (
    select o.id, o.product_code, o.created_at, o.completed_at, o.status,
      coalesce(o.completed_at,ofl.updated_at) as completion_evidence_at,
      case when o.completed_at is not null then 'orders.completed_at' else 'order_fulfillment.updated_at_legacy' end as completion_timestamp_source,
      coalesce(f.syp_sale_rows,0) as syp_sale_rows,
      coalesce(f.usd_sale_rows,0) as usd_sale_rows,
      f.sale_syp, f.sale_usd, f.supplier_cost_syp,
      coalesce(f.direct_expense_rows,0) as direct_expense_rows,
      ofl.supplier_status, ofl.dispatch_state, ofl.refund_status,
      ofl.refund_transaction_id,
      (select count(*) from public.wallet_transactions wt
       where wt.order_id=o.id and wt.transaction_type='order_refund') as refund_rows,
      case when coalesce(f.finance_entry_rows,0)=2 and coalesce(f.syp_sale_rows,0)=1 and coalesce(f.usd_sale_rows,0)=1
        and coalesce(f.direct_expense_rows,0)=0
        and f.sale_syp is not null and f.supplier_cost_syp is not null
        and f.sale_syp=round(o.total_price_syp,2)
        and f.sale_usd=round(o.total_price_usd,case when p.category='telecom' then 8 else 2 end)
        and (select count(*) from public.wallet_transactions wt where wt.order_id=o.id
          and wt.transaction_type='order_payment' and wt.user_id=o.user_id
          and wt.currency='SYP' and wt.amount=o.total_price_syp)=1
        and (select count(*) from private.baran_payment_intents pi
          join public.wallet_transactions wt on wt.id::text=pi.provider_transaction_id
          where pi.order_id=o.id and wt.order_id=o.id and wt.transaction_type='order_payment'
          and pi.provider_key='wallet' and pi.status='paid' and pi.currency='SYP'
          and pi.amount=wt.amount and pi.metadata->>'wallet_transaction_id'=wt.id::text
          and pi.paid_at>=o.created_at and pi.paid_at<=coalesce(o.completed_at,ofl.updated_at))=1
        and ofl.supplier_status='completed' and ofl.dispatch_state='succeeded'
        and ofl.refund_status='not_required' and ofl.refund_transaction_id is null
        and not exists (select 1 from public.wallet_transactions wt
          where wt.order_id=o.id and wt.transaction_type='order_refund')
        then (f.sale_syp-f.supplier_cost_syp)::numeric(20,6)
        else null end as verified_historical_profit_syp
    from public.orders o
    left join finance_by_order f on f.order_id=o.id
    left join public.order_fulfillment ofl on ofl.order_id=o.id
    left join public.products p on p.product_code=o.product_code
    where o.user_id=p_target_user_id and o.status='completed'
      and (v_control.activated_at is null or coalesce(o.completed_at,ofl.updated_at) < v_control.activated_at)
  )
  select count(*) filter (where verified_historical_profit_syp is not null),
    coalesce(sum(verified_historical_profit_syp),0)::numeric(20,6),
    coalesce(jsonb_agg(jsonb_build_object(
      'order_id',id,'product_code',product_code,'completed_at',completion_evidence_at,
      'completion_timestamp_source',completion_timestamp_source,
      'verified_historical_profit_syp',verified_historical_profit_syp,
      'status',case when verified_historical_profit_syp is not null then 'verified_historical' else 'requires_review' end
    ) order by completed_at desc) filter (where verified_historical_profit_syp is not null), '[]'::jsonb)
  into v_historical_count, v_historical_profit, v_history
  from reviewed;

  with finance_by_order as (
    select afe.order_id,
      count(*) as finance_entry_rows,
      count(*) filter (where afe.entry_type='sale' and afe.currency='SYP') as syp_sale_rows,
      count(*) filter (where afe.entry_type='sale' and afe.currency='USD') as usd_sale_rows,
      sum(afe.amount) filter (where afe.entry_type='sale' and afe.currency='SYP') as sale_syp,
      sum(afe.amount) filter (where afe.entry_type='sale' and afe.currency='USD') as sale_usd,
      sum(afe.cost_amount) filter (where afe.entry_type='sale' and afe.currency='SYP') as supplier_cost_syp,
      count(*) filter (where afe.entry_type='expense') as direct_expense_rows
    from public.admin_finance_entries afe
    where afe.order_id in (select o.id from public.orders o where o.user_id=p_target_user_id)
    group by afe.order_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'order_id',o.id,'product_code',o.product_code,'completed_at',coalesce(o.completed_at,ofl.updated_at),
    'completion_timestamp_source',case when o.completed_at is not null then 'orders.completed_at' else 'order_fulfillment.updated_at_legacy' end,
    'historical_profit_syp',case when f.finance_entry_rows=2 and f.syp_sale_rows=1 and f.usd_sale_rows=1 and f.direct_expense_rows=0
      and f.sale_syp is not null and f.supplier_cost_syp is not null
      and f.sale_syp=round(o.total_price_syp,2)
      and f.sale_usd=round(o.total_price_usd,case when p.category='telecom' then 8 else 2 end)
      and (select count(*) from public.wallet_transactions wt where wt.order_id=o.id
        and wt.transaction_type='order_payment' and wt.user_id=o.user_id
        and wt.currency='SYP' and wt.amount=o.total_price_syp)=1
      and (select count(*) from private.baran_payment_intents pi
        join public.wallet_transactions wt on wt.id::text=pi.provider_transaction_id
        where pi.order_id=o.id and wt.order_id=o.id and wt.transaction_type='order_payment'
        and pi.provider_key='wallet' and pi.status='paid' and pi.currency='SYP'
        and pi.amount=wt.amount and pi.metadata->>'wallet_transaction_id'=wt.id::text
        and pi.paid_at>=o.created_at and pi.paid_at<=coalesce(o.completed_at,ofl.updated_at))=1
      and ofl.supplier_status='completed' and ofl.dispatch_state='succeeded'
      and ofl.refund_status='not_required' and ofl.refund_transaction_id is null
      and not exists (select 1 from public.wallet_transactions wt
        where wt.order_id=o.id and wt.transaction_type='order_refund')
      then f.sale_syp-f.supplier_cost_syp else null end,
    'historical_profit_verified',case when f.finance_entry_rows=2 and f.syp_sale_rows=1 and f.usd_sale_rows=1 and f.direct_expense_rows=0
      and f.sale_syp is not null and f.supplier_cost_syp is not null
      and f.sale_syp=round(o.total_price_syp,2)
      and f.sale_usd=round(o.total_price_usd,case when p.category='telecom' then 8 else 2 end)
      and (select count(*) from public.wallet_transactions wt where wt.order_id=o.id
        and wt.transaction_type='order_payment' and wt.user_id=o.user_id
        and wt.currency='SYP' and wt.amount=o.total_price_syp)=1
      and (select count(*) from private.baran_payment_intents pi
        join public.wallet_transactions wt on wt.id::text=pi.provider_transaction_id
        where pi.order_id=o.id and wt.order_id=o.id and wt.transaction_type='order_payment'
        and pi.provider_key='wallet' and pi.status='paid' and pi.currency='SYP'
        and pi.amount=wt.amount and pi.metadata->>'wallet_transaction_id'=wt.id::text
        and pi.paid_at>=o.created_at and pi.paid_at<=coalesce(o.completed_at,ofl.updated_at))=1
      and ofl.supplier_status='completed' and ofl.dispatch_state='succeeded'
      and ofl.refund_status='not_required' and ofl.refund_transaction_id is null
      and not exists (select 1 from public.wallet_transactions wt
        where wt.order_id=o.id and wt.transaction_type='order_refund')
      then true else false end,
    'reason','completed_before_club_activation'
  ) order by o.completed_at desc),'[]'::jsonb)
  into v_excluded
  from public.orders o
  left join finance_by_order f on f.order_id=o.id
  left join public.order_fulfillment ofl on ofl.order_id=o.id
  left join public.products p on p.product_code=o.product_code
  where o.user_id=p_target_user_id and o.status='completed'
    and v_control.activated_at is not null and coalesce(o.completed_at,ofl.updated_at) < v_control.activated_at;

  select coalesce(jsonb_agg(jsonb_build_object(
    'order_id',o.id,'product_code',o.product_code,'completed_at',o.completed_at,
    'reason',q.reason
  ) order by o.completed_at desc),'[]'::jsonb)
  into v_quarantined
  from private.baran_club_qualification_quarantine q
  join public.orders o on o.id=q.order_id
  where o.user_id=p_target_user_id and q.policy_version=v_policy_version;

  select coalesce(jsonb_agg(jsonb_build_object(
    'order_id',o.id,'product_code',o.product_code,'completed_at',o.completed_at,
    'reason','completed_order_not_yet_posted_or_reviewed'
  ) order by o.completed_at desc),'[]'::jsonb)
  into v_unposted
  from public.orders o
  where o.user_id=p_target_user_id and o.status='completed'
    and v_control.activated_at is not null and o.completed_at >= v_control.activated_at
    and not exists (select 1 from private.baran_club_profit_events e
      where e.order_id=o.id and e.policy_version=v_policy_version)
    and not exists (select 1 from private.baran_club_qualification_quarantine q
      where q.order_id=o.id and q.policy_version=v_policy_version);

  return jsonb_build_object(
    'active',v_control.club_enabled and v_control.activated_at is not null,
    'activated_at',v_control.activated_at,
    'as_of',v_as_of,
    'window_start',v_window_start,
    'tier_code',coalesce(v_tier_code,'bronze'),
    'tier_label',coalesce(v_tier_label,'BRONZE'),
    'eligible_profit_syp',v_eligible_profit,
    'next_tier_code',v_next_tier,
    'next_tier_threshold_syp',v_next_threshold,
    'remaining_to_next_tier_syp',case when v_next_threshold is null then 0 else greatest(v_next_threshold-v_eligible_profit,0) end,
    'historical_verified_profit_syp',v_historical_profit,
    'historical_verified_order_count',v_historical_count,
    'historical_verified_orders',v_history,
    'excluded_prelaunch_orders',v_excluded,
    'quarantined_orders',v_quarantined,
    'unposted_postlaunch_orders',v_unposted,
    'points_enabled',v_control.points_enabled
  );
end;
$$;

revoke all on function public.admin_baran_club_member_progress(uuid,uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_baran_club_member_progress(uuid,uuid)
  to service_role;
