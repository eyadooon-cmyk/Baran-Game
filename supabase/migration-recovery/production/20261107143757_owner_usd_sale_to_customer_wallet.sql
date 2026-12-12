
alter table public.deposit_requests
  add column if not exists recipient_id uuid;

alter table public.deposit_requests
  drop constraint if exists deposit_requests_request_source_check;
alter table public.deposit_requests
  add constraint deposit_requests_request_source_check
  check (request_source in ('customer','owner_wallet','owner_usd_sale'));

create or replace function public.baran_submit_owner_usd_sale_request(
  p_recipient_id uuid,
  p_amount_usd numeric,
  p_transfer_reference text,
  p_receipt_path text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner constant uuid := '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid;
  v_id uuid;
begin
  if auth.uid() is distinct from v_owner then
    raise exception 'هذه الخدمة متاحة لمالك المتجر فقط.';
  end if;
  if p_recipient_id is null or p_recipient_id = v_owner
     or not exists(select 1 from auth.users u where u.id=p_recipient_id and u.deleted_at is null) then
    raise exception 'حساب الزبون غير صالح.';
  end if;
  if p_amount_usd is null or p_amount_usd <= 0 or p_amount_usd > 1000000000000
     or round(p_amount_usd,2) <> p_amount_usd then
    raise exception 'أدخل مبلغاً بالدولار حتى منزلتين عشريتين.';
  end if;
  if p_transfer_reference is null or length(btrim(p_transfer_reference)) not between 3 and 120
     or p_receipt_path is null
     or p_receipt_path !~ ('^' || v_owner::text || '/[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$') then
    raise exception 'تحقق من رقم الحوالة ومسار صورة الإثبات.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('sham_cash_ref:' || lower(btrim(p_transfer_reference)),0));
  if exists (
    select 1 from public.deposit_requests d
    where lower(btrim(d.transfer_reference))=lower(btrim(p_transfer_reference))
      and d.payment_method='sham_cash'
      and d.status in ('pending','approved')
  ) then
    raise exception 'رقم الحوالة مستخدم مسبقاً في طلب آخر.';
  end if;
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id='shamcash-receipts' and o.name=p_receipt_path
  ) then
    raise exception 'لم يتم العثور على صورة إثبات التحويل.';
  end if;

  insert into public.deposit_requests(
    user_id,recipient_id,payment_method,amount,currency,transfer_reference,
    receipt_path,status,request_source
  ) values (
    v_owner,p_recipient_id,'sham_cash',p_amount_usd,'USD',btrim(p_transfer_reference),
    p_receipt_path,'pending','owner_usd_sale'
  ) returning id into v_id;

  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(v_owner,'owner_usd_sale_submitted','deposit_request',v_id::text,
    jsonb_build_object('recipient_id',p_recipient_id,'amount_usd',p_amount_usd,
      'transfer_reference',btrim(p_transfer_reference)));

  return jsonb_build_object('success',true,'request_id',v_id,'status','pending');
end;
$$;

revoke all on function public.baran_submit_owner_usd_sale_request(uuid,numeric,text,text) from public, anon;
grant execute on function public.baran_submit_owner_usd_sale_request(uuid,numeric,text,text) to authenticated;

