
alter table private.baran_supplier_order_attempts
  drop constraint if exists baran_supplier_order_attempts_idempotency_key_key;
create index if not exists baran_supplier_attempts_idempotency_idx
  on private.baran_supplier_order_attempts(idempotency_key,created_at desc);

create or replace function public.baran_supplier_prepare_order(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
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

  if v_f.dispatch_state in ('sending','awaiting_result','succeeded','refunded') then
    return jsonb_build_object('success',false,'blocked',true,'dispatch_state',v_f.dispatch_state,
      'message','الطلب قيد الإرسال أو بانتظار النتيجة أو انتهى؛ لن نكرر الإرسال.');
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
      'supplier_name',v_supplier_name,'message','ربط API المورد غير جاهز. بقي الطلب دون إرسال.');
  end if;

  select b.balance,b.currency,b.status into v_balance,v_balance_currency,v_balance_status
  from private.baran_supplier_balance_snapshots b
  where b.supplier_id=v_supplier_id and b.checked_at>=now()-interval '10 minutes'
  order by b.checked_at desc limit 1;
  if v_balance is null or v_balance_status<>'ok' then
    update public.order_fulfillment set supplier_id=v_supplier_id,dispatch_state='manual_review',
      failure_reason='لا يوجد فحص رصيد حديث وآمن لدى المورد',updated_at=now()
    where order_id=p_order_id;
    return jsonb_build_object('success',false,'blocked',true,'message','يلزم فحص رصيد المورد خلال آخر 10 دقائق قبل الإرسال.');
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
    return jsonb_build_object('success',false,'blocked',true,'message','رصيد المورد لا يكفي للتكلفة التقديرية.');
  end if;

  v_attempt:=coalesce(v_f.dispatch_attempt_count,0)+1;
  v_key:='baran-order:'||p_order_id::text;
  insert into private.baran_supplier_order_attempts(
    order_id,supplier_id,attempt_number,idempotency_key,attempt_status
  ) values(p_order_id,v_supplier_id,v_attempt,v_key,'prepared')
  returning id into v_attempt_id;

  update public.order_fulfillment set supplier_id=v_supplier_id,supplier_status='sent',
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
revoke all on function public.baran_supplier_prepare_order(uuid) from public, anon, authenticated;
grant execute on function public.baran_supplier_prepare_order(uuid) to service_role;

