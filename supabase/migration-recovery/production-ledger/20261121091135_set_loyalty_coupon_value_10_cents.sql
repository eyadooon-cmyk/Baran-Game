
do $migration$
declare
  v_def text;
  v_oid oid;
begin
  if (select count(*) from public.loyalty_coupons) <> 0
     or (select count(*) from public.loyalty_transactions where transaction_type='redeem') <> 0
     or (select count(*) from public.leo_manual_orders where coupon_id is not null) <> 0 then
    raise exception 'Coupon data already exists; refusing automatic value migration.';
  end if;

  v_def := pg_get_functiondef('public.redeem_loyalty_coupon()'::regprocedure);
  if position('values(v_user_id,v_code,1.00,1000)' in v_def)=0 then
    raise exception 'Unexpected redeem_loyalty_coupon definition; migration stopped.';
  end if;
  v_def := replace(v_def, 'values(v_user_id,v_code,1.00,1000)', 'values(v_user_id,v_code,0.10,1000)');
  v_def := replace(v_def, 'استبدال 1000 نقطة بقسيمة خصم بقيمة 1 دولار', 'استبدال 1000 نقطة بقسيمة خصم بقيمة 10 سنت');
  v_def := replace(v_def, '''discount_amount_usd'',1.00', '''discount_amount_usd'',0.10');
  execute v_def;

  select p.oid into v_oid
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='baro_manual_create_customer_order_with_coupon'
    and p.prokind='f';
  if v_oid is null then
    raise exception 'BARO coupon order function not found.';
  end if;
  v_def := pg_get_functiondef(v_oid);
  if position('v_coupon.discount_amount_usd<>1.00' in v_def)=0
     or position('if v_discount_limit<1.00 then' in v_def)=0
     or position('v_discount_usd:=1.00;' in v_def)=0
     or position('then 1.00 else round(v_rate,0) end;' in v_def)=0 then
    raise exception 'Unexpected BARO coupon validation/discount definition; migration stopped.';
  end if;
  v_def := replace(v_def, 'v_coupon.discount_amount_usd<>1.00', 'v_coupon.discount_amount_usd<>0.10');
  v_def := replace(v_def, 'if v_discount_limit<1.00 then', 'if v_discount_limit<0.10 then');
  v_def := replace(v_def, 'v_discount_usd:=1.00;', 'v_discount_usd:=0.10;');
  v_def := replace(v_def, 'then 1.00 else round(v_rate,0) end;', 'then 0.10 else round(v_rate*0.10,0) end;');
  v_def := replace(v_def, 'قسيمة الدولار', 'قسيمة الخصم');
  execute v_def;

  alter table public.loyalty_coupons
    drop constraint if exists loyalty_coupons_discount_amount_usd_check;
  alter table public.loyalty_coupons
    add constraint loyalty_coupons_discount_amount_usd_check
    check (discount_amount_usd = 0.10);
end
$migration$;
