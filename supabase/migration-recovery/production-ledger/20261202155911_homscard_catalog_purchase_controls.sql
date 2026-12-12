-- Expose per-SKU HomsCard purchase-control state to the admin catalog only.
-- All existing controls retain their current values; missing SKU controls are reported OFF.
create or replace function public.baran_homscard_purchase_control_status(p_product_skus text[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_result jsonb;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'service role required' using errcode='42501';
  end if;
  if p_product_skus is null or cardinality(p_product_skus) > 100 then
    raise exception 'A list of at most 100 product SKUs is required' using errcode='22023';
  end if;
  if exists (
    select 1 from unnest(p_product_skus) as sku
    where sku is null or sku !~ '^[0-9]{1,10}$'
  ) then
    raise exception 'Invalid HomsCard product SKU' using errcode='22023';
  end if;

  select coalesce(jsonb_object_agg(x.sku, jsonb_build_object(
    'enabled', coalesce(c.enabled, false),
    'purchase_allowed', public.baran_homscard_selected_purchase_allows(x.sku)
  )), '{}'::jsonb)
    into v_result
    from (select distinct unnest(p_product_skus) as sku) x
    left join private.baran_purchase_controls c
      on c.scope='product' and c.scope_key=x.sku;

  return v_result;
end;
$function$;

revoke all on function public.baran_homscard_purchase_control_status(text[]) from public, anon, authenticated;
grant execute on function public.baran_homscard_purchase_control_status(text[]) to service_role;
