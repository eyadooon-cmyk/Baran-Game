create or replace function public.admin_update_order_status(
  p_admin_id uuid,
  p_order_id uuid,
  p_new_status text,
  p_customer_message text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order public.orders%rowtype;
  v_f public.order_fulfillment%rowtype;
begin
  if not exists (select 1 from public.admin_users where user_id = p_admin_id) then
    raise exception 'Administrator access required';
  end if;
  if p_new_status not in ('pending','processing','awaiting_supplier','completed','rejected','cancelled') then
    raise exception 'Invalid order status';
  end if;
  if char_length(coalesce(p_customer_message,'')) > 500 then
    raise exception 'Customer message is too long';
  end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.status = p_new_status then
    return jsonb_build_object('order_id',p_order_id,'status',p_new_status,'unchanged',true);
  end if;

  if p_new_status = 'completed' then
    select * into v_f
    from public.order_fulfillment
    where order_id = p_order_id
    for update;

    if not found
       or v_f.supplier_status <> 'completed'
       or v_f.dispatch_state <> 'succeeded'
       or v_f.supplier_total_cost is null
       or v_f.supplier_cost_currency not in ('USD','SYP')
       or coalesce(v_f.supplier_cost_exchange_rate,0) <= 0
       or (v_f.supplier_reference is null and char_length(btrim(coalesce(v_f.internal_notes,''))) < 10) then
      raise exception 'لا يمكن إكمال الطلب قبل توثيق نجاح الشحن وتكلفة الشراء والعملة وسعر الصرف ورقم العملية أو سبب عدم توفره.';
    end if;
    if coalesce(v_order.total_price_usd,0) <= 0 or coalesce(v_order.total_price_syp,0) <= 0 then
      raise exception 'سعر بيع الطلب غير مكتمل بالدولار والليرة؛ لم يتم إكمال الطلب.';
    end if;
  end if;

  update public.orders set status = p_new_status where id = p_order_id;
  insert into public.order_status_events(order_id,old_status,new_status,customer_message,changed_by)
  values(p_order_id,v_order.status,p_new_status,coalesce(btrim(p_customer_message),'') ,p_admin_id);
  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(p_admin_id,'order_status_update','order',p_order_id::text,
    jsonb_build_object('old_status',v_order.status,'new_status',p_new_status));
  return jsonb_build_object('order_id',p_order_id,'status',p_new_status,'old_status',v_order.status);
end;
$function$;

revoke all on function public.admin_update_order_status(uuid,uuid,text,text) from public;
grant execute on function public.admin_update_order_status(uuid,uuid,text,text) to service_role;