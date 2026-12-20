\set ON_ERROR_STOP on
-- Synthetic migration rehearsal only. Uses TEMP tables; never alters production-shaped
-- public.products/public.orders and never performs a production backfill.
begin;

create temporary table rehearsal_suppliers (
  supplier_id text primary key,
  is_active boolean not null,
  automatic_route_enabled boolean not null
) on commit drop;

create temporary table rehearsal_supplier_products (
  product_code text not null,
  supplier_id text not null,
  is_preferred boolean not null,
  is_active boolean not null,
  supplier_sku text,
  primary key (product_code, supplier_id)
) on commit drop;

create temporary table rehearsal_products (
  product_code text primary key,
  catalog_group text not null,
  is_retired boolean not null default false,
  is_active boolean not null default true,
  purchase_allowed boolean not null default true,
  catalog_fulfillment_class text not null default 'review_required'
    check (catalog_fulfillment_class in ('automatic_supplier','manual_only','review_required'))
) on commit drop;

create temporary table rehearsal_orders (
  order_id text primary key,
  product_code text not null,
  catalog_fulfillment_class text not null default 'review_required'
    check (catalog_fulfillment_class in ('automatic_supplier','manual_only','review_required')),
  created_before_cutover boolean not null default false
) on commit drop;

create temporary table rehearsal_award_control (
  award_entry_enabled boolean not null default false
) on commit drop;
insert into rehearsal_award_control values(false);

-- A server-owned refresh routine models ongoing eligibility for products added or
-- activated after the initial catalog backfill. It is not a storefront visibility rule.
create function pg_temp.refresh_product_provenance(p_product_code text)
returns text language plpgsql as $refresh$
declare
  v_class text := 'review_required';
begin
  -- Explicitly retired/manual catalog rows remain manual_only; the refresh
  -- routine must not silently downgrade their declared fulfillment class.
  if exists (
    select 1 from rehearsal_products p
    where p.product_code=p_product_code
      and p.catalog_group='manual_retired'
  ) then
    v_class := 'manual_only';
  elsif exists (
    select 1
    from rehearsal_products p
    where p.product_code=p_product_code
      and p.is_active
      and p.purchase_allowed
      and not p.is_retired
      and p.catalog_group in ('homscard_fixed','homscard_variable','homscard_wallet')
      and (
        select count(*)
        from rehearsal_supplier_products sp
        join rehearsal_suppliers s on s.supplier_id=sp.supplier_id
        where sp.product_code=p.product_code
          and sp.is_preferred and sp.is_active
          and nullif(btrim(sp.supplier_sku),'') is not null
          and s.is_active and s.automatic_route_enabled
      )=1
  ) then
    v_class := 'automatic_supplier';
  end if;
  update rehearsal_products
    set catalog_fulfillment_class=v_class
    where product_code=p_product_code;
  return v_class;
end
$refresh$;

-- Event-driven rehearsal: changes to products, supplier mappings, supplier readiness,
-- and product purchase controls automatically refresh the affected product class.
create function pg_temp.refresh_product_provenance_trigger()
returns trigger language plpgsql as $trigger$
declare
  v_code text;
begin
  if tg_table_name='rehearsal_products' then
    v_code := case when tg_op='DELETE' then old.product_code else new.product_code end;
    if tg_op='DELETE' then return old; else perform pg_temp.refresh_product_provenance(v_code); return new; end if;
  elsif tg_table_name='rehearsal_supplier_products' then
    -- A mapping UPDATE can move a row between products. Refresh both sides so
    -- the former product loses stale eligibility and the new product is evaluated.
    if tg_op='UPDATE' and old.product_code is distinct from new.product_code then
      perform pg_temp.refresh_product_provenance(old.product_code);
    end if;
    v_code := case when tg_op='DELETE' then old.product_code else new.product_code end;
    perform pg_temp.refresh_product_provenance(v_code);
    if tg_op='DELETE' then return old; else return new; end if;
  elsif tg_table_name='rehearsal_suppliers' then
    for v_code in
      select distinct product_code from rehearsal_supplier_products
      where supplier_id=case when tg_op='DELETE' then old.supplier_id else new.supplier_id end
    loop
      perform pg_temp.refresh_product_provenance(v_code);
    end loop;
    if tg_op='DELETE' then return old; else return new; end if;
  end if;
  return null;
end
$trigger$;

create trigger rehearsal_product_provenance_refresh
after insert or update of catalog_group,is_retired,is_active,purchase_allowed on rehearsal_products
for each row execute function pg_temp.refresh_product_provenance_trigger();

