
create schema if not exists private;
grant usage on schema private to service_role;

create table if not exists private.baran_supplier_api_configs (
  supplier_id uuid primary key references public.suppliers(id) on delete cascade,
  adapter_key text not null default 'pending'
    check (adapter_key in ('pending','rtc_market','flow1st','generic_rest','custom')),
  api_base_url text,
  health_path text,
  balance_path text,
  create_order_path text,
  order_status_path text,
  auth_secret_name text,
  auth_header_name text not null default 'Authorization',
  auth_prefix text not null default 'Bearer ',
  low_balance_threshold numeric(18,4) not null default 0 check (low_balance_threshold >= 0),
  balance_currency text not null default 'USD' check (balance_currency in ('USD','SYP')),
  integration_enabled boolean not null default false,
  execution_enabled boolean not null default false,
  connection_status text not null default 'not_configured'
    check (connection_status in ('not_configured','pending_credentials','ready','degraded','offline','disabled')),
  last_health_check_at timestamptz,
  last_balance_check_at timestamptz,
  last_balance numeric(18,4),
  last_error text,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint supplier_api_base_url_https check (api_base_url is null or api_base_url ~ '^https://'),
  constraint supplier_api_secret_name_format check (auth_secret_name is null or auth_secret_name ~ '^[A-Z][A-Z0-9_]{2,99}$'),
  constraint supplier_api_header_name_safe check (auth_header_name ~ '^[A-Za-z0-9-]{1,64}$'),
  constraint supplier_api_paths_relative check (
    (health_path is null or (health_path !~ '^https?://' and health_path !~ '\.\.' and length(health_path) <= 240)) and
    (balance_path is null or (balance_path !~ '^https?://' and balance_path !~ '\.\.' and length(balance_path) <= 240)) and
    (create_order_path is null or (create_order_path !~ '^https?://' and create_order_path !~ '\.\.' and length(create_order_path) <= 240)) and
    (order_status_path is null or (order_status_path !~ '^https?://' and order_status_path !~ '\.\.' and length(order_status_path) <= 240))
  )
);

create table if not exists private.baran_supplier_order_attempts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  supplier_id uuid not null references public.suppliers(id) on delete restrict,
  attempt_number integer not null check (attempt_number > 0),
  idempotency_key text not null unique,
  attempt_status text not null default 'prepared'
    check (attempt_status in ('prepared','sent','accepted','processing','succeeded','failed','unknown','cancelled')),
  supplier_reference text,
  http_status integer,
  error_code text,
  error_message text,
  request_fingerprint text,
  response_summary jsonb not null default '{}'::jsonb,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique(order_id, attempt_number)
);

