-- Manager-controlled storefront placement, isolated from supplier identity and purchase controls.
create table if not exists public.storefront_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 60),
  parent_id uuid references public.storefront_categories(id) on delete restrict,
  sort_order integer not null default 100,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint storefront_categories_not_self_parent check (parent_id is null or parent_id <> id)
);
create unique index if not exists storefront_categories_parent_name_key
  on public.storefront_categories (coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(name)));
create index if not exists storefront_categories_active_sort_idx
  on public.storefront_categories (is_active, sort_order, name);

create table if not exists public.product_storefront_placements (
  product_id uuid primary key references public.products(id) on delete cascade,
  category_id uuid not null references public.storefront_categories(id) on delete restrict,
  is_visible boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists product_storefront_placements_category_idx
  on public.product_storefront_placements (category_id, is_visible);

-- Preserve the currently visible, already-approved HomsCard products during the
-- storefront transition. These are initial placements only; future products are
-- assigned by the manager and are not classified by a hard-coded application list.
insert into public.storefront_categories (name, parent_id, sort_order)
select 'ألعاب', null, 10
where not exists (select 1 from public.storefront_categories where parent_id is null and lower(btrim(name))=lower('ألعاب'));
insert into public.storefront_categories (name, parent_id, sort_order)
select 'اتصالات', null, 20
where not exists (select 1 from public.storefront_categories where parent_id is null and lower(btrim(name))=lower('اتصالات'));

with roots as (
  select id, name from public.storefront_categories
  where parent_id is null and name in ('ألعاب','اتصالات')
), children(parent_name, child_name, sort_order) as (
  values
    ('ألعاب','PUBG Mobile',10),
    ('ألعاب','Free Fire',20),
    ('ألعاب','جواكر',30),
    ('ألعاب','بلياردو',40),
    ('ألعاب','ألعاب أخرى',50),
    ('اتصالات','سيريتل',10),
    ('اتصالات','MTN',20)
)
insert into public.storefront_categories (name, parent_id, sort_order)
select children.child_name, roots.id, children.sort_order
from children join roots on roots.name=children.parent_name
where not exists (
  select 1 from public.storefront_categories existing
  where existing.parent_id=roots.id and lower(btrim(existing.name))=lower(btrim(children.child_name))
);

with supplier_products_seed as (
  select p.id as product_id, p.category as local_category,
    lower(coalesce(cc.product_data->>'category','') || ' ' || p.name || ' ' || p.product_code) as identity
  from public.products p
  join public.supplier_products sp on sp.product_id=p.id and sp.is_preferred=true
  join public.suppliers supplier on supplier.id=sp.supplier_id and lower(supplier.name)='homscard'
  left join public.baran_homscard_catalog_cache cc on cc.product_id=sp.supplier_sku and cc.is_present=true
  where p.catalog_group in ('homscard_fixed','homscard_variable')
    and p.is_active=true and p.catalog_visible=true
), target_categories as (
  select seeded.product_id, category.id as category_id
  from supplier_products_seed seeded
  join public.storefront_categories root on root.parent_id is null
    and root.name=case when seeded.local_category='telecom' then 'اتصالات' else 'ألعاب' end
  join public.storefront_categories category on category.parent_id=root.id
    and category.name=case
      when seeded.local_category='telecom' and seeded.identity ~* 'mtn|ام[[:space:]]*تي[[:space:]]*ان' then 'MTN'
      when seeded.local_category='telecom' then 'سيريتل'
      when seeded.identity ~* 'pubg|ببجي' then 'PUBG Mobile'
      when seeded.identity ~* 'free[[:space:]]*fire|freefire|فري[[:space:]]*فاير|فريفاير' then 'Free Fire'
      when seeded.identity ~* 'jawaker|جواكر' then 'جواكر'
      when seeded.identity ~* 'بلياردو|billiard|pool|cash[[:space:]]*ball' then 'بلياردو'
      else 'ألعاب أخرى'
    end
  where seeded.local_category in ('game','telecom')
)
insert into public.product_storefront_placements (product_id, category_id, is_visible)
select product_id, category_id, true from target_categories
on conflict (product_id) do nothing;

alter table public.storefront_categories enable row level security;
alter table public.product_storefront_placements enable row level security;

drop policy if exists storefront_categories_public_read on public.storefront_categories;
create policy storefront_categories_public_read on public.storefront_categories
  for select to anon, authenticated using (is_active = true);
drop policy if exists storefront_categories_admin_all on public.storefront_categories;
create policy storefront_categories_admin_all on public.storefront_categories
  for all to authenticated
  using (exists (select 1 from public.admin_users a where a.user_id = (select auth.uid())))
  with check (exists (select 1 from public.admin_users a where a.user_id = (select auth.uid())));

drop policy if exists product_storefront_placements_public_read on public.product_storefront_placements;
create policy product_storefront_placements_public_read on public.product_storefront_placements
  for select to anon, authenticated
  using (is_visible = true and exists (
    select 1 from public.storefront_categories c
    where c.id = category_id and c.is_active = true
  ));
drop policy if exists product_storefront_placements_admin_all on public.product_storefront_placements;
create policy product_storefront_placements_admin_all on public.product_storefront_placements
  for all to authenticated
  using (exists (select 1 from public.admin_users a where a.user_id = (select auth.uid())))
  with check (exists (select 1 from public.admin_users a where a.user_id = (select auth.uid())));

grant select on public.storefront_categories, public.product_storefront_placements to anon, authenticated;
grant insert, update, delete on public.storefront_categories, public.product_storefront_placements to authenticated;

create or replace function public.baran_admin_storefront_manager(p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_uid uuid := auth.uid();
  v_name text;
  v_parent uuid;
  v_category uuid;
  v_product_code text;
  v_product_id uuid;
  v_visible boolean;
  v_id uuid;
begin
  if v_uid is null or not exists (select 1 from public.admin_users a where a.user_id = v_uid) then
    raise exception 'غير مصرح: إدارة أقسام المتجر للمدير فقط';
  end if;

  if p_action = 'list' then
    return jsonb_build_object(
      'categories', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', c.id, 'name', c.name, 'parent_id', c.parent_id,
          'sort_order', c.sort_order, 'is_active', c.is_active
        ) order by c.sort_order, c.name)
        from public.storefront_categories c
      ), '[]'::jsonb),
      'products', coalesce((
        select jsonb_agg(jsonb_build_object(
          'product_id', p.id, 'product_code', p.product_code, 'name', p.name,
          'supplier_sku', sp.supplier_sku,
          'supplier_category', (select c.product_data->>'category' from public.baran_homscard_catalog_cache c
            where c.product_id=sp.supplier_sku and c.is_present=true order by c.last_seen_at desc limit 1),
          'local_category', p.category,
          'catalog_group', p.catalog_group, 'is_active', p.is_active,
          'catalog_visible', p.catalog_visible,
          'category_id', pl.category_id, 'placement_visible', pl.is_visible
        ) order by p.sort_order, p.name)
        from public.products p
        join public.supplier_products sp on sp.product_id = p.id and sp.is_preferred = true
        join public.suppliers s on s.id = sp.supplier_id and lower(s.name) = 'homscard'
        left join public.product_storefront_placements pl on pl.product_id = p.id
        where p.catalog_group in ('homscard_fixed','homscard_variable')
      ), '[]'::jsonb)
    );
  elsif p_action = 'save_category' then
    v_name := btrim(coalesce(p_payload->>'name',''));
    v_parent := nullif(p_payload->>'parent_id','')::uuid;
    v_id := nullif(p_payload->>'id','')::uuid;
    if char_length(v_name) < 2 or char_length(v_name) > 60 then
      raise exception 'اسم القسم يجب أن يكون بين حرفين و60 حرفاً';
    end if;
    if v_parent is not null and not exists (
      select 1 from public.storefront_categories c where c.id=v_parent and c.parent_id is null and c.is_active=true
    ) then raise exception 'القسم الرئيسي غير صالح؛ الأقسام الفرعية لا تقبل مستوى ثالثاً'; end if;
    if v_id is null then
      insert into public.storefront_categories(name,parent_id,sort_order,created_by)
      values(v_name,v_parent,greatest(-10000,least(10000,coalesce(nullif(p_payload->>'sort_order','')::integer,100))),v_uid)
      returning id into v_id;
    else
      update public.storefront_categories set name=v_name,parent_id=v_parent,
        sort_order=greatest(-10000,least(10000,coalesce(nullif(p_payload->>'sort_order','')::integer,sort_order))),
        updated_at=now()
      where id=v_id and (parent_id is null or not exists (
        select 1 from public.storefront_categories child where child.parent_id=v_id
      ));
      if not found then raise exception 'القسم غير موجود أو لا يمكن تغيير مستواه مع وجود أقسام فرعية'; end if;
    end if;
    return jsonb_build_object('ok',true,'id',v_id);
  elsif p_action = 'category_status' then
    v_id := nullif(p_payload->>'id','')::uuid;
    if v_id is null then raise exception 'معرّف القسم غير صالح'; end if;
    update public.storefront_categories set is_active=coalesce((p_payload->>'is_active')::boolean,false),updated_at=now()
      where id=v_id;
    if not found then raise exception 'القسم غير موجود'; end if;
    return jsonb_build_object('ok',true,'id',v_id);
  elsif p_action = 'place_product' then
    v_product_code := btrim(coalesce(p_payload->>'product_code',''));
    v_category := nullif(p_payload->>'category_id','')::uuid;
    v_visible := coalesce((p_payload->>'is_visible')::boolean,true);
    select p.id into v_product_id
      from public.products p
      join public.supplier_products sp on sp.product_id=p.id and sp.is_preferred=true
      join public.suppliers s on s.id=sp.supplier_id and lower(s.name)='homscard'
      where p.product_code=v_product_code and p.catalog_group in ('homscard_fixed','homscard_variable');
    if v_product_id is null then raise exception 'المنتج غير معتمد محلياً أو لا يملك ربط HomsCard مفضلاً بعد'; end if;
    if v_category is not null and not exists (
      select 1 from public.storefront_categories c where c.id=v_category and c.is_active=true
    ) then raise exception 'اختر قسماً نشطاً من المتجر'; end if;
    if v_category is null then
      delete from public.product_storefront_placements where product_id=v_product_id;
    else
      insert into public.product_storefront_placements(product_id,category_id,is_visible,created_by)
      values(v_product_id,v_category,v_visible,v_uid)
      on conflict (product_id) do update set category_id=excluded.category_id,is_visible=excluded.is_visible,updated_at=now();
    end if;
    return jsonb_build_object('ok',true,'product_code',v_product_code,'category_id',v_category,'is_visible',v_visible);
  else
    raise exception 'عملية إدارة أقسام المتجر غير مدعومة';
  end if;
end;
$function$;

revoke all on function public.baran_admin_storefront_manager(text,jsonb) from public, anon;
grant execute on function public.baran_admin_storefront_manager(text,jsonb) to authenticated;
