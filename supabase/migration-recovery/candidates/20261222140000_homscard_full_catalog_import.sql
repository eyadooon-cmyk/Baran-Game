-- Candidate migration: complete HomsCard catalog import registry.
-- Kept outside active migrations while the production migration-provenance gate is frozen.
-- This file is NOT applied to production by this PR.
begin;

create table if not exists public.baran_homscard_import_registry (
  supplier_id uuid not null references public.suppliers(id) on delete restrict,
  supplier_sku text not null check (supplier_sku ~ '^[0-9]{1,10}$'),
  product_id uuid not null references public.products(id) on delete restrict,
  source_name text not null default '',
  source_category text not null default '',
  source_type text not null default '',
  classification_status text not null default 'unclassified'
    check (classification_status in ('classified','unclassified')),
  supplier_available boolean,
  supplier_availability text not null default 'unknown'
    check (supplier_availability in ('available','unavailable','unknown')),
  pricing_ready boolean not null default false,
  delivery_ready boolean not null default false,
  input_ready boolean not null default false,
  admin_enabled boolean not null default false,
  admin_stopped boolean not null default false,
  sale_enabled boolean not null default false,
  source_params jsonb not null default '[]'::jsonb,
  source_qty_values jsonb,
  last_imported_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (supplier_id,supplier_sku)
);

alter table public.baran_homscard_import_registry enable row level security;
revoke all on table public.baran_homscard_import_registry from public,anon,authenticated;
grant all on table public.baran_homscard_import_registry to service_role;

-- Existing supplier SKU duplicates were checked against the current production data: none found.
create unique index if not exists supplier_products_supplier_sku_unique
  on public.supplier_products(supplier_id,supplier_sku);

create index if not exists baran_homscard_import_registry_product_idx
  on public.baran_homscard_import_registry(product_id);
create index if not exists baran_homscard_import_registry_readiness_idx
  on public.baran_homscard_import_registry
  (supplier_availability,pricing_ready,delivery_ready,input_ready,sale_enabled);

