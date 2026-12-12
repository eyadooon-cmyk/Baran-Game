
alter table public.leo_manual_orders
  add column if not exists coupon_id uuid references public.loyalty_coupons(id) on delete restrict,
  add column if not exists coupon_discount_usd numeric(12,2) not null default 0,
  add column if not exists coupon_discount_amount numeric(18,2),
  add column if not exists coupon_discount_currency text;

alter table public.loyalty_coupons add column if not exists redeemed_order_type text;
alter table public.loyalty_coupons drop constraint if exists loyalty_coupon_redeem_consistency;
alter table public.loyalty_coupons add constraint loyalty_coupon_redeem_consistency check (
  (status='redeemed' and redeemed_at is not null and redeemed_order_id is not null
    and redeemed_order_type in ('baro_manual','automatic'))
  or
  (status<>'redeemed' and redeemed_at is null and redeemed_order_id is null and redeemed_order_type is null)
);

CREATE OR REPLACE FUNCTION public.baro_manual_create_customer_order_with_coupon(p_user_id uuid, p_product_code text, p_player_id text, p_quantity integer, p_customer_note text, p_idempotency_key uuid, p_player_id_confirmed boolean, p_wallet_currency text, p_coupon_code text DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_existing public.leo_manual_orders%rowtype;
  v_product public.leo_manual_products%rowtype;
  v_order public.leo_manual_orders%rowtype;
  v_wallet public.wallets%rowtype;
  v_enabled boolean;
  v_rate numeric;
  v_price numeric;
  v_player text:=pg_catalog.btrim(coalesce(p_player_id,''));
  v_note text:=pg_catalog.btrim(coalesce(p_customer_note,''));
  v_now timestamptz:=pg_catalog.now();
  v_hold_tx uuid;
  v_coupon public.loyalty_coupons%rowtype;
  v_coupon_id uuid;
  v_coupon_code text:=pg_catalog.upper(pg_catalog.btrim(coalesce(p_coupon_code,'')));
  v_discount_usd numeric:=0;
  v_discount_amount numeric:=0;
  v_profit_usd numeric;
  v_discount_limit numeric;
begin
  if p_user_id is null or p_idempotency_key is null or p_player_id_confirmed is not true
     or p_wallet_currency is null or p_wallet_currency not in ('USD','SYP')
     or p_product_code is null or p_product_code !~ '^LEO_[A-Z0-9_]{3,56}$'
     or pg_catalog.length(v_player)<3 or pg_catalog.length(v_player)>80
     or v_player ~ '[[:cntrl:]]' or pg_catalog.length(v_note)>500
     or p_quantity is null or p_quantity<1 or p_quantity>1000000 then
    raise exception using errcode='22023',message='بيانات الطلب أو عملة المحفظة غير صحيحة.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text,0));
  select * into v_existing from public.leo_manual_orders
    where user_id=p_user_id and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.product_code is distinct from p_product_code
       or v_existing.player_id is distinct from v_player
       or v_existing.quantity is distinct from p_quantity
       or v_existing.customer_note is distinct from v_note
       or v_existing.payment_method is distinct from ('wallet_'||pg_catalog.lower(p_wallet_currency)) then
      raise exception using errcode='22023',message='رقم محاولة الطلب مستخدم مع بيانات مختلفة.';
    end if;
    if v_coupon_code<>'' then
      select id into v_coupon_id from public.loyalty_coupons
       where user_id=p_user_id and upper(code)=v_coupon_code and status='redeemed'
         and redeemed_order_id=v_existing.id and redeemed_order_type='baro_manual';
      if v_coupon_id is null or v_existing.coupon_id is distinct from v_coupon_id then
        raise exception using errcode='22023',message='رمز القسيمة لا يطابق محاولة الطلب السابقة.';
      end if;
    elsif v_existing.coupon_id is not null then
      raise exception using errcode='22023',message='محاولة الطلب السابقة مرتبطة بقسيمة؛ أعد إرسال نفس الرمز.';
    end if;
    return pg_catalog.jsonb_build_object('success',true,'replayed',true,'order_id',v_existing.id,
      'status',v_existing.status,'payment_status',v_existing.payment_status,'wallet_changed',true,
      'coupon_discount_usd',coalesce(v_existing.coupon_discount_usd,0),
      'wallet_settlement',(select h.status from public.baro_manual_wallet_holds h where h.order_id=v_existing.id));
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    p_user_id::text || ':' || p_product_code || ':' || pg_catalog.lower(pg_catalog.btrim(v_player)), 0
  ));

  if exists (
    select 1 from public.leo_manual_orders active_order
    where active_order.user_id=p_user_id
      and active_order.product_code=p_product_code
      and pg_catalog.lower(pg_catalog.btrim(active_order.player_id))=pg_catalog.lower(v_player)
      and active_order.status not in ('completed','failed','cancelled')
      and exists (select 1 from public.leo_manual_products product
        where product.product_code=p_product_code and product.category_id='freefire')
  ) then
    raise exception using errcode='23505',
      message='لديك طلب مفتوح لنفس باقة Free Fire ومعرّف اللاعب. انتظر اكتماله أو إلغاءه قبل تكرار الطلب.';
  end if;

  select enabled,usd_syp_rate into v_enabled,v_rate
    from public.baro_manual_settings where id='main' for share;
  if coalesce(v_enabled,false) is not true then
    raise exception using errcode='55000',message='استقبال طلبات BARO متوقف حالياً من الإدارة.';
  end if;
  select * into v_product from public.leo_manual_products
    where product_code=p_product_code for share;
  if not found or v_product.catalog_visible is not true or v_product.purchase_enabled is not true then
    raise exception using errcode='55000',message='هذا المنتج غير متاح للطلب اليدوي حالياً.';
  end if;
  v_price:=case when p_wallet_currency='USD' then v_product.sale_price_usd else v_product.sale_price_syp end;
  if coalesce(v_price,0)<=0 then
    raise exception using errcode='22023',message='سعر المنتج غير متاح بعملة المحفظة المختارة.';
  end if;
  if p_wallet_currency='USD' and v_price<>round(v_price,2) then
    raise exception using errcode='22023',message='سعر الدولار يجب ألا يتجاوز منزلتين عشريتين.';
  end if;
  if p_wallet_currency='SYP' and (v_price<>trunc(v_price) or coalesce(v_rate,0)<=0) then
    raise exception using errcode='22023',message='سعر الليرة أو سعر الصرف غير صالح.';
  end if;
  if v_product.category_id='jawaker' and v_product.group_id='tokens' then
    if p_quantity<10000 or p_quantity>1000000 then
      raise exception using errcode='22023',message='كمية جواكر يجب أن تكون بين 10,000 و1,000,000.';
    end if;
  elsif p_quantity<>1 then
    raise exception using errcode='22023',message='هذا المنتج لا يقبل كمية متغيرة.';
  end if;
  if v_coupon_code<>'' then
    if p_quantity<>1 then
      raise exception using errcode='22023',message='القسيمة متاحة حالياً للطلبات ذات الكمية الواحدة فقط.';
    end if;
    select * into v_coupon from public.loyalty_coupons
      where user_id=p_user_id and upper(code)=v_coupon_code for update;
    if not found or v_coupon.status<>'active' or v_coupon.discount_amount_usd<>1.00
       or v_coupon.points_spent<>1000 then
      raise exception using errcode='22023',message='القسيمة غير صالحة أو مستخدمة أو لا تخص حسابك.';
    end if;
    if coalesce(v_product.sale_price_usd,0)<=0 or v_product.supplier_cost_usd is null
       or v_product.supplier_cost_usd<=0 or v_product.supplier_cost_usd>=v_product.sale_price_usd then
      raise exception using errcode='55000',message='هذه الباقة غير مؤهلة للقسيمة لأن تكلفة المورد أو هامش الربح غير مؤكد.';
    end if;
    v_profit_usd:=round(v_product.sale_price_usd-v_product.supplier_cost_usd,4);
    v_discount_limit:=floor(v_profit_usd*0.90*100)/100;
    if v_discount_limit<1.00 then
      raise exception using errcode='55000',message='لا يمكن استخدام قسيمة الدولار على هذه الباقة دون الإضرار بهامش الربح.';
    end if;
    v_discount_usd:=1.00;
    v_discount_amount:=case when p_wallet_currency='USD' then 1.00 else round(v_rate,0) end;
    if v_discount_amount<=0 or v_discount_amount>=v_price then
      raise exception using errcode='55000',message='قيمة الخصم أكبر من المبلغ المسموح لهذه الباقة.';
    end if;
    v_price:=v_price-v_discount_amount;
    v_coupon_id:=v_coupon.id;
  end if;

  if (select count(*) from public.leo_manual_orders
      where user_id=p_user_id and created_at>pg_catalog.now()-interval '10 minutes')>=5 then
    raise exception using errcode='54000',message='وصلت للحد المؤقت للطلبات. حاول بعد قليل.';
  end if;

  insert into public.wallets(user_id,balance_usd,balance_syp)
    values(p_user_id,0,0) on conflict(user_id) do nothing;
  select * into v_wallet from public.wallets where user_id=p_user_id for update;
  if (p_wallet_currency='USD' and v_wallet.balance_usd<v_price)
     or (p_wallet_currency='SYP' and v_wallet.balance_syp<v_price) then
    raise exception using errcode='22023',message='رصيد محفظتك غير كافٍ لإتمام هذا الطلب.';
  end if;

  insert into public.leo_manual_orders(
    user_id,product_code,player_id,product_name_snapshot,quantity,customer_note,
    displayed_price_usd_snapshot,displayed_price_syp_snapshot,displayed_price_captured_at,
    displayed_exchange_rate_snapshot,payment_exchange_rate_snapshot,
    supplier_id_snapshot,supplier_cost_usd_snapshot,customer_price_usd,customer_price_syp,
    status,payment_status,payment_method,idempotency_key,coupon_id,coupon_discount_usd,
    coupon_discount_amount,coupon_discount_currency
  ) values (
    p_user_id,p_product_code,v_player,v_product.product_name,p_quantity,v_note,
    v_product.sale_price_usd,v_product.sale_price_syp,v_now,v_rate,
    case when p_wallet_currency='USD' then 1 else v_rate end,
    v_product.supplier_id,v_product.supplier_cost_usd,
    case when p_wallet_currency='USD' then v_price else null end,
    case when p_wallet_currency='SYP' then v_price else null end,
    'paid','verified','wallet_'||pg_catalog.lower(p_wallet_currency),p_idempotency_key,
    v_coupon_id,v_discount_usd,v_discount_amount,case when v_coupon_id is null then null else p_wallet_currency end
  ) returning * into v_order;

  if v_coupon_id is not null then
    update public.loyalty_coupons set status='redeemed',redeemed_at=v_now,
      redeemed_order_id=v_order.id,redeemed_order_type='baro_manual'
    where id=v_coupon_id and user_id=p_user_id and status='active';
    if not found then
      raise exception using errcode='55000',message='تعذر تثبيت استخدام القسيمة؛ تم إلغاء الطلب تلقائياً.';
    end if;
  end if;

  if p_wallet_currency='USD' then
    update public.wallets set balance_usd=balance_usd-v_price where user_id=p_user_id;
  else
    update public.wallets set balance_syp=balance_syp-v_price where user_id=p_user_id;
  end if;
  insert into public.wallet_transactions(user_id,amount,currency,transaction_type,description)
  values(p_user_id,-v_price,p_wallet_currency,'baro_manual_order_hold',
    'حجز قيمة طلب BARO #'||pg_catalog.left(v_order.id::text,8))
  returning id into v_hold_tx;

  insert into public.baro_manual_wallet_holds(
    order_id,user_id,amount,currency,exchange_rate_snapshot,hold_transaction_id
  ) values(v_order.id,p_user_id,v_price,p_wallet_currency,
    case when p_wallet_currency='USD' then 1 else v_rate end,v_hold_tx);

  insert into public.leo_manual_order_events(order_id,actor_id,event_type,details)
  values(v_order.id,p_user_id,'customer_order_wallet_reserved',pg_catalog.jsonb_build_object(
    'amount',v_price,'currency',p_wallet_currency,'player_id_confirmed',true,
    'wallet_transaction_id',v_hold_tx,'reserved_at',v_now,
    'coupon_discount_usd',v_discount_usd,'coupon_discount_amount',v_discount_amount,
    'coupon_discount_currency',case when v_coupon_id is null then null else p_wallet_currency end));

  return pg_catalog.jsonb_build_object('success',true,'replayed',false,'order_id',v_order.id,
    'status',v_order.status,'payment_status',v_order.payment_status,'wallet_changed',true,
    'wallet_settlement','reserved','reserved_amount',v_price,'currency',p_wallet_currency,
    'coupon_discount_usd',v_discount_usd,'coupon_discount_amount',v_discount_amount,
    'coupon_id',v_coupon_id);
