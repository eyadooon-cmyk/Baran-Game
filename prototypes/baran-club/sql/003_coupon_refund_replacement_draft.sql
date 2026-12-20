-- BARAN CLUB coupon replacement after a fully settled completed-order refund.
-- Disposable CI/design contract ONLY. Not a production migration or RPC.
begin;

create table if not exists baran_club_private.coupon_replacement_issuances (
  id uuid primary key default gen_random_uuid(),
  original_coupon_id uuid not null references baran_club_private.coupons(id) on delete restrict,
  original_order_id uuid not null references public.orders(id) on delete restrict,
  replacement_coupon_id uuid not null unique references baran_club_private.coupons(id) on delete restrict,
  refund_settlement_id text not null unique check (length(btrim(refund_settlement_id)) >= 3),
  payment_intent_id text not null check (length(btrim(payment_intent_id)) >= 3),
  original_payment_transaction_id text not null check (length(btrim(original_payment_transaction_id)) >= 3),
  original_captured_minor bigint not null check (original_captured_minor > 0),
  prior_settled_refund_minor bigint not null check (prior_settled_refund_minor >= 0),
  this_settled_refund_minor bigint not null check (this_settled_refund_minor > 0),
  cumulative_settled_refund_minor bigint not null check (cumulative_settled_refund_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  evidence_digest text not null check (length(btrim(evidence_digest)) >= 32),
  settled_at timestamptz not null,
  issued_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique(original_coupon_id),
  unique(original_order_id)
);

create or replace function baran_club_private.issue_full_refund_coupon_replacement(
  p_original_coupon_id uuid,
  p_refund_settlement_id text,
  p_payment_intent_id text,
  p_original_payment_transaction_id text,
  p_original_captured_minor bigint,
  p_prior_settled_refund_minor bigint,
  p_this_settled_refund_minor bigint,
  p_cumulative_settled_refund_minor bigint,
  p_currency text,
  p_original_currency text,
  p_evidence_digest text,
  p_evidence_verified boolean,
  p_provider_final boolean,
  p_settled_at timestamptz,
  p_issued_at timestamptz,
  p_event_key text
) returns jsonb
language plpgsql security definer set search_path=''
as $function$
declare
  v_original baran_club_private.coupons%rowtype;
  v_existing baran_club_private.coupon_replacement_issuances%rowtype;
  v_replacement_id uuid;
begin
  if p_original_coupon_id is null
     or coalesce(length(btrim(p_refund_settlement_id)),0)<3
     or coalesce(length(btrim(p_payment_intent_id)),0)<3
     or coalesce(length(btrim(p_original_payment_transaction_id)),0)<3
     or coalesce(length(btrim(p_event_key)),0)<3
     or coalesce(length(btrim(p_evidence_digest)),0)<32
     or p_evidence_verified is distinct from true
     or p_provider_final is distinct from true
     or p_original_captured_minor is null or p_original_captured_minor<=0
     or p_prior_settled_refund_minor is null or p_prior_settled_refund_minor<0
     or p_this_settled_refund_minor is null or p_this_settled_refund_minor<=0
     or p_cumulative_settled_refund_minor is null
     or p_prior_settled_refund_minor+p_this_settled_refund_minor<>p_cumulative_settled_refund_minor
     or p_cumulative_settled_refund_minor<>p_original_captured_minor
     or p_currency is null or p_currency !~ '^[A-Z]{3}$'
     or p_currency is distinct from p_original_currency
     or p_settled_at is null or p_issued_at is null or p_settled_at>p_issued_at then
    raise exception 'BARAN CLUB: full authoritative refund settlement evidence is invalid';
  end if;

  select * into v_original
    from baran_club_private.coupons
   where id=p_original_coupon_id
   for update;
  if not found or v_original.status<>'redeemed'
     or v_original.redeemed_order_id is null then
    raise exception 'BARAN CLUB: original coupon is not redeemed against a completed order';
  end if;

  select * into v_existing
    from baran_club_private.coupon_replacement_issuances
   where original_coupon_id=p_original_coupon_id
      or refund_settlement_id=p_refund_settlement_id;
  if found then
    if v_existing.original_coupon_id=p_original_coupon_id
       and v_existing.refund_settlement_id=p_refund_settlement_id
       and v_existing.cumulative_settled_refund_minor=p_cumulative_settled_refund_minor
       and v_existing.currency=p_currency then
      return jsonb_build_object('status','already_issued',
        'replacement_coupon_id',v_existing.replacement_coupon_id);
    end if;
    raise exception 'BARAN CLUB: conflicting coupon replacement replay';
  end if;

  v_replacement_id:=gen_random_uuid();
  insert into baran_club_private.coupons(
    id,user_id,code_hash,points_spent,discount_amount_usd,status,expires_at
  ) values (
    v_replacement_id,v_original.user_id,
    decode(md5(gen_random_uuid()::text),'hex'),0,
    v_original.discount_amount_usd,'active',p_issued_at+interval '30 days'
  );

  insert into baran_club_private.coupon_replacement_issuances(
    original_coupon_id,original_order_id,replacement_coupon_id,
    refund_settlement_id,payment_intent_id,original_payment_transaction_id,
    original_captured_minor,prior_settled_refund_minor,this_settled_refund_minor,
    cumulative_settled_refund_minor,currency,evidence_digest,settled_at,issued_at
  ) values (
    p_original_coupon_id,v_original.redeemed_order_id,v_replacement_id,
    p_refund_settlement_id,p_payment_intent_id,p_original_payment_transaction_id,
    p_original_captured_minor,p_prior_settled_refund_minor,p_this_settled_refund_minor,
    p_cumulative_settled_refund_minor,p_currency,p_evidence_digest,p_settled_at,p_issued_at
  );

  insert into baran_club_private.coupon_events(
    coupon_id,event_key,event_type,reason_code,metadata
  ) values (
    v_replacement_id,p_event_key,'issued','verified_full_refund_replacement',
    jsonb_build_object('original_coupon_id',p_original_coupon_id,
      'original_order_id',v_original.redeemed_order_id,
      'refund_settlement_id',p_refund_settlement_id,
      'replacement_for_actual_discount_usd',v_original.discount_amount_usd,
      'points_restored',false,'valid_days',30)
  );

  return jsonb_build_object('status','issued','replacement_coupon_id',v_replacement_id,
    'face_value_usd',v_original.discount_amount_usd,'points_restored',false);
end;
$function$;

revoke all on function baran_club_private.issue_full_refund_coupon_replacement(
 uuid,text,text,text,bigint,bigint,bigint,bigint,text,text,text,boolean,boolean,timestamptz,timestamptz,text
) from public,anon,authenticated;
grant execute on function baran_club_private.issue_full_refund_coupon_replacement(
 uuid,text,text,text,bigint,bigint,bigint,bigint,text,text,text,boolean,boolean,timestamptz,timestamptz,text
) to service_role;

commit;
