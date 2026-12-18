\set ON_ERROR_STOP on
-- Exact live production RPC definitions captured by read-only pg_get_functiondef on 2026-12-18.
-- Disposable PostgreSQL only. No Supabase/production writes and no supplier calls.

create schema if not exists private;
alter table public.orders add column if not exists quantity integer not null default 1,
 add column if not exists payment_currency text not null default 'USD',
 add column if not exists total_price_syp numeric(20,6) not null default 0,
 add column if not exists exchange_rate numeric(20,6) not null default 15000;
alter table public.order_fulfillment add column if not exists supplier_id uuid,
 add column if not exists supplier_order_uuid uuid, add column if not exists supplier_reference text,
 add column if not exists supplier_unit_cost numeric(20,8), add column if not exists next_retry_at timestamptz,
 add column if not exists failure_reason text, add column if not exists updated_at timestamptz not null default now();
alter table public.order_fulfillment alter column supplier_total_cost type numeric(20,8)
 using supplier_total_cost::numeric(20,8);
alter table public.wallet_transactions alter column id set default gen_random_uuid(),
 add column if not exists description text not null default '';
create table if not exists public.wallets(user_id uuid primary key references auth.users(id),
 balance_usd numeric(20,6) not null default 0,balance_syp numeric(20,6) not null default 0);
create table if not exists public.admin_users(user_id uuid primary key references auth.users(id),created_at timestamptz not null default now());
create table if not exists public.order_status_events(id bigserial primary key,order_id uuid not null references public.orders(id),
 old_status text,new_status text,customer_message text,changed_by uuid);
create table if not exists private.baran_supplier_order_attempts(id uuid primary key default gen_random_uuid(),
 order_id uuid not null references public.orders(id),supplier_id uuid not null,attempt_number integer not null,
 attempt_status text not null,supplier_order_uuid uuid not null,supplier_reference text,http_status integer,
 error_message text,completed_at timestamptz);
create table if not exists private.baran_supplier_events(id uuid primary key default gen_random_uuid(),
 supplier_id uuid,order_id uuid,event_type text not null,severity text not null,message text not null,
 details jsonb not null default '{}'::jsonb);
create unique index if not exists wallet_transactions_one_order_refund on public.wallet_transactions(order_id)
 where order_id is not null and transaction_type='order_refund';

create or replace function public.baran_refund_failed_supplier_order(p_order_id uuid,
 p_reason text default 'تعذر تنفيذ الطلب لدى المورد') returns jsonb
language plpgsql security definer set search_path=''
as $function$
declare
 v_order public.orders%rowtype; v_fulfillment public.order_fulfillment%rowtype;
 v_existing uuid; v_amount numeric; v_currency text; v_tx_id uuid; v_admin_id uuid;
