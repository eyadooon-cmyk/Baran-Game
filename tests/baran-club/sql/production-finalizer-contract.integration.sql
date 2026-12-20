\set ON_ERROR_STOP on
-- Exact live production RPC definitions captured by read-only pg_get_functiondef on 2026-12-18.
-- Disposable PostgreSQL only. No Supabase/production writes and no supplier calls.

create schema if not exists private;
alter table public.orders add column if not exists quantity integer not null default 1,
 add column if not exists payment_currency text not null default 'USD',
 add column if not exists total_price_syp numeric(20,6) not null default 0,
 add column if not exists exchange_rate numeric(20,6) not null default 15000,
 add column if not exists catalog_fulfillment_class text not null default 'automatic_supplier'
   check (catalog_fulfillment_class in ('automatic_supplier','manual_only','review_required'));
-- Reconcile any check constraint inherited from the disposable schema bootstrap.
-- IF NOT EXISTS above does not widen a constraint already attached to the column.
alter table public.orders drop constraint if exists orders_catalog_fulfillment_class_check;
alter table public.orders add constraint orders_catalog_fulfillment_class_check
 check (catalog_fulfillment_class in ('automatic_supplier','manual_only','review_required'));
-- Disposable-only relaxation to prove legacy NULL snapshots fail closed in the core engine.
alter table public.orders alter column catalog_fulfillment_class drop not null;
alter table public.products add column if not exists catalog_fulfillment_class text not null default 'automatic_supplier';
alter table public.products drop constraint if exists products_catalog_fulfillment_class_check;
alter table public.products add constraint products_catalog_fulfillment_class_check
 check (catalog_fulfillment_class in ('automatic_supplier','manual_only','review_required'));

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

-- Exact production completed-order finance trigger captured read-only.
alter table public.products add column if not exists name text not null default 'Test game',
 add column if not exists catalog_fulfillment_class text not null default 'automatic_supplier'
   check (catalog_fulfillment_class in ('automatic_supplier','manual_only','review_required'));
create table if not exists public.admin_finance_entries (
 id uuid primary key default gen_random_uuid(),
 entry_type text not null,title text not null,product_name text not null,quantity integer not null,
 unit_sale_price numeric not null,unit_cost_price numeric not null,
 amount numeric not null,cost_amount numeric not null,currency text not null,
 created_by uuid not null,order_id uuid
);
create unique index if not exists admin_finance_entries_one_order_currency
 on public.admin_finance_entries(order_id,currency) where order_id is not null;
create table if not exists public.admin_audit_log (
 id bigserial primary key,admin_id uuid not null,action text not null,
 entity_type text not null,entity_id text not null,details jsonb not null default '{}'::jsonb
);
insert into public.products(product_code,category,name)
values('TEST-GAME','game','Test game')
on conflict(product_code) do update set category='game',name='Test game';

create or replace function public.baran_sync_completed_order_finance()
returns trigger language plpgsql security definer set search_path=''
as $function$
DECLARE
  v_f public.order_fulfillment%rowtype;
  v_admin_id uuid;
  v_product_name text;
  v_product_category text;
  v_rate numeric;
  v_cost_usd numeric;
  v_cost_syp numeric;
  v_sale_usd numeric;
  v_sale_syp numeric;
  v_usd_scale integer;
