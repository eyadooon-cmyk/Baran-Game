
create or replace function private.run_baran_service_health_monitor()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_metric record;
  v_issue_code text;
  v_alert_id bigint;
  v_admin_id uuid;
  v_alert_count integer := 0;
  v_service_rows jsonb := '[]'::jsonb;
  v_result jsonb;
  v_now timestamptz := clock_timestamp();
  v_direct_configs integer := 0;
begin
  select count(*)::integer into v_direct_configs
  from private.baran_supplier_api_configs c
  where c.integration_enabled = true
    and c.health_path is not null
    and btrim(c.health_path) <> '';

  for v_metric in
    with observed as (
      select
        a.supplier_id,
        coalesce(s.name,'مورد غير معروف') as supplier_name,
        o.product_code,
        'supplier_api'::text as source_system,
        1::integer as attempts,
        (a.attempt_status in ('failed','unknown'))::integer as failures,
        (case when a.http_status=429 then 1 else 0 end)::integer as rate_limited,
        (case when a.http_status>=500 then 1 else 0 end)::integer as upstream_5xx,
        (case when a.error_code ilike '%TIMEOUT%' or a.error_code ilike '%NETWORK%' or a.error_code ilike '%CONNECTION%' then 1 else 0 end)::integer as connection_errors,
        case when a.completed_at is not null and a.completed_at>=a.started_at
          then extract(epoch from (a.completed_at-a.started_at))*1000 else null end as latency_ms,
        a.error_code as error_code
      from private.baran_supplier_order_attempts a
      join public.orders o on o.id=a.order_id
      left join public.suppliers s on s.id=a.supplier_id
      where a.started_at >= v_now-interval '10 minutes'

      union all

      select
        f.supplier_id,
        coalesce(s.name,'مورد غير محدد') as supplier_name,
        o.product_code,
        'order_status'::text as source_system,
        1,1,0,0,0,null::numeric,'ORDER_FAILED'::text
      from public.orders o
      left join public.order_fulfillment f on f.order_id=o.id
      left join public.suppliers s on s.id=f.supplier_id
      where lower(coalesce(o.status,'')) in ('failed','rejected')
        and o.created_at >= v_now-interval '10 minutes'
        and not exists (
          select 1 from private.baran_supplier_order_attempts a where a.order_id=o.id
        )

      union all

      select
        m.supplier_id_snapshot,
        coalesce(ms.name,'مورد يدوي غير محدد') as supplier_name,
        m.product_code,
        'manual_order'::text as source_system,
        1,1,0,0,0,null::numeric,'MANUAL_ORDER_FAILED'::text
      from public.leo_manual_orders m
      left join public.baro_manual_suppliers ms on ms.id=m.supplier_id_snapshot
      where lower(coalesce(m.status,''))='failed'
        and m.updated_at >= v_now-interval '10 minutes'

      union all

      select
        e.supplier_id,
        coalesce(s.name,'مورد غير معروف') as supplier_name,
        o.product_code,
        'supplier_event'::text as source_system,
        1,1,0,0,0,null::numeric,'SUPPLIER_ERROR_EVENT'::text
      from private.baran_supplier_events e
      join public.orders o on o.id=e.order_id
      left join public.suppliers s on s.id=e.supplier_id
      where e.created_at >= v_now-interval '10 minutes'
        and (e.event_type='error' or e.severity in ('error','critical'))
        and not exists (
          select 1 from private.baran_supplier_order_attempts a where a.order_id=e.order_id
        )
        and lower(coalesce(o.status,'')) not in ('failed','rejected')
    )
    select
      supplier_id,
      supplier_name,
      product_code,
      source_system,
      count(*)::integer as attempts,
      sum(failures)::integer as failures,
      sum(rate_limited)::integer as rate_limited,
      sum(upstream_5xx)::integer as upstream_5xx,
      sum(connection_errors)::integer as connection_errors,
      round(avg(latency_ms))::integer as avg_latency_ms,
      max(error_code) as last_error_code
    from observed
    group by supplier_id,supplier_name,product_code,source_system
    order by sum(failures) desc,count(*) desc
  loop
    v_issue_code := 'supplier_degraded_' ||
      coalesce(replace(v_metric.supplier_id::text,'-',''),'unknown') || '_' ||
      left(md5(coalesce(v_metric.product_code,'unknown')||':'||v_metric.source_system),8);

    v_service_rows := v_service_rows || jsonb_build_array(jsonb_build_object(
      'supplier_id',v_metric.supplier_id,
      'supplier_name',v_metric.supplier_name,
      'product_code',v_metric.product_code,
      'source_system',v_metric.source_system,
      'attempts_10m',v_metric.attempts,
      'failures_10m',v_metric.failures,
      'failure_rate_percent',case when v_metric.attempts>0
        then round((v_metric.failures::numeric/v_metric.attempts::numeric)*100,1) else 0 end,
      'rate_limited_10m',v_metric.rate_limited,
      'upstream_5xx_10m',v_metric.upstream_5xx,
      'connection_errors_10m',v_metric.connection_errors,
      'avg_latency_ms',v_metric.avg_latency_ms,
      'last_error_code',v_metric.last_error_code
    ));

    if v_metric.attempts>=3 and (
      v_metric.failures>=3 or
      (v_metric.attempts>=4 and v_metric.failures::numeric/v_metric.attempts::numeric>=0.5) or
      v_metric.rate_limited>=2 or v_metric.upstream_5xx>=2 or v_metric.connection_errors>=2
    ) then
      v_alert_count:=v_alert_count+1;
      select a.id into v_alert_id
      from private.baran_monitor_alerts a
      where a.issue_code=v_issue_code and a.resolved_at is null
      order by a.id desc limit 1;

      if v_alert_id is null then
        insert into private.baran_monitor_alerts(issue_code,severity,message,details,first_seen_at,last_seen_at,occurrences)
        values (
          v_issue_code,
          case when v_metric.attempts>=5 and v_metric.failures::numeric/v_metric.attempts::numeric>=0.8
            then 'critical' else 'warning' end,
          'اشتباه بخلل في خدمة شحن أو مورد',
          jsonb_build_object(
            'supplier_id',v_metric.supplier_id,'supplier_name',v_metric.supplier_name,
            'product_code',v_metric.product_code,'source_system',v_metric.source_system,
            'attempts',v_metric.attempts,'failures',v_metric.failures,
            'failure_rate_percent',round((v_metric.failures::numeric/greatest(v_metric.attempts,1))*100,1),
            'rate_limited',v_metric.rate_limited,'upstream_5xx',v_metric.upstream_5xx,
            'connection_errors',v_metric.connection_errors,'avg_latency_ms',v_metric.avg_latency_ms,
            'last_error_code',v_metric.last_error_code,'window_minutes',10
          ),
          v_now,v_now,1
        );
        select user_id into v_admin_id from public.admin_users order by created_at asc limit 1;
        if v_admin_id is not null then
          insert into public.baran_notifications(recipient_id,audience,kind,title,body,entity_type)
          values (
            v_admin_id,'admin','admin_monitor','تنبيه خلل محتمل بخدمة الشحن',
            left('المورد: '||v_metric.supplier_name||' | المنتج: '||coalesce(v_metric.product_code,'غير محدد')||
              ' | الفشل: '||v_metric.failures||' من '||v_metric.attempts||
              ' خلال 10 دقائق. راجع مركز مراقبة الخدمات.',500),
            'supplier_service'
          );
        end if;
      else
        update private.baran_monitor_alerts
        set last_seen_at=v_now,occurrences=occurrences+1,
            severity=case when v_metric.attempts>=5 and v_metric.failures::numeric/v_metric.attempts::numeric>=0.8
              then 'critical' else 'warning' end,
            details=jsonb_build_object(
              'supplier_id',v_metric.supplier_id,'supplier_name',v_metric.supplier_name,
              'product_code',v_metric.product_code,'source_system',v_metric.source_system,
              'attempts',v_metric.attempts,'failures',v_metric.failures,
              'failure_rate_percent',round((v_metric.failures::numeric/greatest(v_metric.attempts,1))*100,1),
              'rate_limited',v_metric.rate_limited,'upstream_5xx',v_metric.upstream_5xx,
              'connection_errors',v_metric.connection_errors,'avg_latency_ms',v_metric.avg_latency_ms,
              'last_error_code',v_metric.last_error_code,'window_minutes',10
            )
        where id=v_alert_id;
      end if;
    else
      update private.baran_monitor_alerts set resolved_at=v_now
      where issue_code=v_issue_code and resolved_at is null;
    end if;
  end loop;

  v_result:=jsonb_build_object(
    'monitor_type','service_health',
    'checked_at',v_now,
    'window_minutes',10,
    'supplier_products_observed',jsonb_array_length(v_service_rows),
    'degraded_services',v_alert_count,
    'service_metrics',v_service_rows,
    'direct_health_checks_configured',v_direct_configs,
    'direct_health_checks_performed',0,
    'coverage_note',case when v_direct_configs=0
      then 'لا توجد واجهات فحص مباشر للموردين مهيأة؛ تتم المراقبة حالياً عبر محاولات الشحن الفعلية، حالات الطلبات، وأحداث الموردين المسجلة.'
      else 'تتم مراقبة محاولات الشحن والطلبات وأحداث الموردين؛ إعداد واجهة الفحص المباشر موجود لكنه غير منفذ ضمن هذا الفاحص.' end
  );
  insert into private.baran_monitor_runs(result,checked_at) values(v_result,v_now);
  return v_result;
end;
$function$;
