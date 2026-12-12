
create index if not exists baran_monitor_runs_checked_at_idx
  on private.baran_monitor_runs (checked_at desc);
create index if not exists baran_supplier_attempts_started_at_idx
  on private.baran_supplier_order_attempts (started_at desc);
create index if not exists baran_supplier_attempts_supplier_started_idx
  on private.baran_supplier_order_attempts (supplier_id, started_at desc);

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
    select
      a.supplier_id,
      coalesce(s.name, 'مورد غير معروف') as supplier_name,
      o.product_code,
      count(*)::integer as attempts,
      count(*) filter (where a.attempt_status in ('failed','unknown'))::integer as failures,
      count(*) filter (where a.http_status = 429)::integer as rate_limited,
      count(*) filter (where a.http_status >= 500)::integer as upstream_5xx,
      count(*) filter (where a.error_code ilike '%TIMEOUT%'
        or a.error_code ilike '%NETWORK%'
        or a.error_code ilike '%CONNECTION%')::integer as connection_errors,
      round(avg(extract(epoch from (a.completed_at-a.started_at))*1000)
        filter (where a.completed_at is not null and a.completed_at >= a.started_at))::integer as avg_latency_ms,
      max(a.error_code) filter (where a.attempt_status in ('failed','unknown')) as last_error_code
    from private.baran_supplier_order_attempts a
    join public.orders o on o.id = a.order_id
    left join public.suppliers s on s.id = a.supplier_id
    where a.started_at >= v_now - interval '10 minutes'
    group by a.supplier_id, s.name, o.product_code
    order by failures desc, attempts desc
  loop
    v_issue_code := 'supplier_degraded_' ||
      replace(coalesce(v_metric.supplier_id::text, 'unknown'), '-', '') || '_' ||
      left(md5(coalesce(v_metric.product_code, 'unknown')), 8);

    v_service_rows := v_service_rows || jsonb_build_array(jsonb_build_object(
      'supplier_id', v_metric.supplier_id,
      'supplier_name', v_metric.supplier_name,
      'product_code', v_metric.product_code,
      'attempts_10m', v_metric.attempts,
      'failures_10m', v_metric.failures,
      'failure_rate_percent', case when v_metric.attempts > 0
        then round((v_metric.failures::numeric / v_metric.attempts::numeric) * 100, 1)
        else 0 end,
      'rate_limited_10m', v_metric.rate_limited,
      'upstream_5xx_10m', v_metric.upstream_5xx,
      'connection_errors_10m', v_metric.connection_errors,
      'avg_latency_ms', v_metric.avg_latency_ms,
      'last_error_code', v_metric.last_error_code
    ));

    if v_metric.attempts >= 3 and (
      v_metric.failures >= 3 or
      (v_metric.attempts >= 4 and v_metric.failures::numeric / v_metric.attempts::numeric >= 0.5) or
      v_metric.rate_limited >= 2 or v_metric.upstream_5xx >= 2 or v_metric.connection_errors >= 2
    ) then
      v_alert_count := v_alert_count + 1;
      select a.id into v_alert_id
      from private.baran_monitor_alerts a
      where a.issue_code = v_issue_code and a.resolved_at is null
      order by a.id desc limit 1;

      if v_alert_id is null then
        insert into private.baran_monitor_alerts(issue_code,severity,message,details,first_seen_at,last_seen_at,occurrences)
        values (
          v_issue_code,
          case when v_metric.attempts >= 5 and v_metric.failures::numeric / v_metric.attempts::numeric >= 0.8
            then 'critical' else 'warning' end,
          'اشتباه بخلل في شحن منتج عبر المورد',
          jsonb_build_object(
            'supplier_id',v_metric.supplier_id,'supplier_name',v_metric.supplier_name,
            'product_code',v_metric.product_code,'attempts',v_metric.attempts,
            'failures',v_metric.failures,
            'failure_rate_percent',round((v_metric.failures::numeric / greatest(v_metric.attempts,1))*100,1),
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
              ' | فشل '||v_metric.failures||' من '||v_metric.attempts||' محاولات خلال 10 دقائق. راجع مركز مراقبة الخدمات.',500),
            'supplier_service'
          );
        end if;
      else
        update private.baran_monitor_alerts
        set last_seen_at=v_now, occurrences=occurrences+1,
            severity=case when v_metric.attempts >= 5 and v_metric.failures::numeric / v_metric.attempts::numeric >= 0.8
              then 'critical' else 'warning' end,
            details=jsonb_build_object(
              'supplier_id',v_metric.supplier_id,'supplier_name',v_metric.supplier_name,
              'product_code',v_metric.product_code,'attempts',v_metric.attempts,
              'failures',v_metric.failures,
              'failure_rate_percent',round((v_metric.failures::numeric / greatest(v_metric.attempts,1))*100,1),
              'rate_limited',v_metric.rate_limited,'upstream_5xx',v_metric.upstream_5xx,
              'connection_errors',v_metric.connection_errors,'avg_latency_ms',v_metric.avg_latency_ms,
              'last_error_code',v_metric.last_error_code,'window_minutes',10
            )
        where id=v_alert_id;
      end if;
    else
      update private.baran_monitor_alerts
      set resolved_at=v_now
      where issue_code=v_issue_code and resolved_at is null;
    end if;
  end loop;

  v_result := jsonb_build_object(
    'monitor_type','service_health',
    'checked_at',v_now,
    'window_minutes',10,
    'supplier_products_observed',jsonb_array_length(v_service_rows),
    'degraded_services',v_alert_count,
    'service_metrics',v_service_rows,
    'direct_health_checks_configured',v_direct_configs,
    'direct_health_checks_performed',0,
    'coverage_note',case when v_direct_configs=0
      then 'لا توجد واجهات فحص مباشر للموردين مهيأة؛ تعتمد المراقبة حالياً على نتائج محاولات الشحن الفعلية.'
      else 'توجد إعدادات health endpoint؛ يلزم تفعيل فاحص HTTP مخصص قبل اعتبارها فحوصاً مباشرة.' end
  );

  insert into private.baran_monitor_runs(result,checked_at)
  values (v_result,v_now);

  return v_result;
