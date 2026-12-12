create or replace function public.baran_admin_record_manual_fulfillment(
  p_admin_id uuid,
  p_order_id uuid,
  p_reference text,
  p_status text,
  p_notes text,
  p_unit_cost numeric,
  p_cost_currency text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order public.orders%rowtype;
  v_rate numeric;
  v_total_cost numeric(18,4);
  v_dispatch_state text;
  v_refund_status text;
  v_result public.order_fulfillment%rowtype;
begin
  if not exists (select 1 from public.admin_users where user_id = p_admin_id) then
    raise exception 'Administrator access required';
  end if;
  if p_status not in ('not_sent','processing','completed','failed') then
    raise exception 'Invalid manual fulfilment status';
  end if;
  if char_length(coalesce(p_reference,'')) > 160
     or char_length(coalesce(p_notes,'')) > 2000 then
    raise exception 'Manual fulfilment reference or notes are too long';
  end if;
  if p_unit_cost is not null and p_unit_cost < 0 then
    raise exception 'Purchase cost cannot be negative';
  end if;
  if p_unit_cost is not null and p_cost_currency not in ('USD','SYP') then
    raise exception 'Purchase cost currency must be USD or SYP';
  end if;
  if p_unit_cost is null and p_cost_currency is not null then
    raise exception 'Purchase cost currency cannot be set without a cost';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;
  if not found then
    raise exception 'Order not found';
  end if;
  if v_order.status in ('completed','rejected','cancelled') then
    raise exception 'This order is closed and cannot be changed through manual fulfilment';
  end if;

  if p_status = 'completed' and
     (p_unit_cost is null or
      (nullif(btrim(coalesce(p_reference,'')),'') is null and
       char_length(btrim(coalesce(p_notes,''))) < 10)) then
    raise exception 'Completion requires actual purchase cost and transaction reference or a documented reason';
  end if;

  v_rate := null;
  v_total_cost := null;
  if p_unit_cost is not null then
    v_rate := coalesce(v_order.exchange_rate,0);
    if v_rate <= 0 then
      select exchange_rate into v_rate
      from public.store_settings
      where id='main';
    end if;
    if coalesce(v_rate,0) <= 0 then
      raise exception 'A valid exchange rate is required to record purchase cost';
    end if;
    v_total_cost := round(p_unit_cost * v_order.quantity,4);
  end if;

  v_dispatch_state := case
    when p_status='completed' then 'succeeded'
    when p_status='failed' then 'failed'
    when p_status='processing' then 'awaiting_result'
    else 'not_queued'
  end;
  v_refund_status := case when p_status='failed' then 'pending' else 'not_required' end;

  insert into public.order_fulfillment(
    order_id,supplier_id,supplier_reference,supplier_status,internal_notes,
    supplier_unit_cost,supplier_total_cost,supplier_cost_currency,supplier_cost_exchange_rate,
    dispatch_state,refund_status,failure_reason,updated_by,updated_at
  ) values (
    p_order_id,null,nullif(btrim(coalesce(p_reference,'')),''),
    p_status,btrim(coalesce(p_notes,'')),
    p_unit_cost,v_total_cost,case when p_unit_cost is null then null else p_cost_currency end,v_rate,
    v_dispatch_state,v_refund_status,
    case when p_status='failed' then coalesce(nullif(btrim(coalesce(p_notes,'')),''),'تم تأكيد فشل الشحن') else null end,
    p_admin_id,now()
  )
  on conflict(order_id) do update set
    supplier_id=null,
    supplier_reference=excluded.supplier_reference,
    supplier_status=excluded.supplier_status,
    internal_notes=excluded.internal_notes,
    supplier_unit_cost=excluded.supplier_unit_cost,
    supplier_total_cost=excluded.supplier_total_cost,
    supplier_cost_currency=excluded.supplier_cost_currency,
    supplier_cost_exchange_rate=excluded.supplier_cost_exchange_rate,
    dispatch_state=excluded.dispatch_state,
    refund_status=excluded.refund_status,
    failure_reason=excluded.failure_reason,
    updated_by=excluded.updated_by,
    updated_at=excluded.updated_at
  returning * into v_result;

  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(
    p_admin_id,'manual_order_fulfillment_update','order',p_order_id::text,
    jsonb_build_object(
      'status',p_status,
      'reference',nullif(btrim(coalesce(p_reference,'')),''),
      'unit_cost',p_unit_cost,
      'total_cost',v_total_cost,
      'cost_currency',case when p_unit_cost is null then null else p_cost_currency end,
      'exchange_rate',v_rate,
      'reference_exception_reason',case when nullif(btrim(coalesce(p_reference,'')),'') is null then btrim(coalesce(p_notes,'')) else null end
    )
  );

  return jsonb_build_object(
    'order_id',v_result.order_id,
    'status',v_result.supplier_status,
    'reference',v_result.supplier_reference,
    'unit_cost',v_result.supplier_unit_cost,
    'total_cost',v_result.supplier_total_cost,
    'cost_currency',v_result.supplier_cost_currency,
    'exchange_rate',v_result.supplier_cost_exchange_rate,
    'updated_at',v_result.updated_at
  );
end;
$function$;

revoke all on function public.baran_admin_record_manual_fulfillment(uuid,uuid,text,text,text,numeric,text) from public;
grant execute on function public.baran_admin_record_manual_fulfillment(uuid,uuid,text,text,text,numeric,text) to service_role;