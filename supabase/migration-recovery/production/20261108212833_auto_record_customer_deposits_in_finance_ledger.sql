
alter table public.admin_finance_entries
  add column if not exists deposit_request_id uuid
  references public.deposit_requests(id) on delete restrict;

alter table public.admin_finance_entries
  drop constraint if exists admin_finance_entries_entry_type_check;
alter table public.admin_finance_entries
  add constraint admin_finance_entries_entry_type_check
  check (entry_type = any (array['capital','sale','expense','deposit']));

alter table public.admin_finance_entries
  drop constraint if exists admin_finance_sale_fields;
alter table public.admin_finance_entries
  add constraint admin_finance_sale_fields check (
    (
      entry_type='sale'
      and product_name is not null
      and length(btrim(product_name)) between 1 and 160
      and unit_sale_price is not null and unit_sale_price>0
      and unit_cost_price is not null and unit_cost_price>=0
      and amount=round(quantity::numeric*unit_sale_price,2)
      and cost_amount=round(quantity::numeric*unit_cost_price,2)
    )
    or
    (
      entry_type in ('capital','expense','deposit')
      and product_name is null and quantity=1
      and unit_sale_price is null and unit_cost_price is null
      and cost_amount=0
    )
  );

create unique index if not exists admin_finance_entries_deposit_request_uq
  on public.admin_finance_entries(deposit_request_id)
  where deposit_request_id is not null;

create or replace function public.admin_review_deposit(
  p_request_id uuid, p_decision text, p_reviewer_id uuid
) returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_request public.deposit_requests%rowtype;
  v_wallet public.wallets%rowtype;
  v_owner_id constant uuid := '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid;
  v_rate numeric(20,8);
  v_owner_debit_syp numeric(20,0);
begin
  if auth.uid() is null or auth.uid() is distinct from p_reviewer_id
     or not exists(select 1 from public.admin_users a where a.user_id=auth.uid()) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if p_decision not in ('approved','rejected') then
    raise exception 'Invalid decision' using errcode = '22023';
  end if;

  select * into v_request from public.deposit_requests
  where id=p_request_id for update;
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

      update public.deposit_requests set status='approved',reviewed_at=now(),reviewer_id=auth.uid()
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

    update public.deposit_requests set status='rejected',reviewed_at=now(),reviewer_id=auth.uid()
    where id=p_request_id;
    insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
    values(auth.uid(),'owner_usd_sale_rejected','deposit_request',p_request_id::text,
      jsonb_build_object('recipient_id',v_request.recipient_id,'amount',v_request.amount,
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

    if v_request.request_source='customer' then
      insert into public.admin_finance_entries(
        entry_type,title,amount,cost_amount,currency,created_by,deposit_request_id
      ) values (
        'deposit',
        'حوالة شام كاش واردة — رصيد مستحق للزبون',
        round(v_request.amount,2),0,v_request.currency,auth.uid(),v_request.id
      )
      on conflict (deposit_request_id) where deposit_request_id is not null do nothing;
    end if;
  end if;

  update public.deposit_requests set status=p_decision,reviewed_at=now(),reviewer_id=auth.uid()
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

-- Backfill the already-approved customer deposit that predates this repair.
insert into public.admin_finance_entries(
  entry_type,title,amount,cost_amount,currency,created_by,deposit_request_id,created_at
)
select 'deposit','حوالة شام كاش واردة — رصيد مستحق للزبون',
       round(d.amount,2),0,d.currency,d.reviewer_id,d.id,d.reviewed_at
from public.deposit_requests d
where d.status='approved'
  and d.request_source='customer'
  and d.reviewer_id is not null
on conflict (deposit_request_id) where deposit_request_id is not null do nothing;
