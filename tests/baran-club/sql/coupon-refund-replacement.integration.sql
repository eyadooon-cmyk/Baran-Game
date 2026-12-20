\set ON_ERROR_STOP on
-- Disposable PostgreSQL only. Synthetic trusted-ingestion fixtures are inserted as owner.
-- The issuer accepts only a settlement ID and reads evidence from its private ledger.

insert into baran_club_private.refund_settlement_evidence(
 settlement_id,provider_key,provider_event_id,original_coupon_id,original_order_id,
 payment_intent_id,original_payment_transaction_id,original_captured_minor,
 prior_settled_refund_minor,this_settled_refund_minor,cumulative_settled_refund_minor,
 currency,original_currency,final_status,evidence_digest,evidence_source,
 evidence_verified_at,settled_at
) values
 ('refund-partial-not-full','test-provider','evt-partial-1',
  '30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',
  'intent-original-1','wallet-payment-1',216,0,100,100,'USD','USD','settled',
  repeat('a',64),'synthetic-ci-fixture',now(),now()),
 ('refund-settlement-final-1','test-provider','evt-final-1',
  '30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',
  'intent-original-1','wallet-payment-1',216,100,116,216,'USD','USD','settled',
  repeat('c',64),'synthetic-ci-fixture',now(),now());

insert into baran_club_private.refund_settlement_evidence(
 settlement_id,provider_key,provider_event_id,original_coupon_id,original_order_id,
 payment_intent_id,original_payment_transaction_id,original_captured_minor,
 prior_settled_refund_minor,this_settled_refund_minor,cumulative_settled_refund_minor,
 currency,original_currency,final_status,evidence_digest,evidence_source,evidence_verified_at,settled_at
)
select 'refund-e2e-capped-discount','test-provider','evt-e2e-capped-discount',
 '30000000-0000-0000-0000-000000009006',c.redeemed_order_id,
 (select pi.id::text from private.baran_payment_intents pi where pi.order_id=c.redeemed_order_id and pi.provider_key='wallet'),
 (select wt.id::text from public.wallet_transactions wt where wt.order_id=c.redeemed_order_id and wt.transaction_type='order_payment'),
 860,0,860,860,'USD','USD','settled',repeat('d',64),'synthetic-ci-fixture',now(),now()
from baran_club_private.coupons c
where c.id='30000000-0000-0000-0000-000000009006' and c.status='redeemed';

insert into baran_club_private.refund_settlement_evidence(
 settlement_id,provider_key,provider_event_id,original_coupon_id,original_order_id,
 payment_intent_id,original_payment_transaction_id,original_captured_minor,
 prior_settled_refund_minor,this_settled_refund_minor,cumulative_settled_refund_minor,
 currency,original_currency,final_status,evidence_digest,evidence_source,evidence_verified_at,settled_at
)
select 'refund-e2e-syp-capped-discount','test-provider','evt-e2e-syp-capped-discount',
 '30000000-0000-0000-0000-000000009008',c.redeemed_order_id,
 (select pi.id::text from private.baran_payment_intents pi where pi.order_id=c.redeemed_order_id and pi.provider_key='wallet'),
 (select wt.id::text from public.wallet_transactions wt where wt.order_id=c.redeemed_order_id and wt.transaction_type='order_payment'),
 1374,0,1374,1374,'SYP','SYP','settled',repeat('e',64),'synthetic-ci-fixture',now(),now()
from baran_club_private.coupons c
where c.id='30000000-0000-0000-0000-000000009008' and c.status='redeemed';

set role service_role;
do $$
declare v jsonb; v_id uuid;
begin
  begin
    perform baran_club_private.issue_full_refund_coupon_replacement(
      '30000000-0000-0000-0000-000000000001',
      'refund-partial-not-full','replacement:partial-rejected',now()
    );
    raise exception 'FAIL: partial refund issued a replacement coupon';
  exception when raise_exception then
    if sqlerrm='FAIL: partial refund issued a replacement coupon' then raise; end if;
  end;

  begin
    perform baran_club_private.issue_full_refund_coupon_replacement(
      '30000000-0000-0000-0000-000000000001',
      'refund-missing-evidence','replacement:missing-proof',now()
    );
    raise exception 'FAIL: missing settlement evidence issued a replacement coupon';
  exception when raise_exception then
    if sqlerrm='FAIL: missing settlement evidence issued a replacement coupon' then raise; end if;
  end;

  v:=baran_club_private.issue_full_refund_coupon_replacement(
    '30000000-0000-0000-0000-000000000001',
    'refund-settlement-final-1','replacement:full-refund-1',now()
  );
  if v->>'status'<>'issued' or v->>'points_restored'<>'false'
     or (v->>'face_value_usd')::numeric<>0.16 then
    raise exception 'FAIL: full settled refund did not issue exact replacement: %',v;
  end if;
  v_id:=(v->>'replacement_coupon_id')::uuid;

  v:=baran_club_private.issue_full_refund_coupon_replacement(
    '30000000-0000-0000-0000-000000000001',
    'refund-settlement-final-1','replacement:full-refund-1-replay',now()
  );
  if v->>'status'<>'already_issued' or (v->>'replacement_coupon_id')::uuid<>v_id then
    raise exception 'FAIL: replay did not return the same replacement coupon: %',v;
  end if;

  begin
    perform baran_club_private.issue_full_refund_coupon_replacement(
      '30000000-0000-0000-0000-000000000001',
      'different-settlement-conflict','replacement:conflict',now()
    );
    raise exception 'FAIL: conflicting second settlement issued another replacement';
  exception when raise_exception then
    if sqlerrm='FAIL: conflicting second settlement issued another replacement' then raise; end if;
  end;