end;
$function$;

create or replace function private.run_baran_monitor_all()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_store jsonb;
  v_services jsonb;
begin
  v_store := private.run_baran_monitor();
  v_services := private.run_baran_service_health_monitor();
  return jsonb_build_object('store_monitor',v_store,'service_monitor',v_services);
end;
$function$;

revoke all on function private.run_baran_service_health_monitor() from public, anon, authenticated;
revoke all on function private.run_baran_monitor_all() from public, anon, authenticated;

create or replace function public.admin_monitor_snapshot(p_admin_id uuid)
returns jsonb
language plpgsql
set search_path = ''
as $function$
declare
  v_job record;
  v_latest_run record;
  v_latest_service record;
  v_alerts jsonb;
begin
  if p_admin_id is null or not public.admin_is_user(p_admin_id) then
    raise exception 'administrator access required';
  end if;

  select j.jobid, j.jobname, j.schedule, j.active
  into v_job
  from cron.job j
  where j.jobname = 'baran-game-admin-monitor-15m'
  limit 1;

  if v_job.jobid is not null then
    select d.status, d.start_time, d.end_time, d.return_message
    into v_latest_run
    from cron.job_run_details d
    where d.jobid = v_job.jobid
    order by d.start_time desc
    limit 1;
  end if;

  select r.result, r.checked_at
  into v_latest_service
  from private.baran_monitor_runs r
  where r.result->>'monitor_type' = 'service_health'
  order by r.checked_at desc
  limit 1;

  select coalesce(jsonb_agg(jsonb_build_object(
    'issue_code', a.issue_code,
    'severity', a.severity,
    'message', a.message,
    'details', a.details,
    'first_seen_at', a.first_seen_at,
    'last_seen_at', a.last_seen_at,
    'occurrences', a.occurrences
  ) order by case a.severity when 'critical' then 1 when 'warning' then 2 else 3 end,
    a.last_seen_at desc), '[]'::jsonb)
  into v_alerts
  from private.baran_monitor_alerts a
  where a.resolved_at is null;

  return jsonb_build_object(
    'job', case when v_job.jobid is null then null else jsonb_build_object(
      'name', v_job.jobname, 'schedule', v_job.schedule, 'active', v_job.active
    ) end,
    'last_run', case when v_latest_run.start_time is null then null else jsonb_build_object(
      'status', v_latest_run.status, 'started_at', v_latest_run.start_time,
      'ended_at', v_latest_run.end_time, 'message', v_latest_run.return_message
    ) end,
    'latest_check', (select r.result from private.baran_monitor_runs r
      where coalesce(r.result->>'monitor_type','store') <> 'service_health'
      order by r.checked_at desc limit 1),
    'service_check', case when v_latest_service.checked_at is null then null
      else v_latest_service.result end,
    'active_alerts', v_alerts,
    'active_alert_count', jsonb_array_length(v_alerts)
  );
end;
$function$;

select cron.alter_job(
  1,
  '*/2 * * * *',
  'select private.run_baran_monitor_all();',
  null,
  null,
  true
);