BEGIN
  IF tg_op = 'UPDATE' AND old.status = 'completed' AND new.status <> 'completed' THEN
    RAISE EXCEPTION 'لا يمكن تغيير طلب مكتمل بعد ترحيله للحسابات المالية. يلزم إجراء تسوية مالية منفصلة.';
  END IF;
  IF new.status <> 'completed' THEN RETURN new; END IF;
  SELECT * INTO v_f FROM public.order_fulfillment WHERE order_id = new.id FOR UPDATE;
  IF NOT FOUND OR v_f.supplier_total_cost IS NULL
     OR v_f.supplier_cost_currency NOT IN ('USD','SYP')
     OR coalesce(v_f.supplier_cost_exchange_rate,0) <= 0 THEN
    RAISE EXCEPTION 'سجّل تكلفة المورد وعملة التكلفة وسعر الصرف قبل إكمال الطلب.';
  END IF;
  SELECT user_id INTO v_admin_id FROM public.admin_users
  ORDER BY created_at ASC NULLS LAST LIMIT 1;
  IF v_admin_id IS NULL THEN RAISE EXCEPTION 'تعذر تحديد حساب المدير لترحيل الحركة المالية.'; END IF;
  SELECT p.name,p.category INTO v_product_name,v_product_category
  FROM public.products p WHERE p.product_code = new.product_code LIMIT 1;
  v_product_name := coalesce(v_product_name, new.product_code);
  v_usd_scale := CASE WHEN v_product_category='telecom' THEN 8 ELSE 2 END;
  v_rate := v_f.supplier_cost_exchange_rate;
  IF v_f.supplier_cost_currency = 'USD' THEN
    v_cost_usd := round(v_f.supplier_total_cost,v_usd_scale);
    v_cost_syp := round(v_f.supplier_total_cost * v_rate,2);
  ELSE
    v_cost_syp := round(v_f.supplier_total_cost,2);
    v_cost_usd := round(v_f.supplier_total_cost / v_rate,v_usd_scale);
  END IF;
  v_sale_usd := round(coalesce(new.total_price_usd,0),v_usd_scale);
  v_sale_syp := round(coalesce(new.total_price_syp,0),2);
  IF v_sale_usd <= 0 OR v_sale_syp <= 0 THEN
    RAISE EXCEPTION 'أسعار الطلب بالدولار والليرة غير مكتملة؛ لم يتم ترحيل الربح.';
  END IF;
  INSERT INTO public.admin_finance_entries(
    entry_type,title,product_name,quantity,unit_sale_price,unit_cost_price,
    amount,cost_amount,currency,created_by,order_id
  )
  VALUES
    ('sale','بيع طلب مكتمل #' || left(new.id::text,8),v_product_name,new.quantity,
     round(v_sale_usd / new.quantity,8),round(v_cost_usd / new.quantity,8),
     v_sale_usd,v_cost_usd,'USD',v_admin_id,new.id),
    ('sale','بيع طلب مكتمل #' || left(new.id::text,8),v_product_name,new.quantity,
     round(v_sale_syp / new.quantity,8),round(v_cost_syp / new.quantity,8),
     v_sale_syp,v_cost_syp,'SYP',v_admin_id,new.id)
  ON CONFLICT (order_id,currency) WHERE order_id IS NOT NULL DO NOTHING;
  INSERT INTO public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  VALUES(v_admin_id,'order_finance_auto_post','order',new.id::text,
    jsonb_build_object('usd_sale',v_sale_usd,'usd_cost',v_cost_usd,
      'syp_sale',v_sale_syp,'syp_cost',v_cost_syp));
  RETURN new;
END;
$function$;
drop trigger if exists baran_sync_completed_order_finance on public.orders;
create trigger baran_sync_completed_order_finance
before update on public.orders
for each row execute function public.baran_sync_completed_order_finance();

create table if not exists private.baran_club_order_discount_allocations (
 order_id uuid primary key references public.orders(id),
 gross_amount_usd numeric(20,8) not null,
 discount_amount_usd numeric(20,8) not null,
 net_amount_usd numeric(20,8) not null,
 gross_amount_syp numeric(20,2) not null,
 discount_amount_syp numeric(20,2) not null,
 net_amount_syp numeric(20,2) not null,
 fx_snapshot numeric(20,6) not null,
 check (gross_amount_usd-discount_amount_usd=net_amount_usd),
 check (gross_amount_syp-discount_amount_syp=net_amount_syp)
);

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
 ('00000000-0000-0000-0000-000000000021'),('00000000-0000-0000-0000-000000000022'),('00000000-0000-0000-0000-000000000023'),('00000000-0000-0000-0000-000000000024')
