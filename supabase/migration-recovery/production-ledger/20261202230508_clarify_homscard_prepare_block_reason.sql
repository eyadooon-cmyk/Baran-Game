CREATE OR REPLACE FUNCTION public.baran_supplier_prepare_order(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  v_order public.orders%rowtype;
  v_f public.order_fulfillment%rowtype;
  v_supplier_id uuid;
  v_supplier_name text;
  v_sku text;
  v_unit_cost numeric;
  v_cost_currency text;
  v_config private.baran_supplier_api_configs%rowtype;
  v_balance numeric;
  v_balance_currency text;
  v_balance_status text;
  v_estimated_cost numeric;
  v_attempt integer;
  v_key text;
  v_attempt_id uuid;
begin
  if p_order_id is null then raise exception 'معرّف الطلب غير صحيح' using errcode='22023'; end if;
  select * into v_order from public.orders where id=p_order_id for update;
  if not found then raise exception 'الطلب غير موجود' using errcode='P0002'; end if;
  if v_order.status in ('completed','rejected','cancelled') then
    raise exception 'لا يمكن إرسال طلب نهائي إلى المورد' using errcode='55000';
  end if;

  select * into v_f from public.order_fulfillment where order_id=p_order_id for update;
  if not found then
    insert into public.order_fulfillment(order_id,supplier_status,dispatch_state)
    values(p_order_id,'not_sent','not_queued') returning * into v_f;
  end if;

  if v_f.dispatch_state in ('queued','sending','awaiting_result','succeeded','failed','refunded') then
    return jsonb_build_object('success',false,'blocked',true,'dispatch_state',v_f.dispatch_state,
      'message','الطلب لديه محاولة قائمة أو نتيجة نهائية؛ لن نكرر الإرسال.');
  end if;

  select sp.supplier_id,s.name,sp.supplier_sku,sp.unit_cost,sp.currency
    into v_supplier_id,v_supplier_name,v_sku,v_unit_cost,v_cost_currency
  from public.supplier_products sp
  join public.products p on p.id=sp.product_id
  join public.suppliers s on s.id=sp.supplier_id
  where p.product_code=v_order.product_code and p.is_active=true and s.is_active=true
  order by sp.is_preferred desc,sp.created_at asc
  limit 1;
  if v_supplier_id is null then
    update public.order_fulfillment set dispatch_state='manual_review',
      failure_reason='لا يوجد مورد فعّال مربوط بهذا المنتج',updated_at=now()
    where order_id=p_order_id;
    return jsonb_build_object('success',false,'blocked',true,'message','لا يوجد مورد فعّال مربوط بهذا المنتج.');
  end if;

  select * into v_config from private.baran_supplier_api_configs
   where supplier_id=v_supplier_id for update;
  if not found or not v_config.integration_enabled or not v_config.execution_enabled
     or v_config.connection_status<>'ready' then
    update public.order_fulfillment set supplier_id=v_supplier_id,dispatch_state='manual_review',
      failure_reason='ربط API المورد غير جاهز أو التنفيذ التلقائي متوقف',updated_at=now()
    where order_id=p_order_id;
    return jsonb_build_object('success',false,'blocked',true,'supplier_id',v_supplier_id,
      'supplier_name',v_supplier_name,'supplier_sku',v_sku,'message','ربط API المورد غير جاهز. بقي الطلب دون إرسال.');
  end if;

  select b.balance,b.currency,b.status into v_balance,v_balance_currency,v_balance_status
  from private.baran_supplier_balance_snapshots b
  where b.supplier_id=v_supplier_id and b.checked_at>=now()-interval '10 minutes'
  order by b.checked_at desc limit 1;
  if v_balance is null or v_balance_status<>'ok' then
    update public.order_fulfillment set supplier_id=v_supplier_id,dispatch_state='manual_review',
      failure_reason='لا يوجد فحص رصيد حديث وآمن لدى المورد',updated_at=now()
    where order_id=p_order_id;
    return jsonb_build_object('success',false,'blocked',true,'supplier_id',v_supplier_id,
      'supplier_name',v_supplier_name,'supplier_sku',v_sku,
      'message','يلزم فحص رصيد المورد خلال آخر 10 دقائق قبل الإرسال. لم يتم إرسال الطلب.');
  end if;

  v_estimated_cost:=v_unit_cost*v_order.quantity;
  if v_cost_currency<>v_balance_currency then
    if v_cost_currency='USD' and v_balance_currency='SYP' then
      v_estimated_cost:=v_estimated_cost*v_order.exchange_rate;
    elsif v_cost_currency='SYP' and v_balance_currency='USD' then
      v_estimated_cost:=v_estimated_cost/v_order.exchange_rate;
    end if;
  end if;
  if v_balance<v_estimated_cost then
    update public.order_fulfillment set supplier_id=v_supplier_id,dispatch_state='manual_review',
      failure_reason='رصيد المورد غير كافٍ للتكلفة التقديرية',updated_at=now()
    where order_id=p_order_id;
    return jsonb_build_object('success',false,'blocked',true,'supplier_id',v_supplier_id,
      'supplier_name',v_supplier_name,'supplier_sku',v_sku,
      'message','رصيد المورد لا يكفي للتكلفة التقديرية. لم يتم إرسال الطلب.');
  end if;

  v_attempt:=coalesce(v_f.dispatch_attempt_count,0)+1;
  v_key:='baran-order:'||p_order_id::text;
  insert into private.baran_supplier_order_attempts(
    order_id,supplier_id,attempt_number,idempotency_key,attempt_status
  ) values(p_order_id,v_supplier_id,v_attempt,v_key,'prepared')
  returning id into v_attempt_id;

  update public.order_fulfillment set supplier_id=v_supplier_id,supplier_status='not_sent',
    dispatch_state='queued',dispatch_attempt_count=v_attempt,last_dispatch_at=now(),
    idempotency_key=v_key,refund_status='not_required',failure_reason=null,updated_at=now()
  where order_id=p_order_id;
  if v_order.status<>'awaiting_supplier' then
    update public.orders set status='awaiting_supplier' where id=p_order_id;
    insert into public.order_status_events(order_id,old_status,new_status,customer_message)
    values(p_order_id,v_order.status,'awaiting_supplier','تم تجهيز الطلب للإرسال إلى المورد.');
  end if;

  insert into private.baran_supplier_events(supplier_id,order_id,event_type,severity,message,details)
  values(v_supplier_id,p_order_id,'order_submit','info','تم تجهيز طلب المورد ولم يتم إرساله من قاعدة البيانات',
    jsonb_build_object('attempt_id',v_attempt_id,'attempt_number',v_attempt,'idempotency_key',v_key,
      'estimated_cost',v_estimated_cost,'balance',v_balance,'currency',v_balance_currency));

  return jsonb_build_object('success',true,'queued',true,'attempt_id',v_attempt_id,
    'attempt_number',v_attempt,'idempotency_key',v_key,'supplier_id',v_supplier_id,
    'supplier_name',v_supplier_name,'supplier_sku',v_sku,'estimated_cost',v_estimated_cost,
    'balance',v_balance,'balance_currency',v_balance_currency,
    'message','تم تجهيز الطلب والتحقق من الرصيد. يلزم موصل API خارجي لإرساله فعلياً.');
end;
$function$;