create table if not exists private.baran_supplier_events (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid references public.suppliers(id) on delete set null,
  order_id uuid references public.orders(id) on delete set null,
  event_type text not null check (event_type in ('configuration','health_check','balance_check','order_submit','order_status','refund','error','simulation')),
  severity text not null default 'info' check (severity in ('info','warning','error','critical')),
  message text not null check (length(message) between 2 and 500),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists private.baran_supplier_balance_snapshots (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  balance numeric(18,4),
  currency text not null check (currency in ('USD','SYP')),
  threshold numeric(18,4) not null default 0 check (threshold >= 0),
  status text not null check (status in ('ok','low','unknown','error')),
  checked_at timestamptz not null default now(),
  details jsonb not null default '{}'::jsonb
);

alter table private.baran_supplier_api_configs enable row level security;
alter table private.baran_supplier_order_attempts enable row level security;
alter table private.baran_supplier_events enable row level security;
alter table private.baran_supplier_balance_snapshots enable row level security;

revoke all on private.baran_supplier_api_configs from public, anon, authenticated;
revoke all on private.baran_supplier_order_attempts from public, anon, authenticated;
revoke all on private.baran_supplier_events from public, anon, authenticated;
revoke all on private.baran_supplier_balance_snapshots from public, anon, authenticated;
grant select, insert, update, delete on private.baran_supplier_api_configs to service_role;
grant select, insert, update, delete on private.baran_supplier_order_attempts to service_role;
grant select, insert, update, delete on private.baran_supplier_events to service_role;
grant select, insert, update, delete on private.baran_supplier_balance_snapshots to service_role;

alter table public.order_fulfillment
  add column if not exists dispatch_state text not null default 'not_queued',
  add column if not exists dispatch_attempt_count integer not null default 0,
  add column if not exists last_dispatch_at timestamptz,
  add column if not exists next_retry_at timestamptz,
  add column if not exists refund_status text not null default 'not_required',
  add column if not exists refund_transaction_id uuid,
  add column if not exists failure_reason text,
  add column if not exists idempotency_key text;

alter table public.order_fulfillment
  add constraint order_fulfillment_dispatch_state_check
  check (dispatch_state in ('not_queued','queued','sending','awaiting_result','succeeded','failed','refunded','manual_review'))
  not valid;
alter table public.order_fulfillment
  add constraint order_fulfillment_refund_status_check
  check (refund_status in ('not_required','pending','completed','blocked'))
  not valid;
alter table public.order_fulfillment
  add constraint order_fulfillment_dispatch_attempt_count_check
  check (dispatch_attempt_count >= 0)
  not valid;

create index if not exists baran_supplier_attempts_order_created_idx
  on private.baran_supplier_order_attempts(order_id, created_at desc);
create index if not exists baran_supplier_events_supplier_created_idx
  on private.baran_supplier_events(supplier_id, created_at desc);
create index if not exists baran_supplier_balance_latest_idx
  on private.baran_supplier_balance_snapshots(supplier_id, checked_at desc);
create index if not exists order_fulfillment_dispatch_queue_idx
  on public.order_fulfillment(dispatch_state, next_retry_at, updated_at)
  where dispatch_state in ('queued','awaiting_result','manual_review');
create unique index if not exists wallet_transactions_one_order_refund
  on public.wallet_transactions(order_id)
  where order_id is not null and transaction_type='order_refund';

create or replace function public.baran_refund_failed_supplier_order(
  p_order_id uuid,
  p_reason text default 'تعذر تنفيذ الطلب لدى المورد'
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order public.orders%rowtype;
  v_fulfillment public.order_fulfillment%rowtype;
  v_existing uuid;
  v_amount numeric;
  v_currency text;
  v_tx_id uuid;
  v_admin_id uuid;
begin
  if p_order_id is null or length(btrim(coalesce(p_reason,''))) < 3 or length(p_reason) > 500 then
    raise exception 'بيانات الاسترداد غير صحيحة' using errcode='22023';
  end if;

  select * into v_order from public.orders where id=p_order_id for update;
  if not found then raise exception 'الطلب غير موجود' using errcode='P0002'; end if;

  select * into v_fulfillment from public.order_fulfillment where order_id=p_order_id for update;
  if not found or v_fulfillment.supplier_status <> 'failed' then
    raise exception 'لا يمكن الاسترداد قبل تأكيد فشل المورد' using errcode='55000';
  end if;
  if v_order.status='completed' then
    raise exception 'الطلب مكتمل ولا يمكن استرداده بهذه الآلية' using errcode='55000';
  end if;

  select id into v_existing from public.wallet_transactions
   where order_id=p_order_id and transaction_type='order_refund'
   limit 1;
  if v_existing is not null then
    update public.order_fulfillment
       set refund_status='completed', refund_transaction_id=v_existing,
           dispatch_state='refunded', updated_at=now()
     where order_id=p_order_id;
    return jsonb_build_object('success',true,'already_refunded',true,'transaction_id',v_existing);
  end if;

  v_currency := v_order.payment_currency;
  v_amount := case when v_currency='USD' then v_order.total_price_usd
                   when v_currency='SYP' then v_order.total_price_syp else null end;
  if v_amount is null or v_amount <= 0 then
    raise exception 'قيمة الاسترداد غير صالحة' using errcode='22023';
  end if;

  update public.wallets
     set balance_usd = case when v_currency='USD' then balance_usd + v_amount else balance_usd end,
         balance_syp = case when v_currency='SYP' then balance_syp + v_amount else balance_syp end
   where user_id=v_order.user_id;
  if not found then raise exception 'محفظة الزبون غير موجودة' using errcode='P0002'; end if;

  insert into public.wallet_transactions(user_id,amount,currency,transaction_type,description,order_id)
  values(v_order.user_id,v_amount,v_currency,'order_refund',
    'استرداد طلب فشل لدى المورد #'||left(p_order_id::text,8)||' — '||left(btrim(p_reason),300),p_order_id)
  returning id into v_tx_id;

  select user_id into v_admin_id from public.admin_users order by created_at asc limit 1;

  update public.order_fulfillment
     set refund_status='completed', refund_transaction_id=v_tx_id,
         dispatch_state='refunded', failure_reason=left(btrim(p_reason),500), updated_at=now()
   where order_id=p_order_id;

  update public.orders set status='rejected' where id=p_order_id and status<>'completed';

  insert into public.order_status_events(order_id,old_status,new_status,customer_message,changed_by)
  values(p_order_id,v_order.status,'rejected',
    'تعذر تنفيذ الطلب وتمت إعادة المبلغ إلى محفظتك.',v_admin_id);

  insert into private.baran_supplier_events(supplier_id,order_id,event_type,severity,message,details)
  values(v_fulfillment.supplier_id,p_order_id,'refund','warning',
    'تمت إعادة مبلغ الطلب بعد تأكيد فشل المورد',
    jsonb_build_object('transaction_id',v_tx_id,'currency',v_currency,'amount',v_amount));

  return jsonb_build_object('success',true,'already_refunded',false,
    'transaction_id',v_tx_id,'amount',v_amount,'currency',v_currency);
end;
$function$;

revoke all on function public.baran_refund_failed_supplier_order(uuid,text) from public, anon, authenticated;
grant execute on function public.baran_refund_failed_supplier_order(uuid,text) to service_role;

create or replace function public.baran_admin_supplier_integration_data(p_admin_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_result jsonb;
begin
  if not exists(select 1 from public.admin_users where user_id=p_admin_id) then
    raise exception 'Administrator access required' using errcode='42501';
  end if;

  select jsonb_build_object(
    'configs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'supplier_id',c.supplier_id,'adapter_key',c.adapter_key,'api_base_url',c.api_base_url,
        'health_path',c.health_path,'balance_path',c.balance_path,'create_order_path',c.create_order_path,
        'order_status_path',c.order_status_path,'auth_secret_name',c.auth_secret_name,
        'auth_header_name',c.auth_header_name,'auth_prefix',c.auth_prefix,
        'low_balance_threshold',c.low_balance_threshold,'balance_currency',c.balance_currency,
        'integration_enabled',c.integration_enabled,'execution_enabled',c.execution_enabled,
        'connection_status',c.connection_status,'last_health_check_at',c.last_health_check_at,
        'last_balance_check_at',c.last_balance_check_at,'last_balance',c.last_balance,
        'last_error',c.last_error,'updated_at',c.updated_at
      )) from private.baran_supplier_api_configs c
    ),'[]'::jsonb),
    'attempts', coalesce((
      select jsonb_agg(to_jsonb(a) order by a.created_at desc)
      from (select id,order_id,supplier_id,attempt_number,attempt_status,supplier_reference,
                   http_status,error_code,error_message,started_at,completed_at,created_at
            from private.baran_supplier_order_attempts order by created_at desc limit 100) a
    ),'[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(to_jsonb(e) order by e.created_at desc)
      from (select id,supplier_id,order_id,event_type,severity,message,details,created_at
            from private.baran_supplier_events order by created_at desc limit 100) e
    ),'[]'::jsonb),
    'balances', coalesce((
      select jsonb_agg(to_jsonb(b) order by b.checked_at desc)
      from (select id,supplier_id,balance,currency,threshold,status,checked_at,details
            from private.baran_supplier_balance_snapshots order by checked_at desc limit 50) b
    ),'[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$function$;

revoke all on function public.baran_admin_supplier_integration_data(uuid) from public, anon, authenticated;
grant execute on function public.baran_admin_supplier_integration_data(uuid) to service_role;

create or replace function public.baran_admin_save_supplier_api_config(
  p_admin_id uuid,
  p_supplier_id uuid,
  p_adapter_key text,
  p_api_base_url text,
  p_health_path text,
  p_balance_path text,
  p_create_order_path text,
  p_order_status_path text,
  p_auth_secret_name text,
  p_auth_header_name text,
  p_auth_prefix text,
  p_low_balance_threshold numeric,
  p_balance_currency text,
  p_integration_enabled boolean
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_row private.baran_supplier_api_configs%rowtype;
begin
  if not exists(select 1 from public.admin_users where user_id=p_admin_id) then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  if p_supplier_id is null or not exists(select 1 from public.suppliers where id=p_supplier_id) then
    raise exception 'المورد غير موجود' using errcode='P0002';
  end if;
  if p_adapter_key not in ('pending','rtc_market','flow1st','generic_rest','custom') then
    raise exception 'نوع موصل المورد غير مدعوم' using errcode='22023';
  end if;
  if p_api_base_url is not null and (p_api_base_url !~ '^https://' or length(p_api_base_url)>500) then
    raise exception 'يجب أن يكون عنوان API آمناً ويبدأ بـ HTTPS' using errcode='22023';
  end if;
  if p_auth_secret_name is not null and p_auth_secret_name !~ '^[A-Z][A-Z0-9_]{2,99}$' then
    raise exception 'اسم سر الاتصال غير صالح' using errcode='22023';
  end if;
  if p_auth_header_name is null or p_auth_header_name !~ '^[A-Za-z0-9-]{1,64}$' then
    raise exception 'اسم ترويسة المصادقة غير صالح' using errcode='22023';
  end if;
  if p_auth_prefix is null or length(p_auth_prefix)>40 then
    raise exception 'بادئة المصادقة غير صالحة' using errcode='22023';
  end if;
  if p_low_balance_threshold is null or p_low_balance_threshold<0 or p_low_balance_threshold>100000000000 then
    raise exception 'حد تنبيه الرصيد غير صالح' using errcode='22023';
  end if;
  if p_balance_currency not in ('USD','SYP') then
    raise exception 'عملة الرصيد غير صالحة' using errcode='22023';
  end if;
  if exists(select 1 from unnest(array[p_health_path,p_balance_path,p_create_order_path,p_order_status_path]) x
            where x is not null and (x ~ '^https?://' or x ~ '\.\.' or length(x)>240)) then
    raise exception 'مسارات API يجب أن تكون نسبية وآمنة' using errcode='22023';
  end if;

  insert into private.baran_supplier_api_configs(
    supplier_id,adapter_key,api_base_url,health_path,balance_path,create_order_path,order_status_path,
    auth_secret_name,auth_header_name,auth_prefix,low_balance_threshold,balance_currency,
    integration_enabled,execution_enabled,connection_status,updated_by,updated_at
  ) values (
    p_supplier_id,p_adapter_key,nullif(btrim(p_api_base_url),''),nullif(btrim(p_health_path),''),
    nullif(btrim(p_balance_path),''),nullif(btrim(p_create_order_path),''),nullif(btrim(p_order_status_path),''),
    nullif(btrim(p_auth_secret_name),''),p_auth_header_name,p_auth_prefix,p_low_balance_threshold,p_balance_currency,
    coalesce(p_integration_enabled,false),false,
    case when coalesce(p_integration_enabled,false) then 'pending_credentials' else 'disabled' end,
    p_admin_id,now()
  )
  on conflict(supplier_id) do update set
    adapter_key=excluded.adapter_key,api_base_url=excluded.api_base_url,
    health_path=excluded.health_path,balance_path=excluded.balance_path,
    create_order_path=excluded.create_order_path,order_status_path=excluded.order_status_path,
    auth_secret_name=excluded.auth_secret_name,auth_header_name=excluded.auth_header_name,
    auth_prefix=excluded.auth_prefix,low_balance_threshold=excluded.low_balance_threshold,
    balance_currency=excluded.balance_currency,integration_enabled=excluded.integration_enabled,
    execution_enabled=false,connection_status=excluded.connection_status,
    last_error=null,updated_by=p_admin_id,updated_at=now()
  returning * into v_row;

  insert into private.baran_supplier_events(supplier_id,event_type,severity,message,details)
  values(p_supplier_id,'configuration','info','تم حفظ إعدادات الربط الأولية؛ التنفيذ التلقائي ما زال متوقفاً',
    jsonb_build_object('adapter_key',p_adapter_key,'integration_enabled',p_integration_enabled));
  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(p_admin_id,'supplier_api_config_save','supplier',p_supplier_id::text,
    jsonb_build_object('adapter_key',p_adapter_key,'integration_enabled',p_integration_enabled,
      'execution_enabled',false));
  return jsonb_build_object('supplier_id',v_row.supplier_id,'connection_status',v_row.connection_status,
    'integration_enabled',v_row.integration_enabled,'execution_enabled',v_row.execution_enabled,
    'auth_secret_name',v_row.auth_secret_name);
end;
$function$;

revoke all on function public.baran_admin_save_supplier_api_config(uuid,uuid,text,text,text,text,text,text,text,text,text,numeric,text,boolean)
  from public, anon, authenticated;
grant execute on function public.baran_admin_save_supplier_api_config(uuid,uuid,text,text,text,text,text,text,text,text,text,numeric,text,boolean)
  to service_role;
