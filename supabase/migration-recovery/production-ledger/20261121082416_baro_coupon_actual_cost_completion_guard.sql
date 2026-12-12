
create or replace function public.baro_coupon_completion_margin_guard()
returns trigger
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_gross_sale_usd numeric;
  v_actual_profit_usd numeric;
  v_allowed_discount_usd numeric;
begin
  if tg_op='UPDATE' and new.status='completed'
     and old.status is distinct from new.status
     and new.coupon_id is not null then
    if new.customer_price_usd is not null then
      v_gross_sale_usd:=new.customer_price_usd+coalesce(new.coupon_discount_usd,0);
    elsif new.customer_price_syp is not null
       and coalesce(new.payment_exchange_rate_snapshot,0)>0 then
      v_gross_sale_usd:=new.customer_price_syp/new.payment_exchange_rate_snapshot
        +coalesce(new.coupon_discount_usd,0);
    else
      raise exception using errcode='55000',
        message='تعذر التحقق من سعر البيع النهائي وسعر الصرف لهذا الطلب؛ أوقفنا الإكمال لحماية الربح.';
    end if;

    if new.supplier_cost_usd is null or new.supplier_cost_usd<=0
       or new.supplier_cost_usd>=v_gross_sale_usd then
      raise exception using errcode='55000',
        message='لا يمكن إكمال طلب القسيمة لأن تكلفة المورد الفعلية غير مؤكدة أو ستسبب خسارة.';
    end if;

    v_actual_profit_usd:=v_gross_sale_usd-new.supplier_cost_usd;
    v_allowed_discount_usd:=floor(v_actual_profit_usd*0.90*100)/100;
    if coalesce(new.coupon_discount_usd,0)>v_allowed_discount_usd then
      raise exception using errcode='55000',
        message='تغيرت تكلفة المورد وأصبح الخصم أعلى من الحد الآمن. أوقفنا الإكمال لمراجعة الطلب.';
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists baro_coupon_completion_margin_guard on public.leo_manual_orders;
create trigger baro_coupon_completion_margin_guard
before update of status,supplier_cost_usd on public.leo_manual_orders
for each row execute function public.baro_coupon_completion_margin_guard();

revoke all on function public.baro_coupon_completion_margin_guard() from public,anon,authenticated;
