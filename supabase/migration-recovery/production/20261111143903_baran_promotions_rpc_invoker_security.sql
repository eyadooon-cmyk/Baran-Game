
drop policy if exists admin_users_select_self on public.admin_users;
create policy admin_users_select_self on public.admin_users
for select to authenticated
using (user_id = (select auth.uid()));
grant select on public.admin_users to authenticated;

create or replace function public.baran_admin_promotions(p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_code text;
  v_title text;
  v_type text;
  v_value numeric;
  v_currency text;
  v_products text[];
  v_result jsonb;
  v_status text;
begin
  if v_uid is null or not exists (select 1 from public.admin_users a where a.user_id = v_uid) then
    raise exception 'غير مصرح: هذا القسم للإدارة فقط';
  end if;

  if p_action = 'list' then
    select jsonb_build_object(
      'coupons', coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at desc) from public.store_coupons c), '[]'::jsonb),
      'campaigns', coalesce((select jsonb_agg(to_jsonb(m) order by m.priority, m.created_at desc) from public.store_campaigns m), '[]'::jsonb),
      'products', coalesce((select jsonb_agg(jsonb_build_object('product_code',p.product_code,'name',p.name,'category',p.category) order by p.sort_order,p.name) from public.products p where p.is_active = true), '[]'::jsonb)
    ) into v_result;
    return v_result;
  elsif p_action = 'save_coupon' then
    v_code := upper(trim(coalesce(p_payload->>'code','')));
    v_title := trim(coalesce(p_payload->>'title',''));
    v_type := coalesce(p_payload->>'discount_type','');
    v_value := nullif(p_payload->>'discount_value','')::numeric;
    v_currency := nullif(p_payload->>'currency','');
    if v_code !~ '^[A-Z0-9_-]{3,24}$' then raise exception 'رمز الكوبون يجب أن يكون 3 إلى 24 حرفاً أو رقماً'; end if;
    if length(v_title) < 2 or length(v_title) > 100 then raise exception 'اسم الكوبون غير صالح'; end if;
    if v_type not in ('percent','fixed') or v_value is null or v_value <= 0 then raise exception 'نوع أو قيمة الخصم غير صالحة'; end if;
    if v_type = 'percent' and v_value > 50 then raise exception 'الخصم النسبي لا يمكن أن يتجاوز 50%%'; end if;
    if v_type = 'fixed' and (v_currency not in ('USD','SYP') or v_value > 100000000) then raise exception 'عملة أو قيمة الخصم الثابت غير صالحة'; end if;
    if v_type = 'percent' then v_currency := null; end if;
    select coalesce(array_agg(value), '{}'::text[]) into v_products
      from jsonb_array_elements_text(coalesce(p_payload->'product_codes','[]'::jsonb));
    if coalesce(jsonb_array_length(p_payload->'product_codes'),0) = 0 then raise exception 'اختر منتجاً واحداً على الأقل'; end if;
    if exists (select 1 from unnest(v_products) x where not exists (select 1 from public.products p where p.product_code=x and p.is_active=true)) then
      raise exception 'يوجد منتج غير موجود أو غير فعال ضمن الاختيار';
    end if;
    insert into public.store_coupons(code,title,description,discount_type,discount_value,currency,product_codes,min_order_amount,starts_at,ends_at,max_redemptions,per_user_limit,is_active,created_by)
    values(v_code,v_title,left(coalesce(p_payload->>'description',''),500),v_type,v_value,v_currency,v_products,
      greatest(coalesce(nullif(p_payload->>'min_order_amount','')::numeric,0),0),
      nullif(p_payload->>'starts_at','')::timestamptz,nullif(p_payload->>'ends_at','')::timestamptz,
      nullif(p_payload->>'max_redemptions','')::integer,greatest(1,least(100,coalesce(nullif(p_payload->>'per_user_limit','')::integer,1))),
      false,v_uid)
    returning id into v_id;
    return jsonb_build_object('ok',true,'id',v_id,'is_active',false,'message','تم حفظ الكوبون كمسودة غير مفعّلة');
  elsif p_action = 'save_campaign' then
    v_title := trim(coalesce(p_payload->>'title',''));
    if length(v_title) < 3 or length(v_title) > 120 then raise exception 'عنوان العرض يجب أن يكون بين 3 و120 حرفاً'; end if;
    select coalesce(array_agg(value), '{}'::text[]) into v_products
      from jsonb_array_elements_text(coalesce(p_payload->'product_codes','[]'::jsonb));
    if coalesce(jsonb_array_length(p_payload->'product_codes'),0) = 0 then raise exception 'اختر منتجاً واحداً على الأقل'; end if;
    if exists (select 1 from unnest(v_products) x where not exists (select 1 from public.products p where p.product_code=x and p.is_active=true)) then
      raise exception 'يوجد منتج غير موجود أو غير فعال ضمن الاختيار';
    end if;
    insert into public.store_campaigns(title,description,badge_text,product_codes,starts_at,ends_at,status,priority,created_by)
    values(v_title,left(coalesce(p_payload->>'description',''),500),left(coalesce(nullif(p_payload->>'badge_text',''),'عرض'),30),v_products,
      nullif(p_payload->>'starts_at','')::timestamptz,nullif(p_payload->>'ends_at','')::timestamptz,
      'draft',greatest(1,least(9999,coalesce(nullif(p_payload->>'priority','')::integer,100))),v_uid)
    returning id into v_id;
    return jsonb_build_object('ok',true,'id',v_id,'status','draft','message','تم حفظ العرض كمسودة');
  elsif p_action = 'campaign_status' then
    v_id := nullif(p_payload->>'id','')::uuid;
    v_status := p_payload->>'status';
    if v_id is null or v_status not in ('draft','published','paused') then raise exception 'حالة العرض غير صالحة'; end if;
    update public.store_campaigns set status=v_status,updated_at=now() where id=v_id;
    if not found then raise exception 'العرض غير موجود'; end if;
    return jsonb_build_object('ok',true,'id',v_id,'status',v_status);
  else
    raise exception 'عملية غير مدعومة';
  end if;
end;
$$;
revoke all on function public.baran_admin_promotions(text,jsonb) from public, anon;
grant execute on function public.baran_admin_promotions(text,jsonb) to authenticated;
