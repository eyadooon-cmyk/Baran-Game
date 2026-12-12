
create or replace function public.baran_homscard_admin_monitor_snapshot()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_supplier_id uuid;
  v_config jsonb;
  v_snapshots jsonb;
  v_events jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;

  select s.id into v_supplier_id
  from public.suppliers s
  where s.name = 'HomsCard'
  limit 1;

  if v_supplier_id is null then
    return jsonb_build_object('success', false, 'error', 'supplier_not_found');
  end if;

  select jsonb_build_object(
    'integration_enabled', c.integration_enabled,
    'execution_enabled', c.execution_enabled,
    'connection_status', c.connection_status,
    'low_balance_threshold', c.low_balance_threshold,
    'last_balance', c.last_balance,
    'balance_currency', c.balance_currency,
    'last_balance_check_at', c.last_balance_check_at,
    'last_health_check_at', c.last_health_check_at,
    'last_error', c.last_error
  ) into v_config
  from private.baran_supplier_api_configs c
  where c.supplier_id = v_supplier_id;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.checked_at desc), '[]'::jsonb)
    into v_snapshots
  from (
    select b.checked_at, b.balance, b.currency, b.threshold, b.status
    from private.baran_supplier_balance_snapshots b
    where b.supplier_id = v_supplier_id
    order by b.checked_at desc
    limit 10
  ) x;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb)
    into v_events
  from (
    select e.event_type, e.severity, e.message, e.details, e.created_at
    from private.baran_supplier_events e
    where e.supplier_id = v_supplier_id
      and e.event_type in ('health_check', 'balance_check')
    order by e.created_at desc
    limit 30
  ) x;

  return jsonb_build_object(
    'success', true,
    'config', coalesce(v_config, '{}'::jsonb),
    'snapshots', v_snapshots,
    'events', v_events,
    'fetched_at', now()
  );
end;
$function$;

revoke all on function public.baran_homscard_admin_monitor_snapshot() from public, anon, authenticated;
grant execute on function public.baran_homscard_admin_monitor_snapshot() to service_role;