on conflict do nothing;
insert into public.wallets(user_id,balance_usd,balance_syp) values
 ('00000000-0000-0000-0000-000000000021',10,0),('00000000-0000-0000-0000-000000000022',10,0),('00000000-0000-0000-0000-000000000023',10,0),('00000000-0000-0000-0000-000000000024',10,0)
on conflict do nothing;
insert into public.admin_users(user_id) values ('00000000-0000-0000-0000-000000000022') on conflict do nothing;
insert into public.orders(id,user_id,product_code,status,total_price_usd,quantity,payment_currency,total_price_syp,exchange_rate) values
 ('21000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000023','TEST-GAME','awaiting_supplier',5,2,'USD',75000,15000),
 ('21000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000021','TEST-GAME','awaiting_supplier',3,1,'USD',45000,15000),
 ('21000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000022','TEST-GAME','awaiting_supplier',4.25,1,'USD',63750,15000),
 ('21000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000022','TEST-GAME','awaiting_supplier',2,1,'USD',30000,15000);
insert into public.orders(id,user_id,product_code,status,total_price_usd,quantity,payment_currency,total_price_syp,exchange_rate) values
 ('22000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000024','TEST-GAME','awaiting_supplier',4,2,'USD',60000,15000);
insert into public.orders(id,user_id,product_code,status,total_price_usd,quantity,payment_currency,total_price_syp,exchange_rate) values
 ('22000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000021','TEST-GAME','awaiting_supplier',4,2,'USD',60000,15000);
insert into private.baran_club_order_discount_allocations(
 order_id,gross_amount_usd,discount_amount_usd,net_amount_usd,
 gross_amount_syp,discount_amount_syp,net_amount_syp,fx_snapshot
) values (
 '22000000-0000-0000-0000-000000000005',5,1,4,75000,15000,60000,15000
), (
 '22000000-0000-0000-0000-000000000006',5,1,4,75000,15000,60000,15000
);
insert into public.order_fulfillment(order_id,supplier_status,dispatch_state,refund_status,refund_transaction_id,
 supplier_total_cost,supplier_cost_currency,supplier_cost_exchange_rate,supplier_id,supplier_order_uuid) values
 ('21000000-0000-0000-0000-000000000001','sent','sending','not_required',null,0,'USD',15000,'31000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000001'),
 ('21000000-0000-0000-0000-000000000002','sent','sending','not_required',null,0,'USD',15000,'31000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000002'),
 ('21000000-0000-0000-0000-000000000003','sent','sending','not_required',null,0,'USD',15000,'31000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000003'),
 ('21000000-0000-0000-0000-000000000004','sent','sending','not_required',null,0,'USD',15000,'31000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000099');
insert into public.order_fulfillment(order_id,supplier_status,dispatch_state,refund_status,refund_transaction_id,
 supplier_total_cost,supplier_cost_currency,supplier_cost_exchange_rate,supplier_id,supplier_order_uuid) values
 ('22000000-0000-0000-0000-000000000005','sent','sending','not_required',null,0,'USD',15000,
  '31000000-0000-0000-0000-000000000001','42000000-0000-0000-0000-000000000005');
insert into public.order_fulfillment(order_id,supplier_status,dispatch_state,refund_status,refund_transaction_id,
 supplier_total_cost,supplier_cost_currency,supplier_cost_exchange_rate,supplier_id,supplier_order_uuid) values
 ('22000000-0000-0000-0000-000000000006','sent','sending','not_required',null,0,'USD',15000,
  '31000000-0000-0000-0000-000000000001','42000000-0000-0000-0000-000000000006');
insert into private.baran_supplier_order_attempts(id,order_id,supplier_id,attempt_number,attempt_status,supplier_order_uuid) values
 ('51000000-0000-0000-0000-000000000001','21000000-0000-0000-0000-000000000001','31000000-0000-0000-0000-000000000001',1,'sent','41000000-0000-0000-0000-000000000001'),
 ('51000000-0000-0000-0000-000000000002','21000000-0000-0000-0000-000000000002','31000000-0000-0000-0000-000000000001',1,'sent','41000000-0000-0000-0000-000000000002'),
 ('51000000-0000-0000-0000-000000000003','21000000-0000-0000-0000-000000000003','31000000-0000-0000-0000-000000000001',1,'sent','41000000-0000-0000-0000-000000000003'),
 ('51000000-0000-0000-0000-000000000004','21000000-0000-0000-0000-000000000004','31000000-0000-0000-0000-000000000001',1,'sent','41000000-0000-0000-0000-000000000004');