end;
$$;
reset role;

do $verify$
declare v_replacement uuid;
begin
  select replacement_coupon_id into v_replacement
    from baran_club_private.coupon_replacement_issuances
   where original_coupon_id='30000000-0000-0000-0000-000000000001';
  if (select count(*) from baran_club_private.coupon_replacement_issuances
      where original_coupon_id='30000000-0000-0000-0000-000000000001')<>1
     or (select points_spent from baran_club_private.coupons where id=v_replacement)<>0
     or (select discount_amount_usd from baran_club_private.coupons where id=v_replacement)<>0.16
     or (select expires_at from baran_club_private.coupons where id=v_replacement)
        < now()+interval '29 days'
     or (select status from baran_club_private.coupons
         where id='30000000-0000-0000-0000-000000000001')<>'redeemed' then
    raise exception 'FAIL: replacement projection, no-points-restoration, expiry, or original immutability failed';
  end if;
  if has_table_privilege('service_role','baran_club_private.refund_settlement_evidence','SELECT')
     or has_table_privilege('authenticated','baran_club_private.refund_settlement_evidence','SELECT')
     or has_table_privilege('service_role','baran_club_private.refund_settlement_evidence','INSERT')
     or has_table_privilege('service_role','baran_club_private.refund_settlement_evidence','UPDATE')
     or has_table_privilege('service_role','baran_club_private.refund_settlement_evidence','DELETE') then
    raise exception 'FAIL: untrusted roles can access or mutate private settlement evidence';
  end if;
  begin
    update baran_club_private.refund_settlement_evidence
       set final_status='failed'
     where settlement_id='refund-settlement-final-1';
    raise exception 'FAIL: settlement evidence was mutable';
  exception when raise_exception then
    if sqlerrm='FAIL: settlement evidence was mutable' then raise; end if;
  end;
end;
$verify$;

set role service_role;
do $capped$
declare v jsonb; v_replacement uuid;
begin
 v:=baran_club_private.issue_full_refund_coupon_replacement(
  '30000000-0000-0000-0000-000000009006',
  'refund-e2e-capped-discount','replacement:e2e-capped-discount',now()
 );
 if v->>'status' is distinct from 'issued'
    or (v->>'actual_discount_usd')::numeric is distinct from 0.20
    or (v->>'face_value_usd')::numeric is distinct from 0.20 then
  raise exception 'FAIL: capped-discount refund replacement did not use actual applied discount: %',v;
 end if;
 v_replacement:=(v->>'replacement_coupon_id')::uuid;
 if (select discount_amount_usd from baran_club_private.coupons where id=v_replacement) is distinct from 0.20
    or (select points_spent from baran_club_private.coupons where id=v_replacement)<>0 then
  raise exception 'FAIL: replacement coupon face value or points restoration is incorrect';
 end if;
end;
$capped$;
reset role;

set role service_role;
do $syp_capped$
declare v jsonb; v_replacement uuid;
begin
 v:=baran_club_private.issue_full_refund_coupon_replacement(
  '30000000-0000-0000-0000-000000009008',
  'refund-e2e-syp-capped-discount','replacement:e2e-syp-capped-discount',now()
 );
 if v->>'status' is distinct from 'issued'
    or (v->>'actual_discount_usd')::numeric is distinct from 0.19906103
    or (v->>'face_value_usd')::numeric is distinct from 0.19 then
  raise exception 'FAIL: SYP refund replacement did not floor actual applied USD-equivalent discount: %',v;
 end if;
 v_replacement:=(v->>'replacement_coupon_id')::uuid;
 if (select discount_amount_usd from baran_club_private.coupons where id=v_replacement) is distinct from 0.19
    or (select points_spent from baran_club_private.coupons where id=v_replacement)<>0 then
  raise exception 'FAIL: SYP replacement face value or points restoration is incorrect';
 end if;
end;
$syp_capped$;
reset role;

select 'BARAN CLUB trusted-evidence full-refund replacement integration: PASS' as result;
