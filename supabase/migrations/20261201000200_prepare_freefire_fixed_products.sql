-- Prepare only the five approved Free Fire HomsCard fixed packages.
-- Products remain hidden and inactive until customer sale prices are explicitly approved.
-- Supplier unit costs are sourced from the latest successful live audit, never hardcoded.
with approved(supplier_sku, product_code, product_name, sort_order) as (
  values
    ('95','FREEFIRE_ROBOT_110','فري فاير — 110 جوهرة',10),
    ('96','FREEFIRE_ROBOT_210','فري فاير — 210 جوهرة',20),
    ('92','FREEFIRE_ROBOT_583','فري فاير — 583 جوهرة',30),
    ('93','FREEFIRE_ROBOT_1188','فري فاير — 1188 جوهرة',40),
    ('94','FREEFIRE_ROBOT_2420','فري فاير — 2420 جوهرة',50)
)
insert into public.products (
  product_code, category, name, description, price_usd, price_syp,
  is_active, sort_order, catalog_group, catalog_visible, markup_percent
)
select
  a.product_code,'game',a.product_name,
  'شحن جواهر Free Fire عبر Player ID. السعر قيد الاعتماد؛ الشراء متوقف حالياً.',
  0,0,false,a.sort_order,'homscard_fixed',false,4
from approved a
on conflict (product_code) do nothing;

with approved(supplier_sku, product_code) as (
  values ('95','FREEFIRE_ROBOT_110'),('96','FREEFIRE_ROBOT_210'),
         ('92','FREEFIRE_ROBOT_583'),('93','FREEFIRE_ROBOT_1188'),
         ('94','FREEFIRE_ROBOT_2420')
), latest_audit as (
  select distinct on (ai.product_id)
    ai.product_id, ai.product_data, ai.page_data, ai.updated_at
  from public.baran_homscard_audit_items ai
  where ai.page_status='success'
  order by ai.product_id,ai.updated_at desc
), verified as (
  select a.supplier_sku,a.product_code,
         (la.product_data->>'price')::numeric(20,8) as unit_cost
  from approved a
  join latest_audit la on la.product_id=a.supplier_sku
  where la.updated_at >= now()-interval '24 hours'
    and la.product_data->>'product_type'='package'
    and coalesce((la.product_data->>'available')::boolean,false)=true
    and jsonb_typeof(la.product_data->'params')='array'
    and jsonb_array_length(la.product_data->'params')=1
    and coalesce(la.product_data->'params'->>0,'') ~* 'player\s*id'
    and coalesce(la.page_data->>'text','') ~* 'player\s*id'
    and (la.product_data->>'price')::numeric > 0
)
insert into public.supplier_products(
  supplier_id,product_id,supplier_sku,unit_cost,currency,is_preferred,
  notes,input_schema
)
select s.id,p.id,v.supplier_sku,v.unit_cost,'USD',true,
  'Live-audit verified Free Fire package mapping. Customer product remains inactive until sale price approval.',
  '[{"name":"player_id","label":"Player ID","type":"text","required":true,"min_length":2,"max_length":100}]'::jsonb
from verified v
join public.suppliers s on lower(s.name)='homscard'
join public.products p on p.product_code=v.product_code
where p.catalog_group='homscard_fixed'
on conflict(supplier_id,product_id) do update
set supplier_sku=excluded.supplier_sku,
    unit_cost=excluded.unit_cost,
    currency='USD',
    is_preferred=true,
    notes=excluded.notes,
    input_schema=excluded.input_schema,
    updated_at=now();

-- Explicitly keep all five product rows hidden and inactive after seeding.
update public.products
set is_active=false,catalog_visible=false,price_usd=0,price_syp=0,
    catalog_group='homscard_fixed',updated_at=now()
where product_code in (
  'FREEFIRE_ROBOT_110','FREEFIRE_ROBOT_210','FREEFIRE_ROBOT_583',
  'FREEFIRE_ROBOT_1188','FREEFIRE_ROBOT_2420'
);
