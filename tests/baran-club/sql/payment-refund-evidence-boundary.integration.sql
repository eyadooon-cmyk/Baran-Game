\set ON_ERROR_STOP on
-- Reproduces the captured ShamCash webhook persistence boundary in disposable PostgreSQL.
-- It proves webhook intake is review-only and is not an order-refund settlement source.
-- No Supabase project, live webhook, wallet, order, or provider is contacted.

create schema if not exists private;
create table private.baran_payment_provider_controls (
  provider_key text primary key,
  integration_enabled boolean not null default false
);
insert into private.baran_payment_provider_controls(provider_key,integration_enabled)
values ('sham_cash',true)
on conflict(provider_key) do update set integration_enabled=excluded.integration_enabled;

create temporary table shamcash_test_baseline as
select
  (select count(*)::bigint from public.wallet_transactions) as wallet_transaction_count,
  (select count(*)::bigint from private.baran_payment_events) as payment_event_count;

create table private.baran_payment_events (
  id bigserial primary key,
  provider_key text not null,
  provider_event_id text not null,
  event_type text not null,
  processing_status text not null,
  payload_sha256 text not null,
  safe_details jsonb not null,
  intent_id uuid,
  deposit_request_id uuid,
  received_at timestamptz not null default now(),
  unique(provider_key,provider_event_id),
  check (processing_status='review_required')
);

create or replace function public.baran_receive_shamcash_webhook(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_enabled boolean;
  v_total integer;
  v_inserted integer := 0;
begin
  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'invalid_event_batch' using errcode='22023';
  end if;
  v_total := jsonb_array_length(p_rows);
  if v_total < 1 or v_total > 500 then
    raise exception 'invalid_event_count' using errcode='22023';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_rows) as x(
      provider_event_id text,
      event_type text,
      payload_sha256 text,
      safe_details jsonb
    )
    where coalesce(length(x.provider_event_id),0) not between 1 and 200
       or x.event_type not in ('transactions','invoice')
       or x.payload_sha256 !~ '^[a-f0-9]{64}$'
       or jsonb_typeof(x.safe_details) <> 'object'
  ) then
    raise exception 'invalid_event_row' using errcode='22023';
  end if;
  select c.integration_enabled into v_enabled
  from private.baran_payment_provider_controls c
  where c.provider_key='sham_cash';
  if coalesce(v_enabled,false) is not true then
    raise exception 'provider_integration_disabled' using errcode='55000';
  end if;
  insert into private.baran_payment_events(
    provider_key,provider_event_id,event_type,processing_status,payload_sha256,safe_details
  )
  select 'sham_cash',x.provider_event_id,x.event_type,'review_required',x.payload_sha256,x.safe_details
  from jsonb_to_recordset(p_rows) as x(
    provider_event_id text,
    event_type text,
    payload_sha256 text,
    safe_details jsonb
  )
  on conflict(provider_key,provider_event_id) do nothing;
  get diagnostics v_inserted = row_count;
  return jsonb_build_object(
    'received',v_total,
    'newly_recorded',v_inserted,
    'duplicates',v_total-v_inserted,
    'automatic_credit',false
  );
end;
$function$;

revoke all on function public.baran_receive_shamcash_webhook(jsonb) from public,anon,authenticated;
grant execute on function public.baran_receive_shamcash_webhook(jsonb) to service_role;

do $$
begin
  if has_function_privilege('anon','public.baran_receive_shamcash_webhook(jsonb)','EXECUTE')
     or has_function_privilege('authenticated','public.baran_receive_shamcash_webhook(jsonb)','EXECUTE')
     or not has_function_privilege('service_role','public.baran_receive_shamcash_webhook(jsonb)','EXECUTE') then
    raise exception 'FAIL: webhook RPC execute boundary is incorrect';
  end if;
end;
$$;

set role service_role;
do $webhook_test$
declare v_result jsonb;
begin
  v_result := public.baran_receive_shamcash_webhook(
    '[{"provider_event_id":"tx:synthetic-account:synthetic-tx-1","event_type":"transactions","payload_sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","safe_details":{"account_id":"synthetic-account","transaction_id":"synthetic-tx-1","direction":"in","amount":"10.00","currency":"USD"}}]'::jsonb
  );
  if v_result->>'automatic_credit'<>'false'
     or (v_result->>'received')::integer<>1
     or (v_result->>'newly_recorded')::integer<>1
     or (v_result->>'duplicates')::integer<>0 then
    raise exception 'FAIL: first webhook response did not explicitly remain review-only';
  end if;
end;
$webhook_test$;
reset role;

do $$
declare
  v_result jsonb;
begin
  if (select count(*) from private.baran_payment_events) <> (select payment_event_count + 1 from shamcash_test_baseline) then
    raise exception 'FAIL: webhook event was not recorded exactly once';
  end if;
  if exists (
    select 1 from private.baran_payment_events
    where provider_key<>'sham_cash'
       or processing_status<>'review_required'
       or intent_id is not null
       or deposit_request_id is not null
       or event_type not in ('transactions','invoice')
  ) then
    raise exception 'FAIL: webhook event was promoted to a settlement or linked to an order/deposit intent';
  end if;
  if (select count(*) from public.wallet_transactions) <> (select wallet_transaction_count from shamcash_test_baseline) then
    raise exception 'FAIL: webhook intake changed wallet transactions';
  end if;
  if (select count(*) from information_schema.columns
      where table_schema='private' and table_name='baran_payment_events'
        and column_name in ('order_id','settled_at','settled_amount')) <> 0 then
    raise exception 'FAIL: review-only webhook ledger unexpectedly exposes settlement fields';
  end if;
end;
$$;

set role service_role;
do $webhook_test$
declare v_result jsonb;
begin
  v_result := public.baran_receive_shamcash_webhook(
    '[{"provider_event_id":"tx:synthetic-account:synthetic-tx-1","event_type":"transactions","payload_sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","safe_details":{"account_id":"synthetic-account","transaction_id":"synthetic-tx-1","direction":"in","amount":"10.00","currency":"USD"}}]'::jsonb
  );
  if v_result->>'automatic_credit'<>'false'
     or (v_result->>'received')::integer<>1
     or (v_result->>'newly_recorded')::integer<>0
     or (v_result->>'duplicates')::integer<>1 then
    raise exception 'FAIL: duplicate webhook replay was not idempotent and review-only';
  end if;
end;
$webhook_test$;
reset role;

do $$
begin
  if (select count(*) from private.baran_payment_events) <> (select payment_event_count + 1 from shamcash_test_baseline) then
    raise exception 'FAIL: duplicate webhook replay created a second event';
  end if;
  update private.baran_payment_provider_controls
    set integration_enabled=false where provider_key='sham_cash';
end;
$$;

set role service_role;
do $$
begin
  begin
    perform public.baran_receive_shamcash_webhook(
      '[{"provider_event_id":"tx:synthetic-account:synthetic-tx-2","event_type":"transactions","payload_sha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","safe_details":{"account_id":"synthetic-account","transaction_id":"synthetic-tx-2"}}]'::jsonb
    );
    raise exception 'FAIL: disabled webhook provider was accepted';
  exception when sqlstate '55000' then
    if sqlerrm<>'provider_integration_disabled' then raise; end if;
  end;
end;
$$;
reset role;

do $$
begin
  if (select count(*) from private.baran_payment_events) <> (select payment_event_count + 1 from shamcash_test_baseline) then
    raise exception 'FAIL: disabled provider wrote an event';
  end if;
end;
$$;

select 'ShamCash webhook review-only / no automatic refund-settlement evidence: PASS' as result;