insert into private.baran_supplier_order_attempts(id,order_id,supplier_id,attempt_number,attempt_status,supplier_order_uuid) values
 ('52000000-0000-0000-0000-000000000005','22000000-0000-0000-0000-000000000005','31000000-0000-0000-0000-000000000001',1,'sent','42000000-0000-0000-0000-000000000005');
insert into private.baran_supplier_order_attempts(id,order_id,supplier_id,attempt_number,attempt_status,supplier_order_uuid) values
 ('52000000-0000-0000-0000-000000000006','22000000-0000-0000-0000-000000000006','31000000-0000-0000-0000-000000000001',1,'sent','42000000-0000-0000-0000-000000000006');

grant usage on schema private to service_role;
grant select,insert,update on private.baran_supplier_order_attempts,private.baran_supplier_events to service_role;
grant select,insert,update on public.orders,public.order_fulfillment,public.wallet_transactions,public.wallets,public.order_status_events,public.admin_users to service_role;
grant select,insert,update on public.admin_finance_entries,public.admin_audit_log,public.products to service_role;
grant select,insert,update on private.baran_club_order_discount_allocations to service_role;
do $acl$ begin
 if not has_function_privilege('service_role','public.baran_supplier_finalize_order(uuid,text,text,numeric,text,text)','EXECUTE')
 or not has_function_privilege('service_role','public.baran_refund_failed_supplier_order(uuid,text)','EXECUTE')
 or has_function_privilege('authenticated','public.baran_supplier_finalize_order(uuid,text,text,numeric,text,text)','EXECUTE')
 or has_function_privilege('anon','public.baran_refund_failed_supplier_order(uuid,text)','EXECUTE') then
 raise exception 'FAIL: production settlement RPC ACL is not service-role-only'; end if;
end $acl$;

-- Combined end-to-end release gate: the exact supplier finalizer must award CLUB once,
-- while an enabled legacy loyalty trigger blocks the CLUB path.
create table if not exists public.baran_club_legacy_award_probe(
 order_id uuid primary key
);
create or replace function public.baran_club_test_legacy_award_trigger()
returns trigger language plpgsql security definer set search_path=''
as $legacy$
begin
 insert into public.baran_club_legacy_award_probe(order_id) values(new.id)
 on conflict(order_id) do nothing;
 return new;
end;
$legacy$;
create trigger baran_award_order_loyalty_points
 after update of status on public.orders
 for each row when (new.status='completed' and old.status is distinct from new.status)
 execute function public.baran_club_test_legacy_award_trigger();

create or replace function public.baran_club_test_assert_legacy_retired()
returns void language plpgsql set search_path=''
as $guard$
begin
 if exists(select 1 from pg_trigger where tgrelid='public.orders'::regclass
   and tgname='baran_award_order_loyalty_points' and not tgisinternal and tgenabled<>'D') then
   raise exception 'BARAN CLUB release blocked: legacy loyalty trigger remains enabled';
 end if;
end;
$guard$;
do $gate$
begin
 begin
  perform public.baran_club_test_assert_legacy_retired();
  raise exception 'FAIL: enabled legacy trigger did not block CLUB release';
 exception when raise_exception then
  if sqlerrm='FAIL: enabled legacy trigger did not block CLUB release' then raise; end if;
  if sqlerrm not like 'BARAN CLUB release blocked:%' then raise; end if;
 end;
 alter table public.orders disable trigger baran_award_order_loyalty_points;
 perform public.baran_club_test_assert_legacy_retired();
end;
$gate$;

