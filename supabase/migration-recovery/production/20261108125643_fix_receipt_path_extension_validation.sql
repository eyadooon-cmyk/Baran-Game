ALTER TABLE public.deposit_requests
  DROP CONSTRAINT IF EXISTS deposit_requests_receipt_path_owner_check;

ALTER TABLE public.deposit_requests
  ADD CONSTRAINT deposit_requests_receipt_path_owner_check
  CHECK (
    receipt_path IS NULL
    OR receipt_path ~ ('^' || user_id::text || '/[A-Za-z0-9_-]+[.](jpg|jpeg|png|webp)$')
  );

CREATE OR REPLACE FUNCTION public.baran_submit_owner_usd_sale_request(
  p_recipient_id uuid,
  p_amount_usd numeric,
  p_transfer_reference text,
  p_receipt_path text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  v_owner constant uuid := '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid;
  v_id uuid;
  v_rate numeric(20,8);
begin
  if auth.uid() is distinct from v_owner then
    raise exception 'هذه الخدمة متاحة لمالك المتجر فقط.';
  end if;

  if p_recipient_id is null or p_recipient_id=v_owner
     or not exists(select 1 from auth.users u where u.id=p_recipient_id and u.deleted_at is null) then
    raise exception 'حساب الزبون غير صالح.';
  end if;

  if p_amount_usd is null or p_amount_usd<=0 or p_amount_usd>1000000000000
     or round(p_amount_usd,2)<>p_amount_usd then
    raise exception 'أدخل مبلغاً بالدولار حتى منزلتين عشريتين.';
  end if;

  if p_transfer_reference is null or length(btrim(p_transfer_reference)) not between 3 and 120
     or p_receipt_path is null
     or p_receipt_path !~ ('^' || v_owner::text || '/[A-Za-z0-9_-]+[.](jpg|jpeg|png|webp)$') then
    raise exception 'تحقق من رقم الحوالة ومسار صورة الإثبات.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('sham_cash_ref:'||lower(btrim(p_transfer_reference)),0));
  if exists(
    select 1 from public.deposit_requests d
    where lower(btrim(d.transfer_reference))=lower(btrim(p_transfer_reference))
      and d.payment_method='sham_cash'
      and d.status in ('pending','approved')
  ) then
    raise exception 'رقم الحوالة مستخدم مسبقاً في طلب آخر.';
  end if;

  if not exists(
    select 1 from storage.objects o
    where o.bucket_id='shamcash-receipts' and o.name=p_receipt_path
  ) then
    raise exception 'لم يتم العثور على صورة إثبات التحويل.';
  end if;

  select syp_to_usd_rate into v_rate
  from public.wallet_exchange_settings
  where id=true
  for share;

  if v_rate is null or v_rate<=0 then
    raise exception 'سعر صرف محفظة المالك غير مضبوط.';
  end if;

  insert into public.deposit_requests(
    user_id,recipient_id,payment_method,amount,currency,transfer_reference,
    receipt_path,status,request_source,owner_exchange_rate
  ) values (
    v_owner,p_recipient_id,'sham_cash',p_amount_usd,'USD',btrim(p_transfer_reference),
    p_receipt_path,'pending','owner_usd_sale',v_rate
  ) returning id into v_id;

  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(v_owner,'owner_usd_sale_submitted','deposit_request',v_id::text,
    jsonb_build_object('recipient_id',p_recipient_id,'amount_usd',p_amount_usd,
      'rate_syp_per_usd',v_rate,'estimated_owner_debit_syp',round(p_amount_usd*v_rate,0),
      'transfer_reference',btrim(p_transfer_reference)));

  return jsonb_build_object('success',true,'request_id',v_id,'status','pending',
    'rate_syp_per_usd',v_rate,'owner_debit_syp',round(p_amount_usd*v_rate,0));
end;
$function$;