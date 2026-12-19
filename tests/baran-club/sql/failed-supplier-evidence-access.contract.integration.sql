\set ON_ERROR_STOP on
-- Isolated permission contract only. Never run against production.
create schema baran_evidence_acl;
create table baran_evidence_acl.events (
  event_id bigint generated always as identity primary key,
  order_id uuid not null,
  supplier_attempt_id uuid not null,
  evidence_kind text not null check (evidence_kind='check_cancelled'),
  provider_order_id text not null,
  provider_price_usd numeric(20,8) not null check(provider_price_usd>0),
  response_sha256 text not null check(response_sha256 ~ '^[0-9a-f]{64}$'),
  received_at timestamptz not null default now()
);
alter table baran_evidence_acl.events enable row level security;
alter table baran_evidence_acl.events force row level security;
revoke all on schema baran_evidence_acl from public,anon,authenticated,service_role;
revoke all on all tables in schema baran_evidence_acl from public,anon,authenticated,service_role;
revoke all on all sequences in schema baran_evidence_acl from public,anon,authenticated,service_role;

-- Security-definer owner functions are the only supported access path.
create function baran_evidence_acl.ingest_event(
 p_order_id uuid,p_attempt_id uuid,p_provider_order_id text,
 p_price numeric,p_hash text
) returns bigint
language plpgsql security definer
set search_path=pg_catalog,baran_evidence_acl
as $$
declare v_id bigint;
begin
 if current_setting('request.jwt.claim.role',true) is distinct from 'service_role' then
   raise exception 'trusted ingestion role required';
 end if;
 if p_order_id is null or p_attempt_id is null
    or coalesce(length(btrim(p_provider_order_id)),0)=0
    or p_price is null or p_price<=0
    or p_hash is null or p_hash !~ '^[0-9a-f]{64}
   raise exception 'invalid evidence envelope';
 end if;
 insert into baran_evidence_acl.events
   (order_id,supplier_attempt_id,evidence_kind,provider_order_id,provider_price_usd,response_sha256)
 values(p_order_id,p_attempt_id,'check_cancelled',p_provider_order_id,p_price,p_hash)
 returning event_id into v_id;
 return v_id;
end $$;

create function baran_evidence_acl.read_admin_events(p_case_reference text)
returns table(event_id bigint,order_id uuid,supplier_attempt_id uuid,
              evidence_kind text,provider_order_id text,provider_price_usd numeric,
              received_at timestamptz)
language plpgsql security definer
set search_path=pg_catalog,baran_evidence_acl
as $$
begin
 if current_setting('request.jwt.claim.role',true) is distinct from 'authenticated'
    or current_setting('request.jwt.claim.app_role',true) is distinct from 'owner'
 then
   raise exception 'owner read permission required';
 end if;
 if nullif(current_setting('request.jwt.claim.sub',true),'') is null
    or coalesce(length(btrim(p_case_reference)),0) not between 1 and 100 then
   raise exception 'actor and case reference required';
 end if;
 insert into baran_evidence_acl.read_audit(actor_id,case_reference,evidence_event_id)
 select current_setting('request.jwt.claim.sub',true)::uuid,p_case_reference,e.event_id
 from baran_evidence_acl.events e;
 return query
 select e.event_id,e.order_id,e.supplier_attempt_id,e.evidence_kind,
        e.provider_order_id,e.provider_price_usd,e.received_at
 from baran_evidence_acl.events e
 order by e.event_id;
end $$;

revoke all on function baran_evidence_acl.ingest_event(uuid,uuid,text,numeric,text) from public,anon,authenticated,service_role;
revoke all on function baran_evidence_acl.read_admin_events(text) from public,anon,authenticated,service_role;
grant usage on schema baran_evidence_acl to service_role,authenticated;
grant execute on function baran_evidence_acl.ingest_event(uuid,uuid,text,numeric,text) to service_role;
grant execute on function baran_evidence_acl.read_admin_events(text) to authenticated;

-- The service role can call the ingestion function but cannot query or mutate
-- the evidence table directly.
set role service_role;
select set_config('request.jwt.claim.role','service_role',false);
select baran_evidence_acl.ingest_event(
 'c4900000-0000-4000-8000-000000000101',
 'c5900000-0000-4000-8000-000000000101',
 'HC-ACL-101',3.25000000,repeat('a',64));
do $$
begin
 begin
  perform 1 from baran_evidence_acl.events;
  raise exception 'FAIL service_role direct read unexpectedly succeeded';
 exception when insufficient_privilege then null;
 end;
 begin
  delete from baran_evidence_acl.events;
  raise exception 'FAIL service_role direct delete unexpectedly succeeded';
 exception when insufficient_privilege then null;
 end;
end $$;
reset role;

-- Anonymous users have no schema/table/function access.
set role anon;
do $$
begin
 begin
  perform 1 from baran_evidence_acl.events;
  raise exception 'FAIL anon direct read unexpectedly succeeded';
 exception when insufficient_privilege then null;
 end;
end $$;
reset role;

-- Authenticated customer cannot read evidence, even when they know the order.
set role authenticated;
select set_config('request.jwt.claim.role','authenticated',false);
select set_config('request.jwt.claim.app_role','customer',false);
do $$
begin
 begin
  perform * from baran_evidence_acl.read_admin_events('CASE-TEST-1');
  raise exception 'FAIL customer read unexpectedly succeeded';
 exception when raise_exception then
  if sqlerrm='FAIL customer read unexpectedly succeeded' then raise; end if;
  if sqlerrm<>'owner read permission required' then raise; end if;
 end;
 begin
  perform 1 from baran_evidence_acl.events;
  raise exception 'FAIL customer direct read unexpectedly succeeded';
 exception when insufficient_privilege then null;
 end;