-- Only this server-owned entrypoint may invoke the private award engine.
-- The underlying engine is deliberately not executable by service_role directly.
create or replace function public.baran_club_test_award_by_order(p_order_id uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,baran_club_private
as $award_entry$
declare v_class text; v_status text;
begin
 select o.catalog_fulfillment_class,o.status into v_class,v_status
   from public.orders o where o.id=p_order_id for update;
 if not found or v_class is distinct from 'automatic_supplier' then
   raise exception 'BARAN CLUB: order catalog fulfillment classification is not eligible';
 end if;
 if v_status is distinct from 'completed' then
   raise exception 'BARAN CLUB: order is not completed';
 end if;
 return baran_club_private.award_completed_order(p_order_id);
end;
$award_entry$;
revoke all on function baran_club_private.award_completed_order(uuid) from public,anon,authenticated,service_role;
revoke all on function public.baran_club_test_award_by_order(uuid) from public,anon,authenticated;
grant execute on function public.baran_club_test_award_by_order(uuid) to service_role;

-- Test-only SECURITY DEFINER probe bypasses the wrapper, proving the core engine enforces provenance itself.
create or replace function public.baran_club_test_call_core_unchecked(p_order_id uuid)
returns jsonb language sql security definer
set search_path=pg_catalog,public,baran_club_private
as $core_probe$ select baran_club_private.award_completed_order(p_order_id); $core_probe$;
revoke all on function public.baran_club_test_call_core_unchecked(uuid) from public,anon,authenticated;
grant execute on function public.baran_club_test_call_core_unchecked(uuid) to service_role;

do $award_acl$
begin
 if has_function_privilege('service_role','baran_club_private.award_completed_order(uuid)','EXECUTE') then
   raise exception 'FAIL: service_role can bypass catalog provenance through the private award engine';
 end if;
 if not has_function_privilege('service_role','public.baran_club_test_award_by_order(uuid)','EXECUTE') then
   raise exception 'FAIL: service_role cannot access the provenance-checked award entrypoint';
 end if;
end;
$award_acl$;

create or replace function public.baran_club_test_award_after_finalization()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public,baran_club_private
as $award$
begin
 perform public.baran_club_test_award_by_order(new.id);
 return new;
end;
$award$;
drop trigger if exists baran_club_test_award_completed_order on public.orders;
create trigger baran_club_test_award_completed_order
 after update of status on public.orders
 for each row when (new.status='completed' and old.status is distinct from new.status)
 execute function public.baran_club_test_award_after_finalization();

create or replace function public.baran_club_test_award_snapshot(p_order_id uuid)
returns jsonb language sql stable security definer set search_path=''
as $club_snapshot$
 select jsonb_build_object(
  'earn_count',(select count(*) from baran_club_private.ledger
    where source_order_id=p_order_id and event_type='earn'),
  'profit_count',(select count(*) from baran_club_private.realized_profit_events
    where source_order_id=p_order_id and event_type='realized'),
  'legacy_count',(select count(*) from public.baran_club_legacy_award_probe
    where order_id=p_order_id),
  'category',(select metadata->>'category' from baran_club_private.ledger
    where source_order_id=p_order_id and event_type='earn' limit 1),
  'earn_exists',exists(select 1 from baran_club_private.ledger where source_order_id=p_order_id),
  'profit_exists',exists(select 1 from baran_club_private.realized_profit_events where source_order_id=p_order_id)
 );
$club_snapshot$;
revoke all on function public.baran_club_test_award_snapshot(uuid) from public,anon,authenticated;
grant execute on function public.baran_club_test_award_snapshot(uuid) to service_role;

-- Future/unknown automatic category remains eligible: category is analytics, not a gate.
update public.products
 set category='future_catalog_category',catalog_fulfillment_class='manual_only'
 where product_code='TEST-GAME';
do $catalog_snapshot$
begin
 if (select catalog_fulfillment_class from public.orders
      where id='21000000-0000-0000-0000-000000000001') is distinct from 'automatic_supplier' then
   raise exception 'FAIL: order-time automatic classification changed with later catalog edits';
 end if;
 if (select category from public.products where product_code='TEST-GAME')<>'future_catalog_category' then
   raise exception 'FAIL: future category fixture missing';
 end if;
end;
$catalog_snapshot$;

set role service_role;
do $club_finalizer_test$
declare v jsonb; v_before numeric; v_refund_count integer;
begin
 -- A discounted completed order stores net totals on orders for existing finance/refund
 -- behavior while the separate private allocation retains gross and discount.
 v:=public.baran_supplier_finalize_order('22000000-0000-0000-0000-000000000005','succeeded','SUPPLIER-ORDER-5',1.00,'USD',null);
 if v->>'result'<>'succeeded'
 or (select total_price_usd from public.orders where id='22000000-0000-0000-0000-000000000005')<>4.00
 or (select count(*) from public.admin_finance_entries where order_id='22000000-0000-0000-0000-000000000005')<>2
 or (select amount from public.admin_finance_entries where order_id='22000000-0000-0000-0000-000000000005' and currency='USD') is distinct from 4.00
 or (select cost_amount from public.admin_finance_entries where order_id='22000000-0000-0000-0000-000000000005' and currency='USD') is distinct from 2.00
 or (select amount from public.admin_finance_entries where order_id='22000000-0000-0000-0000-000000000005' and currency='SYP') is distinct from 60000
 or (select cost_amount from public.admin_finance_entries where order_id='22000000-0000-0000-0000-000000000005' and currency='SYP') is distinct from 30000
 or (select gross_amount_usd from private.baran_club_order_discount_allocations where order_id='22000000-0000-0000-0000-000000000005') is distinct from 5.00
 or (select discount_amount_usd from private.baran_club_order_discount_allocations where order_id='22000000-0000-0000-0000-000000000005') is distinct from 1.00
 or (select net_amount_usd from private.baran_club_order_discount_allocations where order_id='22000000-0000-0000-0000-000000000005')<>4.00 then
  raise exception 'FAIL: completed-order finance used gross instead of net discounted revenue'; end if;

 v:=public.baran_supplier_finalize_order('21000000-0000-0000-0000-000000000001','succeeded','SUPPLIER-ORDER-1',1.23456789,'USD',null);
 if v->>'result'<>'succeeded'
 or (select status from public.orders where id='21000000-0000-0000-0000-000000000001')<>'completed'
 or (select supplier_total_cost from public.order_fulfillment where order_id='21000000-0000-0000-0000-000000000001')<>2.46913578
 or (select attempt_status from private.baran_supplier_order_attempts where order_id='21000000-0000-0000-0000-000000000001')<>'succeeded'
 then raise exception 'FAIL: success finalization did not persist authoritative settlement'; end if;

 -- The finalizer's completion transition invoked CLUB exactly once after the
 -- verified supplier cost was committed. The disabled legacy trigger wrote nothing.
 v:=public.baran_club_test_award_snapshot('21000000-0000-0000-0000-000000000001');
 if (v->>'earn_count')::integer<>1 or (v->>'profit_count')::integer<>1
 or (v->>'legacy_count')::integer<>0 then
  raise exception 'FAIL: finalizer did not produce one CLUB award with zero legacy awards'; end if;
 if v->>'category'<>'future_catalog_category' then
  raise exception 'FAIL: future automatic category was not included in CLUB earning'; end if;
 if (select count(*) from public.admin_finance_entries
      where order_id='21000000-0000-0000-0000-000000000001')<>2 then
  raise exception 'FAIL: CLUB award changed or duplicated existing completed-order finance postings'; end if;
 v:=public.baran_supplier_finalize_order('21000000-0000-0000-0000-000000000001','succeeded','SUPPLIER-ORDER-1',1.23456789,'USD',null);
 if v->>'duplicate'<>'true' then raise exception 'FAIL: successful finalization replay not idempotent'; end if;
 v:=public.baran_club_test_award_by_order('21000000-0000-0000-0000-000000000001');
 if v->>'status'<>'already_processed' then
  raise exception 'FAIL: repeated provenance-checked CLUB award call was not idempotent'; end if;
 begin
  perform baran_club_private.award_completed_order('21000000-0000-0000-0000-000000000001');
  raise exception 'FAIL: service_role directly invoked the private award engine';
 exception when insufficient_privilege then null;
 end;
 v:=public.baran_club_test_award_snapshot('21000000-0000-0000-0000-000000000001');
 if (v->>'earn_count')::integer<>1 then
  raise exception 'FAIL: repeated CLUB award created another ledger row'; end if;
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
 -- Failed discounted order refunds the net paid amount, not the pre-discount gross.
 v:=public.baran_supplier_finalize_order('22000000-0000-0000-0000-000000000006','failed',null,null,null,'supplier failed discounted order');
 if v->>'result'<>'failed'
 or (select amount from public.wallet_transactions where order_id='22000000-0000-0000-0000-000000000006' and transaction_type='order_refund') is distinct from 4.00
 or (select balance_usd from public.wallets where user_id='00000000-0000-0000-0000-000000000021') is distinct from 14.00
 or (select status from public.orders where id='22000000-0000-0000-0000-000000000006')<>'rejected'
 or (select gross_amount_usd from private.baran_club_order_discount_allocations where order_id='22000000-0000-0000-0000-000000000006')<>5.00
 or (select discount_amount_usd from private.baran_club_order_discount_allocations where order_id='22000000-0000-0000-0000-000000000006')<>1.00
 then raise exception 'FAIL: failed discounted order refunded gross instead of exact net paid amount'; end if;
 -- A BARO/manual fixture remains ineligible even with otherwise valid verified supplier fulfillment evidence.
 insert into public.products(product_code,category,name,catalog_fulfillment_class)
 values('BARO-MANUAL-TEST','baro_manual','Retired manual item','manual_only')
 on conflict(product_code) do update set category='baro_manual',catalog_fulfillment_class='manual_only';
 insert into public.orders(id,user_id,product_code,status,total_price_usd,quantity,payment_currency,total_price_syp,exchange_rate,catalog_fulfillment_class)
 values('23000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000021',
        'BARO-MANUAL-TEST','completed',1,1,'USD',15000,15000,'manual_only');
 -- Even if accidental supplier evidence exists, the immutable order-time class must fail closed.
 insert into public.order_fulfillment(order_id,supplier_id,supplier_order_uuid,supplier_status,
   supplier_total_cost,supplier_cost_currency,supplier_cost_exchange_rate,dispatch_state,refund_status)
 values('23000000-0000-0000-0000-000000000007','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
   'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','completed',0.25,'USD',15000,'succeeded','not_required');
 begin
  perform public.baran_club_test_call_core_unchecked('23000000-0000-0000-0000-000000000007');
  raise exception 'FAIL: core award engine accepted a manual-only order';
 exception when raise_exception then
  if sqlerrm='FAIL: core award engine accepted a manual-only order' then raise; end if;
  if sqlerrm<>'BARAN CLUB: order catalog fulfillment classification is not eligible' then raise; end if;
 end;
 begin
  perform public.baran_club_test_award_by_order('23000000-0000-0000-0000-000000000007');
  raise exception 'FAIL: manual-only order reached the award engine';
 exception when raise_exception then
  if sqlerrm='FAIL: manual-only order reached the award engine' then raise; end if;
  if sqlerrm<>'BARAN CLUB: order catalog fulfillment classification is not eligible' then raise; end if;
 end;
 v:=public.baran_club_test_award_snapshot('23000000-0000-0000-0000-000000000007');
 if (v->>'earn_exists')::boolean or (v->>'profit_exists')::boolean then
  raise exception 'FAIL: manual-only fixture created CLUB records despite valid supplier evidence'; end if;

 -- Unknown/unreviewed catalog provenance is a distinct fail-closed state, even with valid supplier evidence.
 insert into public.products(product_code,category,name,catalog_fulfillment_class)
 values('UNCLASSIFIED-TEST','future_catalog_category','Unreviewed future product','review_required')
 on conflict(product_code) do update
   set category='future_catalog_category',catalog_fulfillment_class='review_required';
 insert into public.orders(id,user_id,product_code,status,total_price_usd,quantity,payment_currency,total_price_syp,exchange_rate,catalog_fulfillment_class)
 values('23000000-0000-0000-0000-000000000008','00000000-0000-0000-0000-000000000021',
        'UNCLASSIFIED-TEST','completed',1,1,'USD',15000,15000,'review_required');
 insert into public.order_fulfillment(order_id,supplier_id,supplier_order_uuid,supplier_status,
   supplier_total_cost,supplier_cost_currency,supplier_cost_exchange_rate,dispatch_state,refund_status)
 values('23000000-0000-0000-0000-000000000008','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
   'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb8','completed',0.25,'USD',15000,'succeeded','not_required');
 begin
  perform public.baran_club_test_call_core_unchecked('23000000-0000-0000-0000-000000000008');
  raise exception 'FAIL: core award engine accepted an unreviewed order';
 exception when raise_exception then
  if sqlerrm='FAIL: core award engine accepted an unreviewed order' then raise; end if;
  if sqlerrm<>'BARAN CLUB: order catalog fulfillment classification is not eligible' then raise; end if;
 end;
 v:=public.baran_club_test_award_snapshot('23000000-0000-0000-0000-000000000008');
 if (v->>'earn_exists')::boolean or (v->>'profit_exists')::boolean then
  raise exception 'FAIL: unreviewed future product created CLUB records'; end if;

 -- NULL provenance is rejected by the core award function even with valid completion
 -- and supplier-cost evidence. This simulates a historical row predating the snapshot.
 insert into public.products(product_code,category,name,catalog_fulfillment_class)
 values('NULL-PROVENANCE-TEST','future_catalog_category','Missing provenance fixture','automatic_supplier')
 on conflict(product_code) do update set catalog_fulfillment_class='automatic_supplier';
 insert into public.orders(id,user_id,product_code,status,total_price_usd,quantity,payment_currency,total_price_syp,exchange_rate,catalog_fulfillment_class)
 values('23000000-0000-0000-0000-000000000009','00000000-0000-0000-0000-000000000021',
        'NULL-PROVENANCE-TEST','completed',1,1,'USD',15000,15000,null);
 insert into public.order_fulfillment(order_id,supplier_id,supplier_order_uuid,supplier_status,
   supplier_total_cost,supplier_cost_currency,supplier_cost_exchange_rate,dispatch_state,refund_status)
 values('23000000-0000-0000-0000-000000000009','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
   'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb9','completed',0.25,'USD',15000,'succeeded','not_required');
 begin
  perform public.baran_club_test_call_core_unchecked('23000000-0000-0000-0000-000000000009');
  raise exception 'FAIL: core award engine accepted NULL provenance';
 exception when raise_exception then
  if sqlerrm='FAIL: core award engine accepted NULL provenance' then raise; end if;
  if sqlerrm<>'BARAN CLUB: order catalog fulfillment classification is not eligible' then raise; end if;
 end;
 v:=public.baran_club_test_award_snapshot('23000000-0000-0000-0000-000000000009');
 if (v->>'earn_exists')::boolean or (v->>'profit_exists')::boolean then
  raise exception 'FAIL: NULL provenance created CLUB records'; end if;
end;
$club_finalizer_test$;
reset role;
drop trigger if exists baran_club_test_award_completed_order on public.orders;
drop trigger if exists baran_award_order_loyalty_points on public.orders;
drop function if exists public.baran_club_test_award_after_finalization();
drop function if exists public.baran_club_test_award_by_order(uuid);
drop function if exists public.baran_club_test_call_core_unchecked(uuid);
drop function if exists public.baran_club_test_legacy_award_trigger();
drop function if exists public.baran_club_test_assert_legacy_retired();
drop function if exists public.baran_club_test_award_snapshot(uuid);
drop table if exists public.baran_club_legacy_award_probe;
-- Restore the disposable shared-suite grant after the bypass assertion; production design keeps it revoked.
grant execute on function baran_club_private.award_completed_order(uuid) to service_role;
select 'BARAN live settlement + CLUB award + legacy exclusivity + refund contract: PASS' as result;
