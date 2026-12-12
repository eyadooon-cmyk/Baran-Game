alter table public.baran_notifications
  drop constraint if exists baran_notifications_kind_check;
alter table public.baran_notifications
  add constraint baran_notifications_kind_check
  check (kind = any (array['deposit_new','deposit_status','support_new','support_update','order_status','order_new','admin_monitor']::text[]));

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
  v_orders_missing_cost bigint := 0;
  v_rejected_orders_24h bigint := 0;
  v_result jsonb;
  v_admin_id uuid;
  v_alert_summary text;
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

  select count(*) into v_orders_missing_cost
  from public.orders o
  left join public.order_fulfillment f on f.order_id=o.id
  where lower(coalesce(o.status,'')) in ('pending','processing','awaiting_supplier')
    and (f.order_id is null or f.supplier_total_cost is null
      or f.supplier_cost_currency is null or f.supplier_cost_exchange_rate is null);

  select count(*) into v_rejected_orders_24h
  from public.orders
  where lower(coalesce(status,'')) in ('rejected','failed')
    and created_at >= now() - interval '24 hours';

  v_result := jsonb_build_object(
    'checked_at', now(),
    'stale_orders_over_30m', v_orders_stale,
    'stale_deposits_over_30m', v_deposits_stale,
    'open_support_tickets', v_tickets_open,
    'open_orders_missing_supplier_cost', v_orders_missing_cost,
    'rejected_orders_last_24h', v_rejected_orders_24h,
    'mode', 'read_only'
  );

  insert into private.baran_monitor_runs(result) values (v_result);

  if v_orders_stale > 0 then
    insert into private.baran_monitor_alerts(issue_code,severity,message,details)
    select 'stale_orders','warning','يوجد طلبات معلّقة أو قيد المعالجة منذ أكثر من 30 دقيقة',
      jsonb_build_object('count',v_orders_stale)
    where not exists (select 1 from private.baran_monitor_alerts
      where issue_code='stale_orders' and resolved_at is null
      and last_seen_at > now() - interval '1 hour');
    update private.baran_monitor_alerts
      set last_seen_at=now(), occurrences=occurrences+1,
          details=jsonb_build_object('count',v_orders_stale)
      where issue_code='stale_orders' and resolved_at is null;
  else
    update private.baran_monitor_alerts set resolved_at=now()
    where issue_code='stale_orders' and resolved_at is null;
  end if;

  if v_deposits_stale > 0 then
    insert into private.baran_monitor_alerts(issue_code,severity,message,details)
    select 'stale_deposits','warning','يوجد طلبات إيداع معلّقة منذ أكثر من 30 دقيقة',
      jsonb_build_object('count',v_deposits_stale)
    where not exists (select 1 from private.baran_monitor_alerts
      where issue_code='stale_deposits' and resolved_at is null
      and last_seen_at > now() - interval '1 hour');
    update private.baran_monitor_alerts
      set last_seen_at=now(), occurrences=occurrences+1,
          details=jsonb_build_object('count',v_deposits_stale)
      where issue_code='stale_deposits' and resolved_at is null;
  else
    update private.baran_monitor_alerts set resolved_at=now()
    where issue_code='stale_deposits' and resolved_at is null;
  end if;

  if v_tickets_open > 0 then
    insert into private.baran_monitor_alerts(issue_code,severity,message,details)
    select 'open_support_tickets','info','توجد تذاكر دعم تحتاج متابعة',
      jsonb_build_object('count',v_tickets_open)
    where not exists (select 1 from private.baran_monitor_alerts
      where issue_code='open_support_tickets' and resolved_at is null
      and last_seen_at > now() - interval '1 hour');
    update private.baran_monitor_alerts
      set last_seen_at=now(), occurrences=occurrences+1,
          details=jsonb_build_object('count',v_tickets_open)
      where issue_code='open_support_tickets' and resolved_at is null;
  else
    update private.baran_monitor_alerts set resolved_at=now()
    where issue_code='open_support_tickets' and resolved_at is null;
  end if;

  if v_orders_missing_cost > 0 then
    insert into private.baran_monitor_alerts(issue_code,severity,message,details)
    select 'orders_missing_supplier_cost','warning','يوجد طلبات مفتوحة بدون تكلفة مورد مكتملة',
      jsonb_build_object('count',v_orders_missing_cost)
    where not exists (select 1 from private.baran_monitor_alerts
      where issue_code='orders_missing_supplier_cost' and resolved_at is null
      and last_seen_at > now() - interval '1 hour');
    update private.baran_monitor_alerts
      set last_seen_at=now(), occurrences=occurrences+1,
          details=jsonb_build_object('count',v_orders_missing_cost)
      where issue_code='orders_missing_supplier_cost' and resolved_at is null;
  else
    update private.baran_monitor_alerts set resolved_at=now()
    where issue_code='orders_missing_supplier_cost' and resolved_at is null;
  end if;

  if v_rejected_orders_24h > 0 then
    insert into private.baran_monitor_alerts(issue_code,severity,message,details)
    select 'rejected_orders_24h','info','تم رفض أو فشل بعض الطلبات خلال آخر 24 ساعة',
      jsonb_build_object('count',v_rejected_orders_24h)
    where not exists (select 1 from private.baran_monitor_alerts
      where issue_code='rejected_orders_24h' and resolved_at is null
      and last_seen_at > now() - interval '1 hour');
    update private.baran_monitor_alerts
      set last_seen_at=now(), occurrences=occurrences+1,
          details=jsonb_build_object('count',v_rejected_orders_24h)
      where issue_code='rejected_orders_24h' and resolved_at is null;
  else
    update private.baran_monitor_alerts set resolved_at=now()
    where issue_code='rejected_orders_24h' and resolved_at is null;
  end if;

  select user_id into v_admin_id from public.admin_users order by created_at asc limit 1;
  select string_agg(message || ' (' || coalesce(details->>'count','0') || ')', '؛ ')
    into v_alert_summary
  from private.baran_monitor_alerts where resolved_at is null;

  if v_admin_id is not null and v_alert_summary is not null
    and not exists (
      select 1 from public.baran_notifications
      where recipient_id=v_admin_id and audience='admin' and kind='admin_monitor'
        and created_at > now() - interval '1 hour'
    ) then
    insert into public.baran_notifications(recipient_id,audience,kind,title,body)
    values (v_admin_id,'admin','admin_monitor','تنبيه مراقبة Baran Game',
      left(v_alert_summary,500));
  end if;

  return v_result;
end;
$$;