begin
 if p_order_id is null or length(btrim(coalesce(p_reason,'')))<3 or length(p_reason)>500 then
  raise exception 'بيانات الاسترداد غير صحيحة' using errcode='22023'; end if;
 select * into v_order from public.orders where id=p_order_id for update;
 if not found then raise exception 'الطلب غير موجود' using errcode='P0002'; end if;
 select * into v_fulfillment from public.order_fulfillment where order_id=p_order_id for update;
 if not found or v_fulfillment.supplier_status<>'failed' then
  raise exception 'لا يمكن الاسترداد قبل تأكيد فشل المورد' using errcode='55000'; end if;
 if v_order.status='completed' then raise exception 'الطلب مكتمل ولا يمكن استرداده بهذه الآلية' using errcode='55000'; end if;
 select id into v_existing from public.wallet_transactions
  where order_id=p_order_id and transaction_type='order_refund' limit 1;
 if v_existing is not null then
  update public.order_fulfillment set refund_status='completed',refund_transaction_id=v_existing,
   dispatch_state='refunded',updated_at=now() where order_id=p_order_id;
  return jsonb_build_object('success',true,'already_refunded',true,'transaction_id',v_existing);
 end if;
 v_currency:=v_order.payment_currency;
 v_amount:=case when v_currency='USD' then v_order.total_price_usd
  when v_currency='SYP' then v_order.total_price_syp else null end;
 if v_amount is null or v_amount<=0 then raise exception 'قيمة الاسترداد غير صالحة' using errcode='22023'; end if;
 update public.wallets set balance_usd=case when v_currency='USD' then balance_usd+v_amount else balance_usd end,
  balance_syp=case when v_currency='SYP' then balance_syp+v_amount else balance_syp end
  where user_id=v_order.user_id;
 if not found then raise exception 'محفظة الزبون غير موجودة' using errcode='P0002'; end if;
 insert into public.wallet_transactions(user_id,amount,currency,transaction_type,description,order_id)
 values(v_order.user_id,v_amount,v_currency,'order_refund',
  'استرداد طلب فشل لدى المورد #'||left(p_order_id::text,8)||' — '||left(btrim(p_reason),300),p_order_id)
 returning id into v_tx_id;
 select user_id into v_admin_id from public.admin_users order by created_at asc limit 1;
 update public.order_fulfillment set refund_status='completed',refund_transaction_id=v_tx_id,
  dispatch_state='refunded',failure_reason=left(btrim(p_reason),500),updated_at=now() where order_id=p_order_id;
 update public.orders set status='rejected' where id=p_order_id and status<>'completed';
 insert into public.order_status_events(order_id,old_status,new_status,customer_message,changed_by)
 values(p_order_id,v_order.status,'rejected','تعذر تنفيذ الطلب وتمت إعادة المبلغ إلى محفظتك.',v_admin_id);
 insert into private.baran_supplier_events(supplier_id,order_id,event_type,severity,message,details)
 values(v_fulfillment.supplier_id,p_order_id,'refund','warning','تمت إعادة مبلغ الطلب بعد تأكيد فشل المورد',
  jsonb_build_object('transaction_id',v_tx_id,'currency',v_currency,'amount',v_amount));
 return jsonb_build_object('success',true,'already_refunded',false,'transaction_id',v_tx_id,'amount',v_amount,'currency',v_currency);
end;
$function$;

create or replace function public.baran_supplier_finalize_order(p_order_id uuid,p_result text,
 p_supplier_reference text default null,p_supplier_unit_cost numeric default null,
 p_cost_currency text default null,p_reason text default null) returns jsonb
language plpgsql security definer set search_path=''
as $function$
declare
 v_order public.orders%rowtype; v_f public.order_fulfillment%rowtype; v_total_cost numeric;
 v_refund jsonb; v_attempt_id uuid; v_attempt_uuid uuid; v_attempt_status text;