end;
$function$;


revoke all on function public.baro_manual_create_customer_order_with_coupon(uuid,text,text,integer,text,uuid,boolean,text,text) from public,anon,authenticated;
grant execute on function public.baro_manual_create_customer_order_with_coupon(uuid,text,text,integer,text,uuid,boolean,text,text) to service_role;

create or replace function public.baro_release_coupon_on_failed_baro_order()
returns trigger language plpgsql security definer set search_path=''
as $function$
begin
  if tg_op='UPDATE' and new.status in ('failed','cancelled')
     and old.status is distinct from new.status and new.coupon_id is not null then
    update public.loyalty_coupons
       set status='active',redeemed_at=null,redeemed_order_id=null,redeemed_order_type=null
     where id=new.coupon_id and status='redeemed'
       and redeemed_order_id=new.id and redeemed_order_type='baro_manual';
    if found then
      insert into public.leo_manual_order_events(order_id,actor_id,event_type,details)
      values(new.id,null,'customer_coupon_released',
        jsonb_build_object('coupon_id',new.coupon_id,'reason','order_failed_or_cancelled'));
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists baro_release_coupon_on_failed_order on public.leo_manual_orders;
create trigger baro_release_coupon_on_failed_order
after update of status on public.leo_manual_orders
for each row execute function public.baro_release_coupon_on_failed_baro_order();
revoke all on function public.baro_release_coupon_on_failed_baro_order() from public,anon,authenticated;
