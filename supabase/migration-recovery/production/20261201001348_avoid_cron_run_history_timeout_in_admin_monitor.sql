create or replace function public.admin_monitor_snapshot(p_admin_id uuid)
returns jsonb
language plpgsql
set search_path to ''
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

  -- Use the monitor's own indexed run history instead of scanning cron.job_run_details.
  select r.checked_at, r.result
  into v_latest_run
  from private.baran_monitor_runs r
  where coalesce(r.result->>'monitor_type','store') <> 'service_health'
  order by r.checked_at desc
  limit 1;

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
    'last_run', case when v_latest_run.checked_at is null then null else jsonb_build_object(
      'status', 'observed', 'started_at', v_latest_run.checked_at,
      'ended_at', v_latest_run.checked_at, 'message', 'Latest stored monitor snapshot'
    ) end,
    'latest_check', v_latest_run.result,
    'service_check', case when v_latest_service.checked_at is null then null
      else v_latest_service.result end,
    'active_alerts', v_alerts,
    'active_alert_count', jsonb_array_length(v_alerts)
  );
end;
$function$;