begin
 if p_order_id is null or p_result not in ('succeeded','failed','unknown') then
  raise exception 'نتيجة المورد غير صالحة' using errcode='22023'; end if;
 select * into v_order from public.orders where id=p_order_id for update;
 if not found then raise exception 'الطلب غير موجود' using errcode='P0002'; end if;
 select * into v_f from public.order_fulfillment where order_id=p_order_id for update;
 if not found or v_f.supplier_id is null or v_f.supplier_order_uuid is null then
  raise exception 'لا توجد هوية مورد موثقة لهذا الطلب' using errcode='55000'; end if;
 select a.id,a.supplier_order_uuid,a.attempt_status into v_attempt_id,v_attempt_uuid,v_attempt_status
  from private.baran_supplier_order_attempts a where a.order_id=p_order_id and a.supplier_id=v_f.supplier_id
  order by a.attempt_number desc limit 1 for update;
 if v_attempt_id is null or v_attempt_uuid is distinct from v_f.supplier_order_uuid then
  raise exception 'محاولة المورد لا تطابق UUID المسجل للطلب' using errcode='55000'; end if;
 if v_attempt_status='succeeded' and p_result<>'succeeded' then
  raise exception 'تم تسجيل نجاح المورد مسبقاً ولا يمكن تحويل الطلب إلى فشل' using errcode='55000'; end if;
 if v_f.refund_status='completed' or v_f.dispatch_state='refunded' then
  return jsonb_build_object('success',true,'duplicate',true,'result','refunded'); end if;
 if v_order.status='completed' then return jsonb_build_object('success',true,'duplicate',true,'result','succeeded'); end if;
 if p_result='unknown' then
  update private.baran_supplier_order_attempts set attempt_status='unknown',
   error_message=left(coalesce(p_reason,'نتيجة المورد غير محسومة'),500) where id=v_attempt_id;
  update public.order_fulfillment set supplier_status='processing',dispatch_state='awaiting_result',
   next_retry_at=now()+interval '1 minute',failure_reason=left(coalesce(p_reason,'بانتظار تأكيد المورد'),500),
   updated_at=now() where order_id=p_order_id;
  if v_order.status<>'awaiting_supplier' then
   update public.orders set status='awaiting_supplier' where id=p_order_id;
   insert into public.order_status_events(order_id,old_status,new_status,customer_message)
   values(p_order_id,v_order.status,'awaiting_supplier','نتيجة المورد غير محسومة؛ نتحقق من العملية قبل أي إعادة إرسال أو استرداد.');
  end if;
  return jsonb_build_object('success',true,'result','unknown','refunded',false,
   'message','تم تعليق الطلب للتحقق. لم يتم استرداد المبلغ أو إعادة الإرسال.');
 elsif p_result='failed' then
  update private.baran_supplier_order_attempts set attempt_status='failed',
   supplier_reference=nullif(btrim(coalesce(p_supplier_reference,'')),''),
   error_message=left(coalesce(p_reason,'أكد المورد فشل التنفيذ'),500),completed_at=now() where id=v_attempt_id;
  update public.order_fulfillment set supplier_status='failed',dispatch_state='failed',refund_status='pending',
   failure_reason=left(coalesce(p_reason,'أكد المورد فشل التنفيذ'),500),updated_at=now() where order_id=p_order_id;
  v_refund:=public.baran_refund_failed_supplier_order(p_order_id,coalesce(p_reason,'أكد المورد فشل التنفيذ'));
  return jsonb_build_object('success',true,'result','failed','refund',v_refund);
 else
  if p_supplier_reference is null or length(btrim(p_supplier_reference))<1 or length(p_supplier_reference)>160
   or p_supplier_unit_cost is null or p_supplier_unit_cost<0 or p_cost_currency not in ('USD','SYP')
   or coalesce(v_order.exchange_rate,0)<=0 then
   raise exception 'بيانات نجاح المورد أو تكلفة التنفيذ غير مكتملة' using errcode='22023'; end if;
  v_total_cost:=round(p_supplier_unit_cost*v_order.quantity,8);
  update private.baran_supplier_order_attempts set attempt_status='succeeded',supplier_reference=p_supplier_reference,
   http_status=200,error_message=null,completed_at=now() where id=v_attempt_id;
  update public.order_fulfillment set supplier_reference=p_supplier_reference,supplier_status='completed',
   supplier_unit_cost=p_supplier_unit_cost,supplier_total_cost=v_total_cost,supplier_cost_currency=p_cost_currency,
   supplier_cost_exchange_rate=v_order.exchange_rate,dispatch_state='succeeded',refund_status='not_required',
   next_retry_at=null,failure_reason=null,updated_at=now() where order_id=p_order_id;
  update public.orders set status='completed' where id=p_order_id;
  insert into public.order_status_events(order_id,old_status,new_status,customer_message)
  values(p_order_id,v_order.status,'completed','تم تنفيذ طلبك بنجاح لدى المورد.');
  return jsonb_build_object('success',true,'result','succeeded','supplier_reference',p_supplier_reference,
   'supplier_total_cost',v_total_cost,'cost_currency',p_cost_currency);
 end if;
end;
$function$;

revoke all on function public.baran_refund_failed_supplier_order(uuid,text) from public,anon,authenticated;
grant execute on function public.baran_refund_failed_supplier_order(uuid,text) to service_role;
revoke all on function public.baran_supplier_finalize_order(uuid,text,text,numeric,text,text) from public,anon,authenticated;
grant execute on function public.baran_supplier_finalize_order(uuid,text,text,numeric,text,text) to service_role;

insert into auth.users(id) values
 ('00000000-0000-0000-0000-000000000021'),('00000000-0000-0000-0000-000000000022')
