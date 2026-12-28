-- Repair the HomsCard balance success path.
-- The existing notification CHECK permits admin_monitor but not supplier_balance_increased.
-- Preserve the current balance snapshot/event behavior and use the existing admin notification kind.
-- CREATE OR REPLACE preserves the function's existing ownership and grants.

create or replace function public.baran_supplier_record_balance(
  p_supplier_id uuid,
  p_balance numeric,
  p_currency text,
  p_details jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_config private.baran_supplier_api_configs%rowtype;
  v_old_status text;
  v_old_balance numeric;
  v_new_status text;
  v_name text;
begin
  if p_balance is null or p_balance < 0 or p_currency not in ('USD','SYP') then
    raise exception 'بيانات رصيد المورد غير صحيحة' using errcode='22023';
  end if;

  select * into v_config
    from private.baran_supplier_api_configs
   where supplier_id = p_supplier_id
   for update;
  if not found then
    raise exception 'Supplier API configuration not found' using errcode='P0002';
  end if;

  select name into v_name from public.suppliers where id = p_supplier_id;

  select status, balance into v_old_status, v_old_balance
    from private.baran_supplier_balance_snapshots
   where supplier_id = p_supplier_id
   order by checked_at desc
   limit 1;

  v_new_status := case
    when v_config.low_balance_threshold > 0 and p_balance <= v_config.low_balance_threshold then 'low'
    else 'ok'
  end;

  insert into private.baran_supplier_balance_snapshots
    (supplier_id,balance,currency,threshold,status,details)
  values
    (p_supplier_id,p_balance,p_currency,v_config.low_balance_threshold,v_new_status,
     case when jsonb_typeof(coalesce(p_details,'{}'::jsonb))='object' then p_details else '{}'::jsonb end);

  update private.baran_supplier_api_configs
     set last_balance=p_balance,
         balance_currency=p_currency,
         last_balance_check_at=now(),
         last_error=case when v_new_status='low' then 'رصيد المورد أقل من الحد المحدد' else last_error end,
         updated_at=now()
   where supplier_id=p_supplier_id;

  insert into private.baran_supplier_events(supplier_id,event_type,severity,message,details)
  values(
    p_supplier_id,
    'balance_check',
    case when v_new_status='low' then 'warning' else 'info' end,
    case when v_new_status='low' then 'رصيد المورد منخفض' else 'تم تحديث رصيد المورد' end,
    jsonb_build_object('balance',p_balance,'currency',p_currency,'threshold',v_config.low_balance_threshold)
  );

  if v_old_balance is not null and p_balance > v_old_balance then
    insert into public.baran_notifications(recipient_id,audience,kind,title,body,entity_type,entity_id)
    select a.user_id,'admin','admin_monitor','تمت زيادة رصيد المورد',
      left(coalesce(v_name,'المورد') || ': ارتفع الرصيد من ' ||
        v_old_balance::text || ' ' || p_currency || ' إلى ' ||
        p_balance::text || ' ' || p_currency || ' (زيادة ' ||
        (p_balance-v_old_balance)::text || ' ' || p_currency || ').',500),
      'supplier',p_supplier_id
    from public.admin_users a;
  elsif v_new_status='low' and v_old_status is distinct from 'low' then
    insert into public.baran_notifications(recipient_id,audience,kind,title,body,entity_type,entity_id)
    select a.user_id,'admin','admin_monitor','انخفاض رصيد المورد',
      left(coalesce(v_name,'المورد') || ': الرصيد الحالي ' || p_balance::text || ' ' || p_currency ||
        '، وحد التنبيه ' || v_config.low_balance_threshold::text || ' ' || p_currency,500),
      'supplier',p_supplier_id
    from public.admin_users a;
  elsif v_new_status='ok' and v_old_status='low' then
    insert into public.baran_notifications(recipient_id,audience,kind,title,body,entity_type,entity_id)
    select a.user_id,'admin','admin_monitor','تحسن رصيد المورد',
      left(coalesce(v_name,'المورد') || ': عاد الرصيد إلى مستوى آمن (' || p_balance::text || ' ' || p_currency || ').',500),
      'supplier',p_supplier_id
    from public.admin_users a;
  end if;

  return jsonb_build_object(
    'success',true,'balance',p_balance,'currency',p_currency,
    'threshold',v_config.low_balance_threshold,'status',v_new_status,
    'balance_increased',v_old_balance is not null and p_balance > v_old_balance
  );
end;
$function$;
