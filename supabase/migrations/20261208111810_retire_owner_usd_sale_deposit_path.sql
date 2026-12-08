-- Retire the obsolete owner USD-sale path from deposit review.
-- Owner funding requests and normal customer Sham Cash deposits remain supported.
create or replace function public.admin_review_deposit(p_request_id uuid, p_decision text, p_reviewer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_request public.deposit_requests%rowtype;
  v_wallet public.wallets%rowtype;
begin
  if p_reviewer_id is null
     or not exists(select 1 from public.admin_users a where a.user_id=p_reviewer_id) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if p_decision not in ('approved','rejected') then
    raise exception 'Invalid decision' using errcode = '22023';
  end if;

  select * into v_request from public.deposit_requests
  where id=p_request_id for update;
  if not found then raise exception 'Deposit request not found'; end if;
  if v_request.status<>'pending' then raise exception 'Deposit request already reviewed'; end if;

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

    if v_request.request_source='customer' then
      insert into public.admin_finance_entries(
        entry_type,title,amount,cost_amount,currency,created_by,deposit_request_id
      ) values (
        'deposit',
        'حوالة شام كاش واردة — رصيد مستحق للزبون',
        round(v_request.amount,2),0,v_request.currency,p_reviewer_id,v_request.id
      )
      on conflict (deposit_request_id) where deposit_request_id is not null do nothing;
    end if;
  end if;

  update public.deposit_requests set status=p_decision,reviewed_at=now(),reviewer_id=p_reviewer_id
  where id=p_request_id;
  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(p_reviewer_id,'deposit_'||p_decision,'deposit_request',p_request_id::text,
    jsonb_build_object('customer_id',v_request.user_id,'amount',v_request.amount,
      'currency',v_request.currency,'transfer_reference',v_request.transfer_reference,
      'payment_method',v_request.payment_method));
  return jsonb_build_object('ok',true,'request_id',p_request_id,'status',p_decision,
    'amount',v_request.amount,'currency',v_request.currency);
end;
$function$;

alter table public.deposit_requests
  drop constraint deposit_requests_request_source_check;
alter table public.deposit_requests
  add constraint deposit_requests_request_source_check
  check (request_source = any (array['customer'::text, 'owner_wallet'::text]));
alter table public.deposit_requests drop column recipient_id;
alter table public.deposit_requests drop column owner_exchange_rate;
