CREATE OR REPLACE FUNCTION public.admin_review_deposit(
  p_request_id uuid,
  p_decision text,
  p_reviewer_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  v_request public.deposit_requests%rowtype;
  v_wallet public.wallets%rowtype;
  v_owner_id constant uuid := '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid;
  v_rate numeric(20,8);
  v_owner_debit_syp numeric(20,0);
begin
  -- Never trust a caller-supplied reviewer ID: bind it to the authenticated JWT.
  if auth.uid() is null or auth.uid() is distinct from p_reviewer_id
     or not exists(select 1 from public.admin_users a where a.user_id=auth.uid()) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  if p_decision not in ('approved','rejected') then
    raise exception 'Invalid decision' using errcode = '22023';
  end if;

  select * into v_request
  from public.deposit_requests
  where id=p_request_id
  for update;

  if not found then raise exception 'Deposit request not found'; end if;
  if v_request.status<>'pending' then raise exception 'Deposit request already reviewed'; end if;

  if v_request.request_source='owner_usd_sale' then
    if p_decision='approved' then
      if v_request.user_id<>v_owner_id or v_request.recipient_id is null
         or v_request.currency<>'USD' or v_request.owner_exchange_rate is null
         or v_request.owner_exchange_rate<=0 then
        raise exception 'بيانات طلب بيع الدولار غير صحيحة.';
      end if;
      v_rate:=v_request.owner_exchange_rate;
      v_owner_debit_syp:=round(v_request.amount*v_rate,0);
      if v_owner_debit_syp<=0 then raise exception 'المبلغ الناتج غير صالح.'; end if;

      insert into public.wallets(user_id,balance_usd,balance_syp)
      values(v_owner_id,0,0),(v_request.recipient_id,0,0)
      on conflict(user_id) do nothing;
      perform 1 from public.wallets
      where user_id in(v_owner_id,v_request.recipient_id)
      order by user_id for update;

      select * into v_wallet from public.wallets where user_id=v_owner_id;
      if not found or v_wallet.balance_syp<v_owner_debit_syp then
        raise exception 'رصيد الليرة في محفظة المالك غير كافٍ. المطلوب % ل.س.',v_owner_debit_syp;
      end if;

      update public.wallets set balance_syp=balance_syp-v_owner_debit_syp where user_id=v_owner_id;
      update public.wallets set balance_usd=balance_usd+v_request.amount where user_id=v_request.recipient_id;

      insert into public.wallet_transactions(user_id,amount,currency,transaction_type,description)
      values
        (v_owner_id,-v_owner_debit_syp,'SYP','owner_usd_sale_out','تسوية حوالة شام كاش بالدولار للزبون · الطلب '||v_request.id::text),
        (v_request.recipient_id,v_request.amount,'USD','deposit','رصيد متجر مقابل حوالة شام كاش · الطلب '||v_request.id::text);

      insert into public.baran_notifications(recipient_id,audience,kind,title,body,entity_type,entity_id)
      values(v_request.recipient_id,'customer','wallet_deposit',
        'تمت إضافة رصيد الدولار إلى محفظتك',
        'تمت إضافة '||to_char(v_request.amount,'FM999999999999990.00')||
        ' $ إلى رصيدك لاستخدامه في متجر Baran Game.','deposit_request',v_request.id);

      update public.deposit_requests
      set status='approved',reviewed_at=now(),reviewer_id=auth.uid()
      where id=p_request_id;
      insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
      values(auth.uid(),'owner_usd_sale_approved','deposit_request',p_request_id::text,
        jsonb_build_object('recipient_id',v_request.recipient_id,'amount_usd',v_request.amount,
          'owner_debit_syp',v_owner_debit_syp,'rate_syp_per_usd',v_rate,
          'transfer_reference',v_request.transfer_reference));
      return jsonb_build_object('ok',true,'request_id',p_request_id,'status','approved',
        'amount',v_request.amount,'currency','USD','owner_debit_syp',v_owner_debit_syp,
        'rate_syp_per_usd',v_rate);
    end if;

    update public.deposit_requests
    set status='rejected',reviewed_at=now(),reviewer_id=auth.uid()
    where id=p_request_id;
    insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
    values(auth.uid(),'owner_usd_sale_rejected','deposit_request',p_request_id::text,
      jsonb_build_object('recipient_id',v_request.recipient_id,'amount_usd',v_request.amount,
        'rate_syp_per_usd',v_request.owner_exchange_rate,'transfer_reference',v_request.transfer_reference));
    return jsonb_build_object('ok',true,'request_id',p_request_id,'status','rejected',
      'amount',v_request.amount,'currency','USD');
  end if;

  if p_decision='approved' then
    select * into v_wallet from public.wallets where user_id=v_request.user_id for update;
    if not found then raise exception 'Customer wallet not found'; end if;
    if v_request.currency='USD' then
      update public.wallets set balance_usd=balance_usd+v_request.amount where user_id=v_request.user_id;
    elsif v_request.currency='SYP' then
      update public.wallets set balance_syp=balance_syp+v_request.amount where user_id=v_request.user_id;
    else
      raise exception 'Unsupported deposit currency';
    end if;
    insert into public.wallet_transactions(user_id,amount,currency,transaction_type,description)
    values(v_request.user_id,v_request.amount,v_request.currency,'deposit','Sham Cash deposit request '||v_request.id::text);
  end if;

  update public.deposit_requests
  set status=p_decision,reviewed_at=now(),reviewer_id=auth.uid()
  where id=p_request_id;
  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(auth.uid(),'deposit_'||p_decision,'deposit_request',p_request_id::text,
    jsonb_build_object('customer_id',v_request.user_id,'amount',v_request.amount,
      'currency',v_request.currency,'transfer_reference',v_request.transfer_reference,
      'payment_method',v_request.payment_method));
  return jsonb_build_object('ok',true,'request_id',p_request_id,'status',p_decision,
    'amount',v_request.amount,'currency',v_request.currency);
end;
$function$;