on conflict do nothing;
insert into public.wallets(user_id,balance_usd,balance_syp) values
 ('00000000-0000-0000-0000-000000000021',10,0),('00000000-0000-0000-0000-000000000022',10,0)
on conflict do nothing;
insert into public.admin_users(user_id) values ('00000000-0000-0000-0000-000000000022') on conflict do nothing;
insert into public.orders(id,user_id,product_code,status,total_price_usd,quantity,payment_currency,total_price_syp,exchange_rate) values
 ('21000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000021','TEST-GAME','awaiting_supplier',5,2,'USD',75000,15000),
 ('21000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000021','TEST-GAME','awaiting_supplier',3,1,'USD',45000,15000),
 ('21000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000022','TEST-GAME','awaiting_supplier',4.25,1,'USD',63750,15000),
 ('21000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000022','TEST-GAME','awaiting_supplier',2,1,'USD',30000,15000);
insert into public.order_fulfillment(order_id,supplier_status,dispatch_state,refund_status,refund_transaction_id,
 supplier_total_cost,supplier_cost_currency,supplier_cost_exchange_rate,supplier_id,supplier_order_uuid) values
 ('21000000-0000-0000-0000-000000000001','sent','sending','not_required',null,0,'USD',15000,'31000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000001'),
 ('21000000-0000-0000-0000-000000000002','sent','sending','not_required',null,0,'USD',15000,'31000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000002'),
 ('21000000-0000-0000-0000-000000000003','sent','sending','not_required',null,0,'USD',15000,'31000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000003'),
 ('21000000-0000-0000-0000-000000000004','sent','sending','not_required',null,0,'USD',15000,'31000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000099');
insert into private.baran_supplier_order_attempts(id,order_id,supplier_id,attempt_number,attempt_status,supplier_order_uuid) values
 ('51000000-0000-0000-0000-000000000001','21000000-0000-0000-0000-000000000001','31000000-0000-0000-0000-000000000001',1,'sent','41000000-0000-0000-0000-000000000001'),
 ('51000000-0000-0000-0000-000000000002','21000000-0000-0000-0000-000000000002','31000000-0000-0000-0000-000000000001',1,'sent','41000000-0000-0000-0000-000000000002'),
 ('51000000-0000-0000-0000-000000000003','21000000-0000-0000-0000-000000000003','31000000-0000-0000-0000-000000000001',1,'sent','41000000-0000-0000-0000-000000000003'),
 ('51000000-0000-0000-0000-000000000004','21000000-0000-0000-0000-000000000004','31000000-0000-0000-0000-000000000001',1,'sent','41000000-0000-0000-0000-000000000099');

grant usage on schema private to service_role;
grant select,insert,update on private.baran_supplier_order_attempts,private.baran_supplier_events to service_role;
grant select,insert,update on public.orders,public.order_fulfillment,public.wallet_transactions,public.wallets,public.order_status_events,public.admin_users to service_role;
do $acl$ begin
 if not has_function_privilege('service_role','public.baran_supplier_finalize_order(uuid,text,text,numeric,text,text)','EXECUTE')
 or not has_function_privilege('service_role','public.baran_refund_failed_supplier_order(uuid,text)','EXECUTE')
 or has_function_privilege('authenticated','public.baran_supplier_finalize_order(uuid,text,text,numeric,text,text)','EXECUTE')
 or has_function_privilege('anon','public.baran_refund_failed_supplier_order(uuid,text)','EXECUTE') then
 raise exception 'FAIL: production settlement RPC ACL is not service-role-only'; end if;
end $acl$;