create trigger rehearsal_mapping_provenance_refresh
after insert or update or delete on rehearsal_supplier_products
for each row execute function pg_temp.refresh_product_provenance_trigger();

create trigger rehearsal_supplier_provenance_refresh
after update of is_active,automatic_route_enabled or delete on rehearsal_suppliers
for each row execute function pg_temp.refresh_product_provenance_trigger();

-- The order-time classification is immutable after insert, even if a caller can
-- otherwise update the disposable order fixture.
create function pg_temp.reject_order_provenance_change()
returns trigger language plpgsql as $guard$
begin
  if new.catalog_fulfillment_class is distinct from old.catalog_fulfillment_class then
    raise exception 'BARAN CLUB: order catalog provenance is immutable';
  end if;
  return new;
end
$guard$;
create trigger rehearsal_order_provenance_immutable
before update of catalog_fulfillment_class on rehearsal_orders
for each row execute function pg_temp.reject_order_provenance_change();

insert into rehearsal_suppliers values
 ('homscard',true,true),
 ('inactive_supplier',false,true),
 ('route_disabled',true,false),
 ('second_active_supplier',true,true);

-- Rehearse the observed catalog mix (54 fixed, 1 variable, 3 wallet).
insert into rehearsal_products(product_code,catalog_group)
select 'FIX-'||g,'homscard_fixed' from generate_series(1,54) g;
insert into rehearsal_products
  (product_code,catalog_group,is_retired,is_active,purchase_allowed,catalog_fulfillment_class)
values
 ('VAR-1','homscard_variable',false,true,true,'review_required'),
 ('WAL-1','homscard_wallet',false,true,false,'review_required'),
 ('WAL-2','homscard_wallet',false,true,false,'review_required'),
 ('WAL-3','homscard_wallet',false,true,false,'review_required');

-- Two fixed Jawaker products and all three wallet products are currently blocked
-- by explicit per-product purchase controls in the live HomsCard route gate.
update rehearsal_products set purchase_allowed=false where product_code in ('FIX-53','FIX-54');

-- Valid preferred mappings for all 58 observed rows; wallet visibility is intentionally
-- not represented here because visibility must not determine fulfillment provenance.
insert into rehearsal_supplier_products
select product_code,'homscard',true,true,'SKU-'||product_code
from rehearsal_products;

-- Additional negative/ambiguous fixtures.
insert into rehearsal_products
  (product_code,catalog_group,is_retired,is_active,purchase_allowed,catalog_fulfillment_class)
values
 ('MANUAL-1','manual_retired',true,true,true,'manual_only'),
 ('NO-MAP','homscard_fixed',false,true,true,'review_required'),
 ('NO-SKU','homscard_fixed',false,true,true,'review_required'),
 ('DUP-MAP','homscard_fixed',false,true,true,'review_required'),
 ('INACTIVE-SUPPLIER','homscard_fixed',false,true,true,'review_required'),
 ('ROUTE-OFF','homscard_fixed',false,true,true,'review_required');

insert into rehearsal_supplier_products values
 ('NO-SKU','homscard',true,true,null),
 ('DUP-MAP','homscard',true,true,'SKU-DUP-A'),
 ('DUP-MAP','second_active_supplier',true,true,'SKU-DUP-B'),
 ('INACTIVE-SUPPLIER','inactive_supplier',true,true,'SKU-INACTIVE'),
 ('ROUTE-OFF','route_disabled',true,true,'SKU-ROUTE-OFF');

-- Backfill only catalog rows with exactly one preferred active mapping to an active
-- supplier whose automatic route is enabled and with a non-empty supplier SKU.
with eligible as (
  select p.product_code
  from rehearsal_products p
  join rehearsal_supplier_products sp on sp.product_code=p.product_code
    and sp.is_preferred and sp.is_active and nullif(btrim(sp.supplier_sku),'') is not null
  join rehearsal_suppliers s on s.supplier_id=sp.supplier_id
    and s.is_active and s.automatic_route_enabled
  where not p.is_retired and p.purchase_allowed
    and p.catalog_group in ('homscard_fixed','homscard_variable','homscard_wallet')
  group by p.product_code
  having count(*)=1
)
update rehearsal_products p
set catalog_fulfillment_class='automatic_supplier'
from eligible e
where e.product_code=p.product_code;

do $test$
declare
  v_auto integer;
  v_review integer;
  v_manual integer;
