
create policy baran_supplier_api_configs_deny_clients
on private.baran_supplier_api_configs for all to anon, authenticated
using (false) with check (false);
create policy baran_supplier_order_attempts_deny_clients
on private.baran_supplier_order_attempts for all to anon, authenticated
using (false) with check (false);
create policy baran_supplier_events_deny_clients
on private.baran_supplier_events for all to anon, authenticated
using (false) with check (false);
create policy baran_supplier_balance_snapshots_deny_clients
on private.baran_supplier_balance_snapshots for all to anon, authenticated
using (false) with check (false);

create or replace function public.baran_admin_supplier_simulation(p_admin_id uuid,p_supplier_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_config private.baran_supplier_api_configs%rowtype;
  v_missing text[] := array[]::text[];
  v_supplier_name text;
begin
  if not exists(select 1 from public.admin_users where user_id=p_admin_id) then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  select name into v_supplier_name from public.suppliers where id=p_supplier_id and is_active=true;
  if not found then raise exception 'المورد غير موجود أو متوقف' using errcode='P0002'; end if;
  select * into v_config from private.baran_supplier_api_configs where supplier_id=p_supplier_id;
  if not found then
    insert into private.baran_supplier_events(supplier_id,event_type,severity,message,details)
    values(p_supplier_id,'simulation','warning','فشل الفحص التجريبي: لم يتم حفظ إعدادات API بعد',
      jsonb_build_object('real_connection',false));
    return jsonb_build_object('success',false,'simulation_only',true,'real_connection',false,
      'message','لم يتم إعداد اتصال API بعد.','missing_fields',jsonb_build_array('api_base_url','auth_secret_name','balance_path','create_order_path','order_status_path'));
  end if;
  if v_config.api_base_url is null then v_missing:=array_append(v_missing,'api_base_url'); end if;
  if v_config.auth_secret_name is null then v_missing:=array_append(v_missing,'auth_secret_name'); end if;
  if v_config.balance_path is null then v_missing:=array_append(v_missing,'balance_path'); end if;
  if v_config.create_order_path is null then v_missing:=array_append(v_missing,'create_order_path'); end if;
  if v_config.order_status_path is null then v_missing:=array_append(v_missing,'order_status_path'); end if;

  insert into private.baran_supplier_events(supplier_id,event_type,severity,message,details)
  values(p_supplier_id,'simulation',case when cardinality(v_missing)=0 then 'warning' else 'info' end,
    'تم إجراء فحص إعدادات محلي فقط دون الاتصال بالمورد أو إرسال طلب',
    jsonb_build_object('real_connection',false,'missing_fields',to_jsonb(v_missing),
      'adapter_key',v_config.adapter_key,'integration_enabled',v_config.integration_enabled,
      'execution_enabled',v_config.execution_enabled));

  return jsonb_build_object('success',cardinality(v_missing)=0,'simulation_only',true,
    'real_connection',false,'execution_enabled',false,'supplier_name',v_supplier_name,
    'missing_fields',to_jsonb(v_missing),
    'message',case when cardinality(v_missing)=0
      then 'الإعدادات الأساسية مكتملة شكلياً. يلزم تنفيذ موصل المورد واختبار API الحقيقي قبل التفعيل.'
      else 'الفحص المحلي اكتشف حقولاً ناقصة. لم يتم الاتصال بالمورد.' end);
end;
$function$;
revoke all on function public.baran_admin_supplier_simulation(uuid,uuid) from public, anon, authenticated;
grant execute on function public.baran_admin_supplier_simulation(uuid,uuid) to service_role;
