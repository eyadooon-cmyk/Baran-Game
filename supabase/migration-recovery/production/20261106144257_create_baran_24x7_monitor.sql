create schema if not exists private;

create table if not exists private.baran_monitor_runs (
  id bigint generated always as identity primary key,
  checked_at timestamptz not null default now(),
  result jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists private.baran_monitor_alerts (
  id bigint generated always as identity primary key,
  issue_code text not null,
  severity text not null check (severity in ('info','warning','critical')),
  message text not null,
  details jsonb not null default '{}'::jsonb,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  occurrences integer not null default 1,
  resolved_at timestamptz
);

create index if not exists baran_monitor_alerts_issue_open_idx
  on private.baran_monitor_alerts (issue_code, last_seen_at desc)
  where resolved_at is null;

create or replace function private.run_baran_monitor()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_orders_stale bigint := 0;
  v_deposits_stale bigint := 0;
  v_tickets_open bigint := 0;
  v_result jsonb;
begin
  select count(*) into v_orders_stale
  from public.orders
  where lower(coalesce(status,'')) in ('pending','processing','awaiting_supplier')
    and created_at < now() - interval '30 minutes';

  select count(*) into v_deposits_stale
  from public.deposit_requests
  where lower(coalesce(status,'')) = 'pending'
    and created_at < now() - interval '30 minutes';

  select count(*) into v_tickets_open
  from public.customer_feedback
  where lower(coalesce(status,'')) in ('pending','open','in_progress','new');

  v_result := jsonb_build_object(
    'checked_at', now(),
    'stale_orders_over_30m', v_orders_stale,
    'stale_deposits_over_30m', v_deposits_stale,
    'open_support_tickets', v_tickets_open,
    'mode', 'read_only'
  );

  insert into private.baran_monitor_runs(result) values (v_result);

  if v_orders_stale > 0 then
    if exists (select 1 from private.baran_monitor_alerts
      where issue_code='stale_orders' and resolved_at is null
      and last_seen_at > now() - interval '1 hour') then
      update private.baran_monitor_alerts
      set last_seen_at=now(), occurrences=occurrences+1,
          details=jsonb_build_object('count',v_orders_stale)
      where issue_code='stale_orders' and resolved_at is null;
    else
      insert into private.baran_monitor_alerts(issue_code,severity,message,details)
      values ('stale_orders','warning','يوجد طلبات معلّقة أو قيد المعالجة منذ أكثر من 30 دقيقة',
        jsonb_build_object('count',v_orders_stale));
    end if;
  else
    update private.baran_monitor_alerts set resolved_at=now()
    where issue_code='stale_orders' and resolved_at is null;
  end if;

  if v_deposits_stale > 0 then
    if exists (select 1 from private.baran_monitor_alerts
      where issue_code='stale_deposits' and resolved_at is null
      and last_seen_at > now() - interval '1 hour') then
      update private.baran_monitor_alerts
      set last_seen_at=now(), occurrences=occurrences+1,
          details=jsonb_build_object('count',v_deposits_stale)
      where issue_code='stale_deposits' and resolved_at is null;
    else
      insert into private.baran_monitor_alerts(issue_code,severity,message,details)
      values ('stale_deposits','warning','يوجد طلبات إيداع معلّقة منذ أكثر من 30 دقيقة',
        jsonb_build_object('count',v_deposits_stale));
    end if;
  else
    update private.baran_monitor_alerts set resolved_at=now()
    where issue_code='stale_deposits' and resolved_at is null;
  end if;

  if v_tickets_open > 0 then
    if exists (select 1 from private.baran_monitor_alerts
      where issue_code='open_support_tickets' and resolved_at is null
      and last_seen_at > now() - interval '1 hour') then
      update private.baran_monitor_alerts
      set last_seen_at=now(), occurrences=occurrences+1,
          details=jsonb_build_object('count',v_tickets_open)
      where issue_code='open_support_tickets' and resolved_at is null;
    else
      insert into private.baran_monitor_alerts(issue_code,severity,message,details)
      values ('open_support_tickets','info','توجد تذاكر دعم تحتاج متابعة',
        jsonb_build_object('count',v_tickets_open));
    end if;
  else
    update private.baran_monitor_alerts set resolved_at=now()
    where issue_code='open_support_tickets' and resolved_at is null;
  end if;

  return v_result;
end;
$$;

revoke all on schema private from public, anon, authenticated;
revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname='baran-game-admin-monitor-15m';
select cron.schedule(
  'baran-game-admin-monitor-15m',
  '*/15 * * * *',
  $job$select private.run_baran_monitor();$job$
);