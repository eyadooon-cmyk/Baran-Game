\set ON_ERROR_STOP on
-- Disposable PostgreSQL only. Exercises the isolated replacement issuer.
-- The original coupon/order are created and redeemed by coupon-lifecycle.integration.sql.

set role service_role;
do $$
declare
  v jsonb;
  v_id uuid;
begin
  begin
    perform baran_club_private.issue_full_refund_coupon_replacement(
      '30000000-0000-0000-0000-000000000001',
      'refund-partial-not-full','intent-original-1','wallet-payment-1',
      216,0,100,100,'USD','USD',repeat('a',64),true,true,now(),now(),
      'replacement:partial-rejected'
    );
    raise exception 'FAIL: partial refund issued a replacement coupon';
  exception when raise_exception then
    if sqlerrm='FAIL: partial refund issued a replacement coupon' then raise; end if;
  end;

  begin
    perform baran_club_private.issue_full_refund_coupon_replacement(
      '30000000-0000-0000-0000-000000000001',
      'refund-missing-evidence','intent-original-1','wallet-payment-1',
      216,0,216,216,'USD','USD',repeat('b',64),false,true,now(),now(),
      'replacement:missing-proof'
    );
    raise exception 'FAIL: unverified refund evidence issued a replacement coupon';
  exception when raise_exception then
    if sqlerrm='FAIL: unverified refund evidence issued a replacement coupon' then raise; end if;
  end;

  v:=baran_club_private.issue_full_refund_coupon_replacement(
    '30000000-0000-0000-0000-000000000001',
    'refund-settlement-final-1','intent-original-1','wallet-payment-1',
    216,0,216,216,'USD','USD',repeat('c',64),true,true,now(),now(),
    'replacement:full-refund-1'
  );
  if v->>'status'<>'issued' or v->>'points_restored'<>'false'
     or (v->>'face_value_usd')::numeric<>0.16 then
    raise exception 'FAIL: full settled refund did not issue exact replacement: %',v;
  end if;
  v_id:=(v->>'replacement_coupon_id')::uuid;

  v:=baran_club_private.issue_full_refund_coupon_replacement(
    '30000000-0000-0000-0000-000000000001',
    'refund-settlement-final-1','intent-original-1','wallet-payment-1',
    216,0,216,216,'USD','USD',repeat('c',64),true,true,now(),now(),
    'replacement:full-refund-1-replay'
  );
  if v->>'status'<>'already_issued' or (v->>'replacement_coupon_id')::uuid<>v_id then
    raise exception 'FAIL: replay did not return the same replacement coupon: %',v;
  end if;

  begin
    perform baran_club_private.issue_full_refund_coupon_replacement(
      '30000000-0000-0000-0000-000000000001',
      'different-settlement-conflict','intent-original-1','wallet-payment-1',
      216,0,216,216,'USD','USD',repeat('d',64),true,true,now(),now(),
      'replacement:conflict'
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
end;
$verify$;

select 'BARAN CLUB isolated full-refund coupon replacement integration: PASS' as result;