create or replace function public.baran_supplier_finalize_order(
  p_order_id uuid,
  p_result text,
  p_supplier_reference text default null,
  p_supplier_unit_cost numeric default null,
  p_cost_currency text default null,
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order public.orders%rowtype;
  v_f public.order_fulfillment%rowtype;
  v_config private.baran_supplier_api_configs%rowtype;
  v_total_cost numeric;
  v_refund jsonb;
  v_attempt_id uuid;
begin
  if p_order_id is null or p_result not in ('succeeded','failed','unknown') then
    raise exception 'نتيجة المورد غير صالحة' using errcode='22023';
  end if;
  select * into v_order from public.orders where id=p_order_id for update;
  if not found then raise exception 'الطلب غير موجود' using errcode='P0002'; end if;
  select * into v_f from public.order_fulfillment where order_id=p_order_id for update;
  if not found or v_f.supplier_id is null then raise exception 'لم يتم تعيين مورد لهذا الطلب' using errcode='55000'; end if;
  select * into v_config from private.baran_supplier_api_configs where supplier_id=v_f.supplier_id;
  if not found or not v_config.integration_enabled or not v_config.execution_enabled then
    raise exception 'تنفيذ API المورد غير مفعّل لهذا المورد' using errcode='55000';
  end if;

  if v_f.refund_status='completed' or v_f.dispatch_state='refunded' then
    return jsonb_build_object('success',true,'duplicate',true,'result','refunded');
  end if;
  if v_order.status='completed' then
    return jsonb_build_object('success',true,'duplicate',true,'result','succeeded');
  end if;

  select id into v_attempt_id from private.baran_supplier_order_attempts
   where order_id=p_order_id order by attempt_number desc limit 1 for update;
  if v_attempt_id is null then raise exception 'لا توجد محاولة إرسال مسجلة لهذا الطلب' using errcode='55000'; end if;

  if p_result='unknown' then
    update private.baran_supplier_order_attempts set attempt_status='unknown',
      error_message=left(coalesce(p_reason,'نتيجة المورد غير محسومة'),500)
    where id=v_attempt_id;
    update public.order_fulfillment set supplier_status='processing',dispatch_state='awaiting_result',
      next_retry_at=now()+interval '5 minutes',failure_reason=left(coalesce(p_reason,'بانتظار تأكيد المورد'),500),
      updated_at=now() where order_id=p_order_id;
    if v_order.status<>'awaiting_supplier' then
      update public.orders set status='awaiting_supplier' where id=p_order_id;
      insert into public.order_status_events(order_id,old_status,new_status,customer_message)
      values(p_order_id,v_order.status,'awaiting_supplier','نتيجة المورد غير محسومة؛ نتحقق من العملية قبل أي إعادة إرسال أو استرداد.');
    end if;
    return jsonb_build_object('success',true,'result','unknown','refunded',false,
      'message','تم تعليق الطلب للتحقق. لم يتم استرداد المبلغ أو إعادة الإرسال.');
  elsif p_result='failed' then
    update private.baran_supplier_order_attempts set attempt_status='failed',
      supplier_reference=nullif(btrim(coalesce(p_supplier_reference,'')),''),
      error_message=left(coalesce(p_reason,'أكد المورد فشل التنفيذ'),500),completed_at=now()
    where id=v_attempt_id;
    update public.order_fulfillment set supplier_status='failed',dispatch_state='failed',
      refund_status='pending',failure_reason=left(coalesce(p_reason,'أكد المورد فشل التنفيذ'),500),
      updated_at=now() where order_id=p_order_id;
    v_refund:=public.baran_refund_failed_supplier_order(p_order_id,coalesce(p_reason,'أكد المورد فشل التنفيذ'));
    return jsonb_build_object('success',true,'result','failed','refund',v_refund);
  else
    if p_supplier_reference is null or length(btrim(p_supplier_reference))<1 or length(p_supplier_reference)>160
       or p_supplier_unit_cost is null or p_supplier_unit_cost<0
       or p_cost_currency not in ('USD','SYP')
       or coalesce(v_order.exchange_rate,0)<=0 then
      raise exception 'بيانات نجاح المورد أو تكلفة التنفيذ غير مكتملة' using errcode='22023';
    end if;
    v_total_cost:=round(p_supplier_unit_cost*v_order.quantity,4);
    update private.baran_supplier_order_attempts set attempt_status='succeeded',
      supplier_reference=p_supplier_reference,http_status=200,error_message=null,completed_at=now()
    where id=v_attempt_id;
    update public.order_fulfillment set supplier_reference=p_supplier_reference,
      supplier_status='completed',supplier_unit_cost=p_supplier_unit_cost,
      supplier_total_cost=v_total_cost,supplier_cost_currency=p_cost_currency,
      supplier_cost_exchange_rate=v_order.exchange_rate,dispatch_state='succeeded',
      refund_status='not_required',next_retry_at=null,failure_reason=null,updated_at=now()
    where order_id=p_order_id;
    update public.orders set status='completed' where id=p_order_id;
    insert into public.order_status_events(order_id,old_status,new_status,customer_message)
    values(p_order_id,v_order.status,'completed','تم تنفيذ طلبك بنجاح لدى المورد.');
    return jsonb_build_object('success',true,'result','succeeded','supplier_reference',p_supplier_reference,
      'supplier_total_cost',v_total_cost,'cost_currency',p_cost_currency);
  end if;
end;
$function$;
revoke all on function public.baran_supplier_finalize_order(uuid,text,text,numeric,text,text) from public, anon, authenticated;
grant execute on function public.baran_supplier_finalize_order(uuid,text,text,numeric,text,text) to service_role;