begin
  select count(*) into v_auto from rehearsal_products
   where catalog_fulfillment_class='automatic_supplier';
  select count(*) into v_review from rehearsal_products
   where catalog_fulfillment_class='review_required';
  select count(*) into v_manual from rehearsal_products
   where catalog_fulfillment_class='manual_only';
  if v_auto<>53 then raise exception 'expected 53 currently route-allowed base fixtures, got %',v_auto; end if;
  if (select count(*) from rehearsal_products
      where product_code not like 'FUTURE-%' and catalog_fulfillment_class='automatic_supplier')<>53 then
    raise exception 'expected exactly 53 currently route-allowed base fixtures';
  end if;
  if v_review<>10 then raise exception 'expected 10 fail-closed review fixtures, got %',v_review; end if;
  if v_manual<>1 then raise exception 'expected 1 manual fixture, got %',v_manual; end if;
  if exists(select 1 from rehearsal_products where product_code in
    ('FIX-53','FIX-54','WAL-1','WAL-2','WAL-3')
    and catalog_fulfillment_class<>'review_required') then
    raise exception 'purchase-blocked live products were incorrectly auto-approved';
  end if;
  if exists(select 1 from rehearsal_products where product_code in
    ('NO-MAP','NO-SKU','DUP-MAP','INACTIVE-SUPPLIER','ROUTE-OFF')
    and catalog_fulfillment_class<>'review_required') then
    raise exception 'unsafe catalog fixture was incorrectly auto-approved';
  end if;
end
$test$;

-- Future catalog lifecycle: a newly added inactive product remains review_required.
-- Once activated with one trusted active HomsCard mapping and a valid purchase route,
-- the server-owned refresh classifies it automatically without any static SKU allowlist.
insert into rehearsal_products(product_code,catalog_group,is_active,purchase_allowed)
values('FUTURE-ADDED-AFTER-CUTOVER','homscard_fixed',false,true);
insert into rehearsal_supplier_products
values('FUTURE-ADDED-AFTER-CUTOVER','homscard',true,true,'SKU-FUTURE-001');
do $future_before$
begin
  if (select catalog_fulfillment_class from rehearsal_products
      where product_code='FUTURE-ADDED-AFTER-CUTOVER')<>'review_required' then
    raise exception 'new inactive product did not default to review_required';
  end if;
end
$future_before$;
update rehearsal_products set is_active=true
where product_code='FUTURE-ADDED-AFTER-CUTOVER';
do $future_refresh$
begin
  if (select catalog_fulfillment_class from rehearsal_products
      where product_code='FUTURE-ADDED-AFTER-CUTOVER')<>'automatic_supplier' then
    raise exception 'activation event did not automatically classify eligible product';
  end if;
end
$future_refresh$;

-- Losing the approved purchase control or automatic route demotes the product
-- automatically; restoring a valid control promotes it again.
update rehearsal_products set purchase_allowed=false
where product_code='FUTURE-ADDED-AFTER-CUTOVER';
do $future_block$
begin
  if (select catalog_fulfillment_class from rehearsal_products
      where product_code='FUTURE-ADDED-AFTER-CUTOVER')<>'review_required' then
    raise exception 'purchase-control disable did not demote product';
  end if;
end
$future_block$;
update rehearsal_products set purchase_allowed=true
where product_code='FUTURE-ADDED-AFTER-CUTOVER';
update rehearsal_suppliers set automatic_route_enabled=false where supplier_id='homscard';
do $route_block$
begin
  if (select catalog_fulfillment_class from rehearsal_products
      where product_code='FUTURE-ADDED-AFTER-CUTOVER')<>'review_required' then
    raise exception 'supplier route disable did not demote product';
  end if;
end
$route_block$;
update rehearsal_suppliers set automatic_route_enabled=true where supplier_id='homscard';

do $future_count$
begin
  if (select count(*) from rehearsal_products where catalog_fulfillment_class='automatic_supplier')<>54 then
    raise exception 'expected 53 baseline plus 1 future activated automatic product';
  end if;
end
$future_count$;

