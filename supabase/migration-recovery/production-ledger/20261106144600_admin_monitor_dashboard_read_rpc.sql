grant usage on schema private to service_role;
grant select on private.baran_monitor_runs, private.baran_monitor_alerts to service_role;

create or replace function public.admin_monitor_snapshot(p_admin_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_job record;
  v_latest_run record;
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
    'latest_check', (select r.result from private.baran_monitor_runs r order by r.checked_at desc limit 1),
    'active_alerts', v_alerts,
    'active_alert_count', jsonb_array_length(v_alerts)
  );
end;
$$;

revoke all on function public.admin_monitor_snapshot(uuid) from public, anon, authenticated;
grant execute on function public.admin_monitor_snapshot(uuid) to service_role;