end $$;
reset role;

-- Owner admin can use the narrow read function; raw response bytes are never
-- stored here, only a one-way hash plus allowlisted metadata.
set role authenticated;
select set_config('request.jwt.claim.role','authenticated',false);
select set_config('request.jwt.claim.app_role','owner',false);
select set_config('request.jwt.claim.sub','c6900000-0000-4000-8000-000000000101',false);
do $$
declare n integer;
begin
 select count(*) into n from baran_evidence_acl.read_admin_events('CASE-TEST-1');
 if n<>1 then raise exception 'FAIL owner read expected one sanitized event, got %',n; end if;
 select count(*) into n from baran_evidence_acl.read_audit
  where actor_id='c6900000-0000-4000-8000-000000000101'
    and case_reference='CASE-TEST-1' and evidence_event_id=1;
 if n<>1 then raise exception 'FAIL owner evidence read was not audited'; end if;
end $$;
reset role;

select 'PASS isolated supplier evidence access-control contract' as result;
 then
   raise exception 'invalid evidence envelope';
 end if;
 insert into baran_evidence_acl.events
   (order_id,supplier_attempt_id,evidence_kind,provider_order_id,provider_price_usd,response_sha256)
 values(p_order_id,p_attempt_id,'check_cancelled',p_provider_order_id,p_price,p_hash)
 returning event_id into v_id;
 return v_id;
end $$;

create function baran_evidence_acl.read_admin_events()
returns table(event_id bigint,order_id uuid,supplier_attempt_id uuid,
              evidence_kind text,provider_order_id text,provider_price_usd numeric,
              received_at timestamptz)
language plpgsql security definer
set search_path=pg_catalog,baran_evidence_acl
as $$
begin
 if current_setting('request.jwt.claim.role',true) is distinct from 'authenticated'
    or current_setting('request.jwt.claim.app_role',true) is distinct from 'owner'
 then
   raise exception 'owner read permission required';
 end if;
 return query
 select e.event_id,e.order_id,e.supplier_attempt_id,e.evidence_kind,
        e.provider_order_id,e.provider_price_usd,e.received_at
 from baran_evidence_acl.events e
 order by e.event_id;
end $$;

revoke all on function baran_evidence_acl.ingest_event(uuid,uuid,text,numeric,text) from public,anon,authenticated,service_role;
revoke all on function baran_evidence_acl.read_admin_events() from public,anon,authenticated,service_role;
grant usage on schema baran_evidence_acl to service_role,authenticated;
grant execute on function baran_evidence_acl.ingest_event(uuid,uuid,text,numeric,text) to service_role;
grant execute on function baran_evidence_acl.read_admin_events() to authenticated;

-- The service role can call the ingestion function but cannot query or mutate
-- the evidence table directly.
set role service_role;
select set_config('request.jwt.claim.role','service_role',false);
select baran_evidence_acl.ingest_event(
 'c4900000-0000-4000-8000-000000000101',
 'c5900000-0000-4000-8000-000000000101',
 'HC-ACL-101',3.25000000,repeat('a',64));
do $$
begin
 begin
  perform 1 from baran_evidence_acl.events;
  raise exception 'FAIL service_role direct read unexpectedly succeeded';
 exception when insufficient_privilege then null;
 end;
 begin
  delete from baran_evidence_acl.events;
  raise exception 'FAIL service_role direct delete unexpectedly succeeded';
 exception when insufficient_privilege then null;
 end;
end $$;
reset role;

-- Anonymous users have no schema/table/function access.
set role anon;
do $$
begin
 begin
  perform 1 from baran_evidence_acl.events;
  raise exception 'FAIL anon direct read unexpectedly succeeded';
 exception when insufficient_privilege then null;
 end;
end $$;
reset role;

-- Authenticated customer cannot read evidence, even when they know the order.
set role authenticated;
select set_config('request.jwt.claim.role','authenticated',false);
select set_config('request.jwt.claim.app_role','customer',false);
do $$
begin
 begin
  perform * from baran_evidence_acl.read_admin_events();
  raise exception 'FAIL customer read unexpectedly succeeded';
 exception when raise_exception then
  if sqlerrm='FAIL customer read unexpectedly succeeded' then raise; end if;
  if sqlerrm<>'owner read permission required' then raise; end if;
 end;
 begin
  perform 1 from baran_evidence_acl.events;
  raise exception 'FAIL customer direct read unexpectedly succeeded';
 exception when insufficient_privilege then null;
 end;
end $$;
reset role;

-- Owner admin can use the narrow read function; raw response bytes are never
-- stored here, only a one-way hash plus allowlisted metadata.
set role authenticated;
select set_config('request.jwt.claim.role','authenticated',false);
select set_config('request.jwt.claim.app_role','owner',false);
do $$
declare n integer;
begin
 select count(*) into n from baran_evidence_acl.read_admin_events();
 if n<>1 then raise exception 'FAIL owner read expected one sanitized event, got %',n; end if;
end $$;
reset role;

select 'PASS isolated supplier evidence access-control contract' as result;