-- Mapping reassignment refreshes both the old and new product; deletion also
-- removes stale eligibility. Restore the original mapping after each check.
insert into rehearsal_products(product_code,catalog_group,is_active,purchase_allowed)
values('FUTURE-MAPPING-TARGET','homscard_fixed',false,true);
insert into rehearsal_supplier_products
values('FUTURE-MAPPING-TARGET','homscard',true,true,'SKU-FUTURE-TARGET');
update rehearsal_products set is_active=true
where product_code='FUTURE-MAPPING-TARGET';
-- Remove the target's own mapping first so the reassignment is a valid
-- one-to-one move rather than a deliberate primary-key collision.
delete from rehearsal_supplier_products
where product_code='FUTURE-MAPPING-TARGET';
update rehearsal_supplier_products
set product_code='FUTURE-MAPPING-TARGET'
where product_code='FUTURE-ADDED-AFTER-CUTOVER';
do $mapping_move$
begin
  if (select catalog_fulfillment_class from rehearsal_products
      where product_code='FUTURE-ADDED-AFTER-CUTOVER')<>'review_required' then
    raise exception 'mapping reassignment left stale eligibility on old product';
  end if;
  if (select catalog_fulfillment_class from rehearsal_products
      where product_code='FUTURE-MAPPING-TARGET')<>'automatic_supplier' then
    raise exception 'mapping reassignment did not refresh new product';
  end if;
end
$mapping_move$;
update rehearsal_supplier_products
set product_code='FUTURE-ADDED-AFTER-CUTOVER'
where product_code='FUTURE-MAPPING-TARGET';
do $mapping_restore$
begin
  if (select catalog_fulfillment_class from rehearsal_products
      where product_code='FUTURE-MAPPING-TARGET')<>'review_required' then
    raise exception 'mapping reassignment back left stale eligibility on target';
  end if;
  if (select catalog_fulfillment_class from rehearsal_products
      where product_code='FUTURE-ADDED-AFTER-CUTOVER')<>'automatic_supplier' then
    raise exception 'mapping reassignment back did not restore old product';
  end if;
end
$mapping_restore$;
delete from rehearsal_supplier_products
where product_code='FUTURE-ADDED-AFTER-CUTOVER';
do $mapping_delete$
begin
  if (select catalog_fulfillment_class from rehearsal_products
      where product_code='FUTURE-ADDED-AFTER-CUTOVER')<>'review_required' then
    raise exception 'mapping deletion did not demote product';
  end if;
end
$mapping_delete$;
insert into rehearsal_supplier_products
values('FUTURE-ADDED-AFTER-CUTOVER','homscard',true,true,'SKU-FUTURE-001');
do $mapping_reinsert$
begin
  if (select catalog_fulfillment_class from rehearsal_products
      where product_code='FUTURE-ADDED-AFTER-CUTOVER')<>'automatic_supplier' then
    raise exception 'mapping reinsert did not restore eligible product';
  end if;
end
$mapping_reinsert$;

-- Historical orders never inherit today's catalog classification.
insert into rehearsal_orders(order_id,product_code,created_before_cutover)
values ('OLD-ORDER-1','FIX-1',true),('OLD-ORDER-MANUAL','MANUAL-1',true);
do $history$
begin
  if exists(select 1 from rehearsal_orders
    where created_before_cutover and catalog_fulfillment_class<>'review_required') then
    raise exception 'historical order was retroactively marked eligible';
  end if;
end
$history$;

-- New order snapshot is copied from the approved product at checkout time.
insert into rehearsal_orders(order_id,product_code,catalog_fulfillment_class)
select 'NEW-ORDER-1',product_code,catalog_fulfillment_class
from rehearsal_products where product_code='FIX-1';
update rehearsal_products set catalog_fulfillment_class='review_required'
where product_code='FIX-1';

-- Attempting to rewrite the existing order snapshot must fail closed.
do $immutability$
begin
  begin
    update rehearsal_orders
    set catalog_fulfillment_class='review_required'
    where order_id='NEW-ORDER-1';
    raise exception 'order provenance mutation unexpectedly succeeded';
  exception when others then
    if sqlerrm not like 'BARAN CLUB: order catalog provenance is immutable' then
      raise;
    end if;
  end;
end
$immutability$;

do $snapshot$
begin
  if (select catalog_fulfillment_class from rehearsal_orders
      where order_id='NEW-ORDER-1')<>'automatic_supplier' then
    raise exception 'order-time snapshot changed after catalog edit';
  end if;
end
$snapshot$;

-- Rollback rehearsal: only the new award entry point is disabled. Provenance snapshots
-- and all legacy finance/order records remain untouched.
update rehearsal_award_control set award_entry_enabled=false;
do $rollback$
begin
  if (select award_entry_enabled from rehearsal_award_control) then
    raise exception 'new award entry point remained enabled after rollback';
  end if;
  if (select catalog_fulfillment_class from rehearsal_orders
      where order_id='NEW-ORDER-1')<>'automatic_supplier' then
    raise exception 'rollback rewrote immutable order provenance';
  end if;
end
$rollback$;

rollback;
