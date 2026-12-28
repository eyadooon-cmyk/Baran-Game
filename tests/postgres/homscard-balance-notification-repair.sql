-- Disposable current-production-schema integration test for the HomsCard balance notification repair.
-- This file is executed only against the local Supabase clone in GitHub Actions.
-- Do not disable auth.users triggers: the clone role is intentionally not the table owner.
begin;

do $test$
declare
  v_user_id uuid := gen_random_uuid();
  v_supplier_id uuid;
  v_result jsonb;
  v_snapshot_count integer;
  v_notification_count integer;
  v_kind text;
  v_balance numeric;
  v_checked_at timestamptz;
begin
  insert into auth.users (
    instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,
    raw_app_meta_data,raw_user_meta_data,created_at,updated_at
  ) values (
    '00000000-0000-0000-0000-000000000000',v_user_id,'authenticated','authenticated',
    'homscard-balance-repair-'||v_user_id::text||'@example.invalid','',now(),
    '{}'::jsonb,'{}'::jsonb,now(),now()
  );

  insert into public.admin_users(user_id) values (v_user_id);

  insert into public.suppliers(name) values ('HomsCard balance repair disposable fixture')
  returning id into v_supplier_id;

  insert into private.baran_supplier_api_configs(
    supplier_id,adapter_key,low_balance_threshold,balance_currency
  ) values (v_supplier_id,'homscard',0,'USD');

  v_result := public.baran_supplier_record_balance(v_supplier_id,100,'USD','{"test":"first balance"}'::jsonb);
  if coalesce((v_result->>'success')::boolean,false) is not true then
    raise exception 'First disposable balance snapshot failed: %',v_result;
  end if;

  v_result := public.baran_supplier_record_balance(v_supplier_id,150,'USD','{"test":"balance increase"}'::jsonb);
  if coalesce((v_result->>'success')::boolean,false) is not true then
    raise exception 'Second disposable balance snapshot failed: %',v_result;
  end if;

  select count(*),max(balance),max(checked_at)
    into v_snapshot_count,v_balance,v_checked_at
    from private.baran_supplier_balance_snapshots
   where supplier_id=v_supplier_id;

  if v_snapshot_count <> 2 or v_balance <> 150 or v_checked_at < now()-interval '1 minute' then
    raise exception 'Snapshot/timestamp contract failed: count %, balance %, checked_at %',
      v_snapshot_count,v_balance,v_checked_at;
  end if;

  select count(*),min(kind)
    into v_notification_count,v_kind
    from public.baran_notifications
   where recipient_id=v_user_id and entity_type='supplier' and entity_id=v_supplier_id;

  if v_notification_count <> 1 or v_kind <> 'admin_monitor' then
    raise exception 'Balance increase notification contract failed: count %, kind %',
      v_notification_count,v_kind;
  end if;

  if exists (
    select 1 from private.baran_supplier_events
     where supplier_id=v_supplier_id and event_type <> 'balance_check'
  ) then
    raise exception 'Unexpected supplier event type was written';
  end if;
end
$test$;

rollback;

select 'PASS: disposable HomsCard balance snapshots, freshness timestamp, and allowed admin notification kind' as result;
