
CREATE OR REPLACE FUNCTION public.baran_supplier_record_health_check(
  p_supplier_id uuid,
  p_is_healthy boolean,
  p_http_status integer DEFAULT NULL,
  p_error_message text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  v_config private.baran_supplier_api_configs%rowtype;
  v_old_status text;
  v_new_status text;
  v_message text;
begin
  select * into v_config
  from private.baran_supplier_api_configs
  where supplier_id=p_supplier_id
  for update;

  if not found then
    raise exception 'Supplier API configuration not found' using errcode='P0002';
  end if;

  v_old_status:=v_config.connection_status;
  v_new_status:=case
    when not v_config.integration_enabled then 'disabled'
    when p_is_healthy then 'ready'
    else 'offline'
  end;

  v_message:=case
    when p_is_healthy then 'استجاب API المورد للفحص الصحي'
    else 'تعذر الوصول إلى API المورد أو فشل الفحص'
  end;

  update private.baran_supplier_api_configs
     set connection_status=v_new_status,
         last_health_check_at=now(),
         last_error=case
           when p_is_healthy then null
           else left(coalesce(p_error_message,'فشل فحص الاتصال'),500)
         end,
         updated_at=now()
   where supplier_id=p_supplier_id;

  insert into private.baran_supplier_events(
    supplier_id,event_type,severity,message,details
  )
  values(
    p_supplier_id,'health_check',
    case when p_is_healthy then 'info' else 'error' end,
    v_message,
    jsonb_build_object(
      'http_status',p_http_status,
      'error',left(coalesce(p_error_message,''),300),
      'connection_status',v_new_status
    )
  );

  if v_new_status is distinct from v_old_status
     and v_new_status in ('offline','ready') then
    insert into public.baran_notifications(
      recipient_id,audience,kind,title,body,entity_type,entity_id
    )
    select
      a.user_id,'admin','admin_monitor',
      case when v_new_status='offline' then 'توقف اتصال المورد' else 'عودة اتصال المورد' end,
      left(
        (select name from public.suppliers where id=p_supplier_id)||': '||v_message,
        500
      ),
      'supplier',
      p_supplier_id
    from public.admin_users a;
  end if;

  return jsonb_build_object(
    'success',true,
    'connection_status',v_new_status,
    'previous_status',v_old_status
  );
end;
$function$;
