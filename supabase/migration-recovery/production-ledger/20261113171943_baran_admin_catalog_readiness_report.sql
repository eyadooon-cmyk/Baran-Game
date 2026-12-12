
create or replace function public.baran_admin_catalog_readiness()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_rate numeric;
  v_products jsonb;
  v_total integer;
  v_price_ready integer;
  v_supplier_ready integer;
begin
  select exchange_rate into v_rate
  from public.store_settings
  where id = 'main';

  with report as (
    select
      p.product_code,
      p.name,
      p.category,
      p.is_active,
      p.price_usd,
      p.price_syp,
      (p.price_usd is not null and p.price_usd > 0 and v_rate is not null and v_rate > 0) as price_ready,
      exists (
        select 1 from public.supplier_products sp
        where sp.product_id = p.id
      ) as has_mapping,
      exists (
        select 1
        from public.supplier_products sp
        join public.suppliers s on s.id = sp.supplier_id and s.is_active = true
        where sp.product_id = p.id
      ) as has_active_supplier,
      exists (
        select 1
        from public.supplier_products sp
        join public.suppliers s on s.id = sp.supplier_id and s.is_active = true
        where sp.product_id = p.id
          and nullif(btrim(coalesce(sp.supplier_sku, '')), '') is not null
          and sp.unit_cost is not null and sp.unit_cost >= 0
      ) as has_sku_and_cost,
      exists (
        select 1
        from public.supplier_products sp
        join public.suppliers s on s.id = sp.supplier_id and s.is_active = true
        join private.baran_supplier_api_configs c on c.supplier_id = s.id
        where sp.product_id = p.id
          and nullif(btrim(coalesce(sp.supplier_sku, '')), '') is not null
          and sp.unit_cost is not null and sp.unit_cost >= 0
          and c.integration_enabled = true
          and c.execution_enabled = true
          and c.connection_status = 'ready'
          and c.create_order_path is not null
          and c.auth_secret_name is not null
      ) as has_api_ready,
      exists (
        select 1
        from public.supplier_products sp
        join public.suppliers s on s.id = sp.supplier_id and s.is_active = true
        join private.baran_supplier_api_configs c on c.supplier_id = s.id
        join private.baran_supplier_balance_snapshots b on b.supplier_id = s.id
        where sp.product_id = p.id
          and c.integration_enabled = true
          and c.execution_enabled = true
          and c.connection_status = 'ready'
          and b.status = 'ok'
          and b.balance is not null
          and b.checked_at >= now() - interval '10 minutes'
      ) as has_recent_balance,
      exists (
        select 1
        from public.supplier_products sp
        join public.suppliers s on s.id = sp.supplier_id and s.is_active = true
        join private.baran_supplier_api_configs c on c.supplier_id = s.id
        join lateral (
          select b.balance, b.currency, b.status, b.checked_at
          from private.baran_supplier_balance_snapshots b
          where b.supplier_id = s.id
          order by b.checked_at desc
          limit 1
        ) b on true
        where sp.product_id = p.id
          and nullif(btrim(coalesce(sp.supplier_sku, '')), '') is not null
          and sp.unit_cost is not null and sp.unit_cost >= 0
          and c.integration_enabled = true
          and c.execution_enabled = true
          and c.connection_status = 'ready'
          and c.create_order_path is not null
          and c.auth_secret_name is not null
          and b.status = 'ok'
          and b.balance is not null
          and b.checked_at >= now() - interval '10 minutes'
          and case
            when sp.currency = b.currency then b.balance >= sp.unit_cost
            when sp.currency = 'USD' and b.currency = 'SYP' and v_rate > 0 then b.balance >= sp.unit_cost * v_rate
            when sp.currency = 'SYP' and b.currency = 'USD' and v_rate > 0 then b.balance >= sp.unit_cost / v_rate
            else false
          end
      ) as supplier_ready
    from public.products p
  )
  select
    count(*),
    count(*) filter (where price_ready),
    count(*) filter (where supplier_ready),
    coalesce(jsonb_agg(
      jsonb_build_object(
        'product_code', product_code,
        'name', name,
        'category', category,
        'active', is_active,
        'price_ready', price_ready,
        'price_usd', price_usd,
        'price_syp', price_syp,
        'has_mapping', has_mapping,
        'has_active_supplier', has_active_supplier,
        'has_sku_and_cost', has_sku_and_cost,
        'has_api_ready', has_api_ready,
        'has_recent_balance', has_recent_balance,
        'supplier_ready', supplier_ready,
        'fulfillment_gate_open', false,
        'launch_ready', false,
        'blockers', to_jsonb(array_remove(array[
          case when not is_active then 'المنتج غير مفعّل' end,
          case when not price_ready then 'سعر البيع بالدولار أو سعر الصرف غير معتمد' end,
          case when not has_mapping then 'لا يوجد ربط منتج بمورد' end,
          case when has_mapping and not has_active_supplier then 'لا يوجد مورد مفعّل لهذا المنتج' end,
          case when has_active_supplier and not has_sku_and_cost then 'رمز SKU أو تكلفة المورد ناقصة' end,
          case when has_sku_and_cost and not has_api_ready then 'إعداد API للمورد غير جاهز' end,
          case when has_api_ready and not has_recent_balance then 'لا يوجد فحص رصيد مورد ناجح خلال آخر 10 دقائق' end,
          case when has_recent_balance and not supplier_ready then 'رصيد المورد لا يغطي التكلفة أو العملة غير متوافقة' end,
          'بوابة التنفيذ مغلقة حتى اكتمال واختبار الإرسال والتحقق والاسترداد'
        ], null))
      ) order by product_code
    ), '[]'::jsonb)
  into v_total, v_price_ready, v_supplier_ready, v_products
  from report;

  return jsonb_build_object(
    'generated_at', now(),
    'exchange_rate_valid', coalesce(v_rate > 0, false),
    'total_products', coalesce(v_total, 0),
    'price_ready_products', coalesce(v_price_ready, 0),
    'supplier_ready_products', coalesce(v_supplier_ready, 0),
    'launch_ready_products', 0,
    'fulfillment_gate_open', false,
    'products', coalesce(v_products, '[]'::jsonb)
  );
end;
$function$;

revoke all on function public.baran_admin_catalog_readiness() from public, anon, authenticated;
grant execute on function public.baran_admin_catalog_readiness() to service_role;