create or replace function public.admin_review_deposit(
  p_request_id uuid,
  p_decision text,
  p_reviewer_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.deposit_requests%rowtype;
  v_wallet public.wallets%rowtype;
  v_owner_id constant uuid := '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid;
  v_rate numeric(20,8);
  v_owner_debit_syp numeric(20,0);
  v_customer_wallet public.wallets%rowtype;
begin
  if p_decision not in ('approved','rejected') then
    raise exception 'Invalid decision';
  end if;
  if not exists(select 1 from public.admin_users a where a.user_id=p_reviewer_id) then
    raise exception 'Not authorized';
  end if;

  select * into v_request
  from public.deposit_requests
  where id=p_request_id
  for update;
  if not found then raise exception 'Deposit request not found'; end if;
  if v_request.status <> 'pending' then raise exception 'Deposit request already reviewed'; end if;

  if v_request.request_source='owner_usd_sale' then
    if p_decision='approved' then
      if v_request.user_id <> v_owner_id or v_request.recipient_id is null
         or v_request.currency <> 'USD' then
        raise exception 'بيانات طلب بيع الدولار غير صحيحة.';
      end if;
      select syp_to_usd_rate into v_rate
      from public.wallet_exchange_settings where id=true for share;
      if v_rate is null or v_rate<=0 then raise exception 'سعر صرف محفظة المالك غير مضبوط.'; end if;

      v_owner_debit_syp := round(v_request.amount * v_rate,0);
      if v_owner_debit_syp<=0 then raise exception 'المبلغ الناتج غير صالح.'; end if;

      insert into public.wallets(user_id,balance_usd,balance_syp)
      values(v_owner_id,0,0),(v_request.recipient_id,0,0)
      on conflict(user_id) do nothing;

      perform 1 from public.wallets
      where user_id in (v_owner_id,v_request.recipient_id)
      order by user_id for update;

      select * into v_wallet from public.wallets where user_id=v_owner_id;
      if not found or v_wallet.balance_syp < v_owner_debit_syp then
        raise exception 'رصيد الليرة في محفظة المالك غير كافٍ. المطلوب % ل.س.',v_owner_debit_syp;
      end if;

      update public.wallets
      set balance_syp=balance_syp-v_owner_debit_syp
      where user_id=v_owner_id;

      update public.wallets
      set balance_usd=balance_usd+v_request.amount
      where user_id=v_request.recipient_id;

      insert into public.wallet_transactions(user_id,amount,currency,transaction_type,description)
      values
        (v_owner_id,-v_owner_debit_syp,'SYP','owner_usd_sale_out',
         'تسوية حوالة شام كاش بالدولار للزبون · الطلب '||v_request.id::text),
        (v_request.recipient_id,v_request.amount,'USD','deposit',
         'رصيد متجر مقابل حوالة شام كاش · الطلب '||v_request.id::text);

      insert into public.baran_notifications(recipient_id,audience,kind,title,body,entity_type,entity_id)
      values(v_request.recipient_id,'customer','wallet_deposit',
        'تمت إضافة رصيد الدولار إلى محفظتك',
        'تمت إضافة '||to_char(v_request.amount,'FM999999999999990.00')||
        ' $ إلى رصيدك لاستخدامه في متجر Baran Game.',
        'deposit_request',v_request.id);

      update public.deposit_requests
      set status=p_decision,reviewed_at=now(),reviewer_id=p_reviewer_id
      where id=p_request_id;

      insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
      values(p_reviewer_id,'owner_usd_sale_approved','deposit_request',p_request_id::text,
        jsonb_build_object('recipient_id',v_request.recipient_id,
          'amount_usd',v_request.amount,'owner_debit_syp',v_owner_debit_syp,
          'rate_syp_per_usd',v_rate,'transfer_reference',v_request.transfer_reference));

      return jsonb_build_object('ok',true,'request_id',p_request_id,'status',p_decision,
        'amount',v_request.amount,'currency','USD',
        'owner_debit_syp',v_owner_debit_syp,'rate_syp_per_usd',v_rate);
    end if;

    update public.deposit_requests
    set status='rejected',reviewed_at=now(),reviewer_id=p_reviewer_id
    where id=p_request_id;

    insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
    values(p_reviewer_id,'owner_usd_sale_rejected','deposit_request',p_request_id::text,
      jsonb_build_object('recipient_id',v_request.recipient_id,
        'amount_usd',v_request.amount,'transfer_reference',v_request.transfer_reference));

    return jsonb_build_object('ok',true,'request_id',p_request_id,'status','rejected',
      'amount',v_request.amount,'currency','USD');
  end if;

  if p_decision='approved' then
    select * into v_wallet from public.wallets
    where user_id=v_request.user_id for update;
    if not found then raise exception 'Customer wallet not found'; end if;

    if v_request.currency='USD' then
      update public.wallets set balance_usd=balance_usd+v_request.amount where user_id=v_request.user_id;
    else
      update public.wallets set balance_syp=balance_syp+v_request.amount where user_id=v_request.user_id;
    end if;

    insert into public.wallet_transactions(user_id,amount,currency,transaction_type,description)
    values(v_request.user_id,v_request.amount,v_request.currency,'deposit',
      'Sham Cash deposit request '||v_request.id::text);
  end if;

  update public.deposit_requests
  set status=p_decision,reviewed_at=now(),reviewer_id=p_reviewer_id
  where id=p_request_id;

  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(p_reviewer_id,'deposit_'||p_decision,'deposit_request',p_request_id::text,
    jsonb_build_object('customer_id',v_request.user_id,'amount',v_request.amount,
      'currency',v_request.currency,'transfer_reference',v_request.transfer_reference,
      'payment_method',v_request.payment_method));

  return jsonb_build_object('ok',true,'request_id',p_request_id,'status',p_decision,
    'amount',v_request.amount,'currency',v_request.currency);
end;
$$;

revoke all on function public.admin_review_deposit(uuid,text,uuid) from public, anon;
grant execute on function public.admin_review_deposit(uuid,text,uuid) to authenticated, service_role;
