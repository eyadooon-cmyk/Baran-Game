#!/usr/bin/env bash
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is required}"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
do $$ begin
  if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
end $$;
create schema if not exists auth;
create or replace function auth.role() returns text language sql stable as
$$ select current_setting('request.jwt.claim.role',true) $$;
create table public.suppliers(id uuid primary key default gen_random_uuid(),name text not null unique);
create table public.products(
 id uuid primary key default gen_random_uuid(),
 product_code text not null unique,
 category text not null check(category in ('game','ai','vpn','gift_card','app','subscription','wallet','telecom')),
 name text not null check(char_length(btrim(name)) between 2 and 120),
 description text not null default '',
 price_usd numeric not null default 0,
 price_syp numeric not null default 0,
 is_active boolean not null default true,
 sort_order integer not null default 0,
 catalog_group text,
 catalog_visible boolean not null default false,
 markup_percent numeric not null default 4,
 updated_at timestamptz not null default now()
);
create table public.supplier_products(
 id uuid primary key default gen_random_uuid(),
 supplier_id uuid not null references public.suppliers(id),
 product_id uuid not null references public.products(id),
 supplier_sku text not null,
 unit_cost numeric not null default 0,
 currency text not null default 'USD',
 is_preferred boolean not null default false,
 notes text not null default '',
 input_schema jsonb not null default '[]'::jsonb,
 updated_at timestamptz not null default now(),
 unique(supplier_id,product_id)
);
insert into public.suppliers(name) values('HomsCard'),('Other supplier');
insert into public.products(product_code,category,name,description,price_usd,price_syp,is_active,sort_order,catalog_group,catalog_visible,markup_percent)
values('HOMSCARD_91003','game','Legacy collision','',0,0,false,9000,'legacy',false,0);
insert into public.supplier_products(supplier_id,product_id,supplier_sku,unit_cost,currency,is_preferred)
select s.id,p.id,'legacy-91003',1,'USD',false from public.suppliers s cross join public.products p
where s.name='Other supplier' and p.product_code='HOMSCARD_91003';
SQL

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "set request.jwt.claim.role='service_role';" -f supabase/migration-recovery/candidates/20261222140000_homscard_full_catalog_import.sql
SUPPLIER_ID="$(psql "$DATABASE_URL" -Atqc "select id from public.suppliers where name='HomsCard'")"
BATCH='[
 {"sku":"91001","name":"VPN Premium","source_category":"VPN","source_type":"package","supplier_available":true,"supplier_availability":"available","unit_cost":3,"params":[],"pricing_ready":false,"delivery_ready":false,"input_ready":false,"sale_enabled":false},
 {"sku":"91002","name":"Future category item","source_category":"New supplier category","source_type":"package","supplier_available":false,"supplier_availability":"unavailable","unit_cost":0,"params":[],"pricing_ready":false,"delivery_ready":false,"input_ready":false,"sale_enabled":false},
 {"sku":"91003","name":"New identity despite code collision","source_category":"Game","source_type":"package","supplier_available":true,"supplier_availability":"available","unit_cost":1,"params":[],"pricing_ready":false,"delivery_ready":false,"input_ready":false,"sale_enabled":false}
]'
PGOPTIONS="-c request.jwt.claim.role=service_role" psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "select public.baran_import_homscard_catalog('$SUPPLIER_ID','$BATCH'::jsonb)"
assert_counts() {
  local products="$1" mappings="$2" registry="$3"
  local actual
  actual="$(psql "$DATABASE_URL" -Atqc "select (select count(*) from public.products),(select count(*) from public.supplier_products),(select count(*) from public.baran_homscard_import_registry)")"
  [[ "$actual" == "$products|$mappings|$registry" ]] || { echo "Unexpected counts: $actual"; exit 1; }
}
assert_counts 4 4 3
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
do $$
begin
 if exists(select 1 from public.products where is_active or catalog_visible or price_usd<>0 or price_syp<>0 or markup_percent<>0) then
   raise exception 'New catalog products must be hidden, inactive, and unpriced';
 end if;
 if exists(select 1 from public.supplier_products where is_preferred) then
   raise exception 'Imported mappings must not be preferred';
 end if;
 if (select classification_status from public.baran_homscard_import_registry where supplier_sku='91002') <> 'unclassified' then
   raise exception 'Unknown category must remain explicitly unclassified';
 end if;
 if not exists(select 1 from public.baran_homscard_import_registry r join public.products p on p.id=r.product_id where r.supplier_sku='91003' and p.product_code like 'HOMSCARD_91003_%') then
   raise exception 'Supplier SKU must survive unrelated local product_code collision';
 end if;
end $;
SQL

# Exact repeat is idempotent.
PGOPTIONS="-c request.jwt.claim.role=service_role" psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "select public.baran_import_homscard_catalog('$SUPPLIER_ID','$BATCH'::jsonb)"
assert_counts 2 2 2

# Admin stop persists through subsequent supplier syncs.
PGOPTIONS="-c request.jwt.claim.role=service_role" psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "select public.baran_homscard_set_import_admin_state('$SUPPLIER_ID','91001',true)"
PGOPTIONS="-c request.jwt.claim.role=service_role" psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "select public.baran_import_homscard_catalog('$SUPPLIER_ID','$BATCH'::jsonb)"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "do \$\$ begin if not (select admin_stopped and not admin_enabled and not sale_enabled from public.baran_homscard_import_registry where supplier_sku='91001') then raise exception 'Admin stop must survive sync and sale must remain disabled'; end if; end \$\$;"
assert_counts 2 2 2

# Malformed and duplicate identities reject the whole batch.
if PGOPTIONS="-c request.jwt.claim.role=service_role" psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "select public.baran_import_homscard_catalog('$SUPPLIER_ID','[{\"sku\":\"91003\"},{\"sku\":\"91003\"}]'::jsonb)"; then
  echo "Duplicate SKU batch unexpectedly succeeded"; exit 1
fi
assert_counts 2 2 2

# Concurrent repeat imports serialize and do not create duplicate rows.
PGOPTIONS="-c request.jwt.claim.role=service_role" psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "select public.baran_import_homscard_catalog('$SUPPLIER_ID','$BATCH'::jsonb)" >/tmp/homscard-import-a.log &
pid_a=$!
PGOPTIONS="-c request.jwt.claim.role=service_role" psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "select public.baran_import_homscard_catalog('$SUPPLIER_ID','$BATCH'::jsonb)" >/tmp/homscard-import-b.log &
pid_b=$!
wait "$pid_a"; wait "$pid_b"
assert_counts 2 2 2
echo "HomsCard full catalog import integration passed: idempotence, category preservation, hidden defaults, admin-stop persistence, invalid-batch rollback, and concurrent serialization."