create or replace function public.baran_import_homscard_catalog(
  p_supplier_id uuid,
  p_products jsonb
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_item jsonb;
  v_sku text;
  v_name text;
  v_category text;
  v_classification_status text;
  v_source_category text;
  v_source_type text;
  v_cost numeric;
  v_available boolean;
  v_product_id uuid;
  v_code text;
  v_inserted integer := 0;
  v_linked integer := 0;
  v_conflicts integer := 0;
  v_registry integer := 0;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if p_supplier_id is null or p_products is null
     or jsonb_typeof(p_products) <> 'array'
     or jsonb_array_length(p_products) > 10000 then
    raise exception 'Invalid HomsCard import batch';
  end if;

  -- Reject the entire batch before writes if the identity contract is malformed.
  if exists (
    select 1 from jsonb_array_elements(p_products) as e(value)
    where coalesce(e.value->>'sku','') !~ '^[0-9]{1,10}$'
  ) then
    raise exception 'HOMSCARD_IMPORT_INVALID_SKU';
  end if;
  if (select count(*) from jsonb_array_elements(p_products)) <>
     (select count(distinct e.value->>'sku') from jsonb_array_elements(p_products) as e(value)) then
    raise exception 'HOMSCARD_IMPORT_DUPLICATE_SKU';
  end if;

  -- Serialize concurrent complete-catalog imports for this supplier.
  perform pg_advisory_xact_lock(hashtextextended(p_supplier_id::text || ':homscard-full-import',0));

  for v_item in select value from jsonb_array_elements(p_products)
  loop
    v_sku := v_item->>'sku';
    v_source_category := left(coalesce(v_item->>'source_category',''),120);
    v_source_type := left(coalesce(v_item->>'source_type',''),80);
    v_name := left(coalesce(nullif(btrim(v_item->>'name'),''),'HomsCard SKU ' || v_sku),120);
    v_cost := case
      when coalesce(v_item->>'unit_cost','') ~ '^[0-9]+(\.[0-9]+)?$'
        then (v_item->>'unit_cost')::numeric
      else 0
    end;
    v_available := case
      when v_item->>'supplier_available'='true' then true
      when v_item->>'supplier_available'='false' then false
      else null
    end;

    v_category := case
      when lower(v_source_category || ' ' || v_source_type || ' ' || v_name) ~ 'اتصالات|تشريج مباشر|سيرياتيل|ام تي ان|syriatel|mtn' then 'telecom'
      when lower(v_source_category || ' ' || v_source_type || ' ' || v_name) ~ 'محافظ|wallet|تحويل دولارات' then 'wallet'
      when lower(v_source_category || ' ' || v_source_type || ' ' || v_name) ~ 'اشتراك|subscription|netflix|شاهد|iptv' then 'subscription'
      when lower(v_source_category || ' ' || v_source_type || ' ' || v_name) ~ 'vpn' then 'vpn'
      when lower(v_source_category || ' ' || v_source_type || ' ' || v_name) ~ 'بطاقات|gift|psn|itunes|ايتونز|ستيم|steam|فيزا' then 'gift_card'
      when lower(v_source_category || ' ' || v_source_type || ' ' || v_name) ~ 'ai|ذكاء|openai|claude|gemini|muse' then 'ai'
      when lower(v_source_category || ' ' || v_source_type || ' ' || v_name) ~ 'تطبيق|app|domains|livu|sugo|imo|meyo|yoho' then 'app'
      else 'game'
    end;
    v_classification_status := case
      when lower(v_source_category || ' ' || v_source_type || ' ' || v_name) ~
        'اتصالات|تشريج مباشر|سيرياتيل|ام تي ان|syriatel|mtn|محافظ|wallet|تحويل دولارات|اشتراك|subscription|netflix|شاهد|iptv|vpn|بطاقات|gift|psn|itunes|ايتونز|ستيم|steam|فيزا|ai|ذكاء|openai|claude|gemini|muse|تطبيق|app|domains|livu|sugo|imo|meyo|yoho|ألعاب|العاب|لعبة|game|ببجي|pubg|فري فاير|free fire|جواكر|jawaker|لودو|ludo|بلياردو|billiard|delta force|mobile legends'
        then 'classified'
      else 'unclassified'
    end;

    select sp.product_id into v_product_id
      from public.supplier_products sp
     where sp.supplier_id=p_supplier_id and sp.supplier_sku=v_sku
     limit 1;

    if v_product_id is null then
      v_code := 'HOMSCARD_' || v_sku;
      select p.id into v_product_id from public.products p where p.product_code=v_code;

      if v_product_id is not null and not exists (
        select 1 from public.supplier_products sp
         where sp.supplier_id=p_supplier_id and sp.supplier_sku=v_sku
           and sp.product_id=v_product_id
      ) then
        -- Never attach a supplier SKU to an unrelated legacy product merely
        -- because its local product_code happens to match the generated code.
        v_product_id := null;
        v_code := 'HOMSCARD_' || v_sku || '_' || upper(substr(md5(p_supplier_id::text),1,8));
        select p.id into v_product_id from public.products p where p.product_code=v_code;
        if v_product_id is not null then
          raise exception 'HOMSCARD_IMPORT_DETERMINISTIC_CODE_COLLISION for SKU %',v_sku;
        end if;
      end if;
      if v_product_id is not null and exists (
        select 1 from public.supplier_products sp
         where sp.supplier_id=p_supplier_id and sp.product_id=v_product_id
           and sp.supplier_sku is distinct from v_sku
      ) then
        v_product_id := null;
        v_code := 'HOMSCARD_' || v_sku || '_' || upper(substr(md5(p_supplier_id::text),1,8));
        select p.id into v_product_id from public.products p where p.product_code=v_code;
      end if;
      if v_product_id is not null and exists (
        select 1 from public.supplier_products sp
         where sp.product_id=v_product_id
           and (sp.supplier_id<>p_supplier_id or sp.supplier_sku is distinct from v_sku)
      ) then
        raise exception 'HOMSCARD_IMPORT_DETERMINISTIC_CODE_COLLISION for SKU %',v_sku;
      end if;
      if v_product_id is null then
        insert into public.products
          (product_code,category,name,description,price_usd,price_syp,is_active,sort_order,
           catalog_group,catalog_visible,markup_percent)
        values
          (v_code,v_category,v_name,'',0,0,false,9000,'homscard_imported',false,0)
        returning id into v_product_id;
        v_inserted := v_inserted + 1;
      end if;

      -- A non-preferred mapping cannot activate the checkout price triggers.
      insert into public.supplier_products
        (supplier_id,product_id,supplier_sku,unit_cost,currency,is_preferred,notes,input_schema)
      values
        (p_supplier_id,v_product_id,v_sku,greatest(v_cost,0),'USD',false,
         'Imported from HomsCard; sale disabled pending readiness review.','[]'::jsonb)
      on conflict do nothing;

      if exists (
        select 1 from public.supplier_products sp
         where sp.supplier_id=p_supplier_id and sp.supplier_sku=v_sku
           and sp.product_id=v_product_id
      ) then
        v_linked := v_linked + 1;
      else
        raise exception 'HOMSCARD_IMPORT_MAPPING_CONFLICT for SKU %',v_sku;
      end if;
    end if;

    -- Keep costs current for non-preferred imported mappings only. Preferred
    -- mappings remain owned by the existing guarded pricing sync below.
    update public.supplier_products
       set unit_cost=greatest(v_cost,0),currency='USD',updated_at=now()
     where supplier_id=p_supplier_id and supplier_sku=v_sku and is_preferred is false;

    insert into public.baran_homscard_import_registry
      (supplier_id,supplier_sku,product_id,source_name,source_category,source_type,classification_status,
       supplier_available,supplier_availability,pricing_ready,delivery_ready,input_ready,
       admin_enabled,admin_stopped,sale_enabled,source_params,source_qty_values,last_imported_at,updated_at)
    values
      (p_supplier_id,v_sku,v_product_id,v_name,v_source_category,v_source_type,v_classification_status,
       v_available,coalesce(v_item->>'supplier_availability','unknown'),
       false,false,false,false,false,false,
       coalesce(v_item->'params','[]'::jsonb),v_item->'qty_values',now(),now())
    on conflict (supplier_id,supplier_sku) do update set
      product_id=excluded.product_id,
      source_name=excluded.source_name,
      source_category=excluded.source_category,
      source_type=excluded.source_type,
      classification_status=excluded.classification_status,
      supplier_available=excluded.supplier_available,
      supplier_availability=excluded.supplier_availability,
      source_params=excluded.source_params,
      source_qty_values=excluded.source_qty_values,
      last_imported_at=now(),
      updated_at=now();
    v_registry := v_registry + 1;
  end loop;

  return jsonb_build_object(
    'inserted_products',v_inserted,
    'created_mappings',v_linked,
    'registry_rows',v_registry,
    'identity_conflicts',v_conflicts,
    'sale_enabled',0,
    'existing_product_prices_changed',0
  );
end;
$function$;
revoke all on function public.baran_import_homscard_catalog(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.baran_import_homscard_catalog(uuid,jsonb) to service_role;

create or replace function public.baran_homscard_set_import_admin_state(
  p_supplier_id uuid,
  p_supplier_sku text,
  p_stopped boolean
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_row public.baran_homscard_import_registry%rowtype;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if p_supplier_id is null or p_supplier_sku !~ '^[0-9]{1,10}$' or p_stopped is null then
    raise exception 'Invalid HomsCard admin state request';
  end if;
  update public.baran_homscard_import_registry
     set admin_stopped=p_stopped,
         admin_enabled=not p_stopped,
         sale_enabled=false,
         updated_at=now()
   where supplier_id=p_supplier_id and supplier_sku=p_supplier_sku
   returning * into v_row;
  if not found then
    raise exception 'HomsCard import SKU not found' using errcode='P0002';
  end if;
  return jsonb_build_object(
    'supplier_sku',v_row.supplier_sku,
    'admin_stopped',v_row.admin_stopped,
    'admin_enabled',v_row.admin_enabled,
    'sale_enabled',v_row.sale_enabled,
    'updated_at',v_row.updated_at
  );
end;
$function$;
revoke all on function public.baran_homscard_set_import_admin_state(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.baran_homscard_set_import_admin_state(uuid,text,boolean) to service_role;

commit;