set role service_role;
do $$
declare v jsonb; v_before numeric; v_refund_count integer;
begin
 v:=public.baran_supplier_finalize_order('21000000-0000-0000-0000-000000000001','succeeded','SUPPLIER-ORDER-1',1.23456789,'USD',null);
 if v->>'result'<>'succeeded'
 or (select status from public.orders where id='21000000-0000-0000-0000-000000000001')<>'completed'
 or (select supplier_total_cost from public.order_fulfillment where order_id='21000000-0000-0000-0000-000000000001')<>2.46913578
 or (select attempt_status from private.baran_supplier_order_attempts where order_id='21000000-0000-0000-0000-000000000001')<>'succeeded'
 then raise exception 'FAIL: success finalization did not persist authoritative settlement'; end if;
 v:=public.baran_supplier_finalize_order('21000000-0000-0000-0000-000000000001','succeeded','SUPPLIER-ORDER-1',1.23456789,'USD',null);
 if v->>'duplicate'<>'true' then raise exception 'FAIL: successful finalization replay not idempotent'; end if;
 begin
  perform public.baran_supplier_finalize_order('21000000-0000-0000-0000-000000000001','failed',null,null,null,'contradictory failure');
  raise exception 'FAIL: completed supplier attempt was changed to failed';
 exception when others then if sqlerrm='FAIL: completed supplier attempt was changed to failed' then raise; end if; end;

 select balance_usd into v_before from public.wallets where user_id='00000000-0000-0000-0000-000000000021';
 v:=public.baran_supplier_finalize_order('21000000-0000-0000-0000-000000000002','unknown',null,null,null,'ambiguous supplier response');
 if v->>'result'<>'unknown'
 or (select dispatch_state from public.order_fulfillment where order_id='21000000-0000-0000-0000-000000000002')<>'awaiting_result'
 or (select attempt_status from private.baran_supplier_order_attempts where order_id='21000000-0000-0000-0000-000000000002')<>'unknown'
 or (select balance_usd from public.wallets where user_id='00000000-0000-0000-0000-000000000021')<>v_before
 or exists(select 1 from public.wallet_transactions where order_id='21000000-0000-0000-0000-000000000002' and transaction_type='order_refund')
 then raise exception 'FAIL: unknown result incorrectly refunded or mutated wallet'; end if;

 v:=public.baran_supplier_finalize_order('21000000-0000-0000-0000-000000000003','failed',null,null,null,'supplier confirmed failure');
 if v->>'result'<>'failed'
 or (select status from public.orders where id='21000000-0000-0000-0000-000000000003')<>'rejected'
 or (select refund_status from public.order_fulfillment where order_id='21000000-0000-0000-0000-000000000003')<>'completed'
 or (select dispatch_state from public.order_fulfillment where order_id='21000000-0000-0000-0000-000000000003')<>'refunded'
 or (select balance_usd from public.wallets where user_id='00000000-0000-0000-0000-000000000022')<>14.25
 then raise exception 'FAIL: failed supplier finalization did not issue exact refund'; end if;
 select count(*) into v_refund_count from public.wallet_transactions where order_id='21000000-0000-0000-0000-000000000003' and transaction_type='order_refund';
 if v_refund_count<>1 then raise exception 'FAIL: expected one refund transaction, got %',v_refund_count; end if;
 v:=public.baran_supplier_finalize_order('21000000-0000-0000-0000-000000000003','failed',null,null,null,'duplicate failure callback');
 select count(*) into v_refund_count from public.wallet_transactions where order_id='21000000-0000-0000-0000-000000000003' and transaction_type='order_refund';
 if v->>'duplicate'<>'true' or v_refund_count<>1
 or (select balance_usd from public.wallets where user_id='00000000-0000-0000-0000-000000000022')<>14.25
 then raise exception 'FAIL: duplicate failure callback refunded twice'; end if;

 begin
  perform public.baran_supplier_finalize_order('21000000-0000-0000-0000-000000000004','succeeded','SUPPLIER-ORDER-4',1,'USD',null);
  raise exception 'FAIL: mismatched supplier UUID was accepted';
 exception when others then if sqlerrm='FAIL: mismatched supplier UUID was accepted' then raise; end if; end;
 if (select status from public.orders where id='21000000-0000-0000-0000-000000000004')<>'awaiting_supplier'
 or (select attempt_status from private.baran_supplier_order_attempts where order_id='21000000-0000-0000-0000-000000000004')<>'sent'
 then raise exception 'FAIL: mismatched supplier UUID changed order state'; end if;
end;
$$;
reset role;
select 'BARAN live production settlement + refund RPC contract: PASS' as result;
