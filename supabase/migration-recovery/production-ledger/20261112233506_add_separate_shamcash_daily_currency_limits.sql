ALTER TABLE private.baran_payment_provider_controls
  ADD COLUMN IF NOT EXISTS daily_syp_limit numeric NOT NULL DEFAULT 1000,
  ADD COLUMN IF NOT EXISTS daily_usd_limit numeric NOT NULL DEFAULT 2;

UPDATE private.baran_payment_provider_controls
SET daily_syp_limit = 1000,
    daily_usd_limit = 2,
    updated_at = now()
WHERE provider_key = 'sham_cash';

CREATE OR REPLACE FUNCTION public.baran_process_verified_shamcash_deposit(
  p_user_id uuid,
  p_amount numeric,
  p_currency text,
  p_transfer_reference text,
  p_dry_run boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  v_control record;
  v_request public.deposit_requests%rowtype;
  v_existing public.deposit_requests%rowtype;
  v_auto boolean;
  v_review_result jsonb;
  v_daily_limit numeric;
  v_daily_total numeric := 0;
  v_day_start timestamptz;
  v_owner constant uuid := '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid;
begin
  if current_setting('request.jwt.claim.role', true) is distinct from 'service_role' then
    raise exception 'Service role only' using errcode='42501';
  end if;
  if p_user_id is null or not exists (
    select 1 from auth.users u where u.id=p_user_id and u.deleted_at is null
  ) then
    raise exception 'Customer account not found' using errcode='22023';
  end if;
  if p_transfer_reference is null or p_transfer_reference !~ '^[0-9]{1,30}$' then
    raise exception 'Invalid transfer reference' using errcode='22023';
  end if;
  if p_currency not in ('USD','SYP') or p_amount is null or p_amount<=0
     or (p_currency='SYP' and p_amount<>trunc(p_amount))
     or (p_currency='USD' and p_amount<>round(p_amount,2)) then
    raise exception 'Invalid amount or currency' using errcode='22023';
  end if;

  -- Lock the single provider-control row so concurrent verified deposits
  -- cannot race past the daily cap.
  select integration_enabled, auto_credit_enabled, environment,
         daily_syp_limit, daily_usd_limit
    into v_control
  from private.baran_payment_provider_controls
  where provider_key='sham_cash'
  for update;

  if not found or not coalesce(v_control.integration_enabled,false) then
    raise exception 'ShamCash integration disabled' using errcode='55000';
  end if;

  select * into v_existing
  from public.deposit_requests
  where payment_method='sham_cash'
    and lower(btrim(transfer_reference))=lower(btrim(p_transfer_reference))
  limit 1;

  if found then
    return jsonb_build_object(
      'success',false,'duplicate',true,'request_id',v_existing.id,
      'status',v_existing.status,'wallet_credited',false,
      'message','Transfer reference already used'
    );
  end if;

  v_daily_limit := case when p_currency='SYP'
    then coalesce(v_control.daily_syp_limit,0)
    else coalesce(v_control.daily_usd_limit,0)
  end;

  v_day_start := date_trunc('day', now() at time zone 'Asia/Damascus')
                 at time zone 'Asia/Damascus';

  select coalesce(sum(amount),0) into v_daily_total
  from public.deposit_requests
  where payment_method='sham_cash'
    and currency=p_currency
    and status in ('pending','approved')
    and created_at >= v_day_start
    and created_at < v_day_start + interval '1 day';

  if v_daily_limit <= 0 or v_daily_total + p_amount > v_daily_limit then
    return jsonb_build_object(
      'success',false,'duplicate',false,'daily_limit_exceeded',true,
      'currency',p_currency,'daily_limit',v_daily_limit,
      'daily_used',v_daily_total,'requested_amount',p_amount,
      'wallet_credited',false,
      'message','Daily deposit limit reached'
    );
  end if;

  v_auto := coalesce(v_control.auto_credit_enabled,false)
            and coalesce(v_control.environment,'unconfigured')='live';

  if p_dry_run then
    return jsonb_build_object(
      'success',true,'dry_run',true,'duplicate',false,
      'would_create_status',case when v_auto then 'approved' else 'pending' end,
      'would_auto_credit',v_auto,
      'currency',p_currency,'daily_limit',v_daily_limit,
      'daily_used',v_daily_total,'daily_remaining',v_daily_limit-v_daily_total,
      'environment',coalesce(v_control.environment,'unconfigured')
    );
  end if;

  insert into public.deposit_requests(
    user_id,payment_method,amount,currency,transfer_reference,
    receipt_path,status,request_source
  ) values (
    p_user_id,'sham_cash',p_amount,p_currency,p_transfer_reference,
    null,'pending','customer'
  )
  on conflict (payment_method, (lower(btrim(transfer_reference)))) do nothing
  returning * into v_request;

  if v_request.id is null then
    select * into v_existing
    from public.deposit_requests
    where payment_method='sham_cash'
      and lower(btrim(transfer_reference))=lower(btrim(p_transfer_reference))
    limit 1;
    return jsonb_build_object(
      'success',false,'duplicate',true,'request_id',v_existing.id,
      'status',v_existing.status,'wallet_credited',false,
      'message','Transfer reference already used'
    );
  end if;

  if v_auto then
    v_review_result := public.admin_review_deposit(v_request.id,'approved',v_owner);
    return jsonb_build_object(
      'success',true,'duplicate',false,'request_id',v_request.id,
      'status','approved','wallet_credited',true,
      'amount',p_amount,'currency',p_currency,
      'review',v_review_result
    );
  end if;

  return jsonb_build_object(
    'success',true,'duplicate',false,'request_id',v_request.id,
    'status','pending','wallet_credited',false,
    'amount',p_amount,'currency',p_currency,
    'mode','manual_fallback'
  );
end;
$function$;

REVOKE ALL ON FUNCTION public.baran_process_verified_shamcash_deposit(uuid,numeric,text,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.baran_process_verified_shamcash_deposit(uuid,numeric,text,text,boolean) TO service_role;