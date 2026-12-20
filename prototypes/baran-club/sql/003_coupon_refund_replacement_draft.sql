-- BARAN CLUB coupon replacement after a fully settled completed-order refund.
-- Disposable CI/design contract ONLY. Not a production migration or RPC.
-- A trusted ingestion service must validate provider settlement + original payment intent
-- + original wallet transaction before inserting evidence. No client/service caller may
-- manufacture evidence by passing booleans or amounts to the issuer.
begin;

create table if not exists baran_club_private.refund_settlement_evidence (
  settlement_id text primary key check (length(btrim(settlement_id)) >= 3),
  provider_key text not null check (length(btrim(provider_key)) >= 2),
  provider_event_id text not null check (length(btrim(provider_event_id)) >= 3),
  original_coupon_id uuid not null references baran_club_private.coupons(id) on delete restrict,
  original_order_id uuid not null references public.orders(id) on delete restrict,
  payment_intent_id text not null check (length(btrim(payment_intent_id)) >= 3),
  original_payment_transaction_id text not null check (length(btrim(original_payment_transaction_id)) >= 3),
  original_captured_minor bigint not null check (original_captured_minor > 0),
  prior_settled_refund_minor bigint not null check (prior_settled_refund_minor >= 0),
  this_settled_refund_minor bigint not null check (this_settled_refund_minor > 0),
  cumulative_settled_refund_minor bigint not null check (cumulative_settled_refund_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  original_currency text not null check (original_currency ~ '^[A-Z]{3}$'),
  final_status text not null check (final_status in ('settled','pending','failed','cancelled','review')),
  evidence_digest text not null check (length(btrim(evidence_digest)) >= 32),
  evidence_source text not null check (length(btrim(evidence_source)) >= 3),
  evidence_verified_at timestamptz,
  settled_at timestamptz,
  created_at timestamptz not null default now(),
  unique(provider_key,provider_event_id),
  check (prior_settled_refund_minor + this_settled_refund_minor = cumulative_settled_refund_minor)
);

create table if not exists baran_club_private.coupon_replacement_issuances (
  id uuid primary key default gen_random_uuid(),
  original_coupon_id uuid not null references baran_club_private.coupons(id) on delete restrict,
  original_order_id uuid not null references public.orders(id) on delete restrict,
  replacement_coupon_id uuid not null unique references baran_club_private.coupons(id) on delete restrict,
  refund_settlement_id text not null unique references baran_club_private.refund_settlement_evidence(settlement_id) on delete restrict,
  payment_intent_id text not null,
  original_payment_transaction_id text not null,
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
  p_event_key text,
  p_issued_at timestamptz
) returns jsonb
language plpgsql security definer set search_path=''
as $function$
declare
  v_original baran_club_private.coupons%rowtype;
  v_evidence baran_club_private.refund_settlement_evidence%rowtype;
  v_existing baran_club_private.coupon_replacement_issuances%rowtype;
  v_replacement_id uuid;
  v_actual_discount_usd numeric;
  v_replacement_face_value numeric;
begin
  if p_original_coupon_id is null
     or coalesce(length(btrim(p_refund_settlement_id)),0)<3
     or coalesce(length(btrim(p_event_key)),0)<3
     or p_issued_at is null then
    raise exception 'BARAN CLUB: replacement request identity is invalid';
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
       and v_existing.refund_settlement_id=p_refund_settlement_id then
      return jsonb_build_object('status','already_issued',
        'replacement_coupon_id',v_existing.replacement_coupon_id);
    end if;
    raise exception 'BARAN CLUB: conflicting coupon replacement replay';
  end if;

  select * into v_evidence
    from baran_club_private.refund_settlement_evidence
   where settlement_id=p_refund_settlement_id
     and original_coupon_id=p_original_coupon_id
   for share;
  if not found
     or v_evidence.original_order_id is distinct from v_original.redeemed_order_id
     or v_evidence.final_status<>'settled'
     or v_evidence.evidence_verified_at is null
     or v_evidence.settled_at is null
     or v_evidence.evidence_source is null
     or length(v_evidence.evidence_digest)<32
     or v_evidence.payment_intent_id is null
     or v_evidence.original_payment_transaction_id is null
     or v_evidence.original_captured_minor<=0
     or v_evidence.prior_settled_refund_minor+v_evidence.this_settled_refund_minor
        <>v_evidence.cumulative_settled_refund_minor
     or v_evidence.cumulative_settled_refund_minor<>v_evidence.original_captured_minor
     or v_evidence.currency is distinct from v_evidence.original_currency
     or v_evidence.settled_at>p_issued_at then
    raise exception 'BARAN CLUB: trusted full-refund settlement evidence is missing or invalid';
  end if;

  select (e.metadata->>'discount_usd')::numeric into v_actual_discount_usd
    from baran_club_private.coupon_events e
   where e.coupon_id=p_original_coupon_id and e.event_type='redeemed'
   order by e.created_at desc limit 1;
  if v_actual_discount_usd is null or v_actual_discount_usd<=0
     or v_actual_discount_usd>v_original.discount_amount_usd then
    raise exception 'BARAN CLUB: actual redeemed discount evidence is missing or exceeds coupon face value';
  end if;
  -- Replacement coupons are issued only for the actual applied discount,
  -- rounded down to cents so a replacement can never exceed the refunded benefit.
  v_replacement_face_value:=floor(v_actual_discount_usd*100)/100;
  if v_replacement_face_value<=0 then
    raise exception 'BARAN CLUB: actual applied discount is below the replacement currency precision';
  end if;

  v_replacement_id:=gen_random_uuid();
  insert into baran_club_private.coupons(
    id,user_id,code_hash,points_spent,discount_amount_usd,status,expires_at
  ) values (
    v_replacement_id,v_original.user_id,
    decode(md5(gen_random_uuid()::text),'hex'),0,
    v_replacement_face_value,'active',p_issued_at+interval '30 days'
  );

  insert into baran_club_private.coupon_replacement_issuances(
    original_coupon_id,original_order_id,replacement_coupon_id,
    refund_settlement_id,payment_intent_id,original_payment_transaction_id,
    original_captured_minor,prior_settled_refund_minor,this_settled_refund_minor,
    cumulative_settled_refund_minor,currency,evidence_digest,settled_at,issued_at
  ) values (
    p_original_coupon_id,v_original.redeemed_order_id,v_replacement_id,
    v_evidence.settlement_id,v_evidence.payment_intent_id,v_evidence.original_payment_transaction_id,
    v_evidence.original_captured_minor,v_evidence.prior_settled_refund_minor,v_evidence.this_settled_refund_minor,
    v_evidence.cumulative_settled_refund_minor,v_evidence.currency,v_evidence.evidence_digest,
    v_evidence.settled_at,p_issued_at
  );

  insert into baran_club_private.coupon_events(
    coupon_id,event_key,event_type,reason_code,metadata
  ) values (
    v_replacement_id,p_event_key,'issued','verified_full_refund_replacement',
    jsonb_build_object('original_coupon_id',p_original_coupon_id,
      'original_order_id',v_original.redeemed_order_id,
      'refund_settlement_id',v_evidence.settlement_id,
      'replacement_for_actual_discount_usd',v_actual_discount_usd,
      'replacement_face_value_usd',v_replacement_face_value,
      'points_restored',false,'valid_days',30)
  );

  return jsonb_build_object('status','issued','replacement_coupon_id',v_replacement_id,
    'face_value_usd',v_replacement_face_value,'actual_discount_usd',v_actual_discount_usd,'points_restored',false);
end;
$function$;

create or replace function baran_club_private.reject_refund_evidence_mutation()
returns trigger language plpgsql security definer set search_path=''
as $immutable$
begin
  raise exception 'BARAN CLUB: refund settlement evidence is append-only';
end;
$immutable$;

drop trigger if exists refund_settlement_evidence_no_mutation
  on baran_club_private.refund_settlement_evidence;
create trigger refund_settlement_evidence_no_mutation
before update or delete on baran_club_private.refund_settlement_evidence
for each row execute function baran_club_private.reject_refund_evidence_mutation();

revoke all on table baran_club_private.refund_settlement_evidence from public,anon,authenticated,service_role;
revoke all on table baran_club_private.coupon_replacement_issuances from public,anon,authenticated,service_role;
revoke all on function baran_club_private.issue_full_refund_coupon_replacement(uuid,text,text,timestamptz)
  from public,anon,authenticated;
grant execute on function baran_club_private.issue_full_refund_coupon_replacement(uuid,text,text,timestamptz)
  to service_role;

commit;
