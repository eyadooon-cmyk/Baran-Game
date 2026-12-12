
alter table public.deposit_requests
  add column if not exists request_source text not null default 'customer';
alter table public.deposit_requests
  drop constraint if exists deposit_requests_request_source_check;
alter table public.deposit_requests
  add constraint deposit_requests_request_source_check
  check (request_source in ('customer','owner_wallet'));

drop policy if exists "Users can submit own pending deposits" on public.deposit_requests;
create policy "Users can submit own pending deposits"
on public.deposit_requests for insert to authenticated
with check (
  auth.uid() = user_id
  and request_source = 'customer'
  and payment_method = 'sham_cash'
  and amount > 0
  and currency in ('USD','SYP')
  and status = 'pending'
  and reviewed_at is null
  and reviewer_id is null
  and length(btrim(transfer_reference)) between 3 and 120
  and receipt_path is not null
  and receipt_path like user_id::text || '/%'
);

create or replace function public.baran_submit_owner_funding_request(
  p_amount numeric,
  p_currency text,
  p_transfer_reference text,
  p_receipt_path text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_id uuid;
begin
  if auth.uid() is distinct from '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid then
    raise exception 'هذه الخدمة متاحة لمالك المتجر فقط.';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 1000000000000
     or p_currency not in ('USD','SYP')
     or (p_currency='SYP' and p_amount <> trunc(p_amount))
     or (p_currency='USD' and round(p_amount,2) <> p_amount)
     or p_transfer_reference is null
     or length(btrim(p_transfer_reference)) not between 3 and 120
     or p_receipt_path is null
     or p_receipt_path not like auth.uid()::text || '/%' then
    raise exception 'تحقق من المبلغ والعملة ورقم العملية وصورة الإشعار.';
  end if;
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id='shamcash-receipts' and o.name=p_receipt_path
  ) then
    raise exception 'لم يتم العثور على صورة إثبات التحويل المرفوعة.';
  end if;
  insert into public.deposit_requests(
    user_id,payment_method,amount,currency,transfer_reference,receipt_path,status,request_source
  ) values (
    auth.uid(),'sham_cash',p_amount,p_currency,btrim(p_transfer_reference),p_receipt_path,'pending','owner_wallet'
  ) returning id into v_id;
  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(auth.uid(),'owner_wallet_funding_submitted','deposit_request',v_id::text,
    jsonb_build_object('amount',p_amount,'currency',p_currency,'transfer_reference',btrim(p_transfer_reference)));
  return jsonb_build_object('success',true,'request_id',v_id,'status','pending');
end;
$$;
revoke all on function public.baran_submit_owner_funding_request(numeric,text,text,text) from public,anon;
grant execute on function public.baran_submit_owner_funding_request(numeric,text,text,text) to authenticated;
