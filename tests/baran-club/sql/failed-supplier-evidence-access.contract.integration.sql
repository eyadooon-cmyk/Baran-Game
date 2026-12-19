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
create table baran_evidence_acl.read_audit (
  audit_id bigint generated always as identity primary key,
  actor_id uuid not null,
  case_reference text not null check(length(btrim(case_reference)) between 1 and 100),
  target_order_id uuid not null,
  returned_event_count integer not null check(returned_event_count>=0),
  read_at timestamptz not null default now()
);

create function baran_evidence_acl.reject_mutation()
returns trigger language plpgsql
set search_path=pg_catalog
as $acl$
begin
 raise exception 'append-only audit record';
end $acl$;
create trigger evidence_events_immutable
before update or delete on baran_evidence_acl.events
for each row execute function baran_evidence_acl.reject_mutation();
create trigger evidence_read_audit_immutable
before update or delete on baran_evidence_acl.read_audit
for each row execute function baran_evidence_acl.reject_mutation();

alter table baran_evidence_acl.events enable row level security;
alter table baran_evidence_acl.events force row level security;
alter table baran_evidence_acl.read_audit enable row level security;
alter table baran_evidence_acl.read_audit force row level security;
revoke all on schema baran_evidence_acl from public,anon,authenticated,service_role;
revoke all on all tables in schema baran_evidence_acl from public,anon,authenticated,service_role;
revoke all on all sequences in schema baran_evidence_acl from public,anon,authenticated,service_role;

-- Dedicated non-login owner models a narrowly privileged SECURITY DEFINER boundary.
create role baran_evidence_acl_owner nologin;
grant usage,create on schema baran_evidence_acl to baran_evidence_acl_owner;
grant select,insert on baran_evidence_acl.events to baran_evidence_acl_owner;
grant insert on baran_evidence_acl.read_audit to baran_evidence_acl_owner;
grant usage on sequence baran_evidence_acl.events_event_id_seq,
                         baran_evidence_acl.read_audit_audit_id_seq
to baran_evidence_acl_owner;
create policy evidence_owner_select on baran_evidence_acl.events
 for select to baran_evidence_acl_owner using (true);
create policy evidence_owner_insert on baran_evidence_acl.events
 for insert to baran_evidence_acl_owner with check (true);
create policy audit_owner_insert on baran_evidence_acl.read_audit
 for insert to baran_evidence_acl_owner with check (true);

-- Security-definer owner functions are the only supported access path.
create function baran_evidence_acl.ingest_event(
 p_order_id uuid,p_attempt_id uuid,p_provider_order_id text,
 p_price numeric,p_hash text
) returns bigint
language plpgsql security definer
set search_path=pg_catalog,baran_evidence_acl
as $acl$
declare v_id bigint;
begin
 if current_setting('request.jwt.claim.role',true) is distinct from 'service_role' then
   raise exception 'trusted ingestion role required';
 end if;
 if p_order_id is null or p_attempt_id is null
    or coalesce(length(btrim(p_provider_order_id)),0)=0
    or p_price is null or p_price<=0
    or p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then
   raise exception 'invalid evidence envelope';
 end if;
 insert into baran_evidence_acl.events
   (order_id,supplier_attempt_id,evidence_kind,provider_order_id,provider_price_usd,response_sha256)
 values(p_order_id,p_attempt_id,'check_cancelled',p_provider_order_id,p_price,p_hash)
 returning event_id into v_id;
 return v_id;
end $acl$;

create function baran_evidence_acl.read_admin_events(p_actor_id uuid,p_case_reference text,p_order_id uuid)
returns table(event_id bigint,order_id uuid,supplier_attempt_id uuid,
              evidence_kind text,provider_order_id text,provider_price_usd numeric,
              received_at timestamptz)
language plpgsql security definer
set search_path=pg_catalog,baran_evidence_acl
as $acl$
declare v_actor uuid; v_count integer;
begin
 if current_setting('request.jwt.claim.role',true) is distinct from 'service_role' then
   raise exception 'trusted server gateway required';
 end if;
 if p_actor_id is distinct from '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid
    or coalesce(length(btrim(p_case_reference)),0) not between 1 and 100
    or p_order_id is null then
   raise exception 'verified owner actor, case reference and order required';
 end if;
 -- p_actor_id is supplied only by the trusted Edge Function after auth.getUser(token)
 -- and an exact OWNER_ID comparison. It is not read from caller-controlled JWT metadata.
 v_actor := p_actor_id;
 select count(*) into v_count from baran_evidence_acl.events e
  where e.order_id=p_order_id;
 -- One immutable audit row per read request, including requests returning zero rows.
 insert into baran_evidence_acl.read_audit(actor_id,case_reference,target_order_id,returned_event_count)
 values(v_actor,p_case_reference,p_order_id,v_count);
 return query
 select e.event_id,e.order_id,e.supplier_attempt_id,e.evidence_kind,
        e.provider_order_id,e.provider_price_usd,e.received_at
 from baran_evidence_acl.events e
 where e.order_id=p_order_id
 order by e.event_id;
end $acl$;

revoke all on function baran_evidence_acl.ingest_event(uuid,uuid,text,numeric,text) from public,anon,authenticated,service_role;
revoke all on function baran_evidence_acl.read_admin_events(uuid,text,uuid) from public,anon,authenticated,service_role;
grant usage on schema baran_evidence_acl to service_role,authenticated;
grant execute on function baran_evidence_acl.ingest_event(uuid,uuid,text,numeric,text) to service_role;
alter function baran_evidence_acl.ingest_event(uuid,uuid,text,numeric,text) owner to baran_evidence_acl_owner;
alter function baran_evidence_acl.read_admin_events(uuid,text,uuid) owner to baran_evidence_acl_owner;
revoke create on schema baran_evidence_acl from baran_evidence_acl_owner;
grant execute on function baran_evidence_acl.ingest_event(uuid,uuid,text,numeric,text) to service_role;
grant execute on function baran_evidence_acl.read_admin_events(uuid,text,uuid) to service_role;

-- Trusted server can append via the narrow function, but cannot query or mutate tables directly.
set role service_role;
select set_config('request.jwt.claim.role','service_role',false);
select baran_evidence_acl.ingest_event(
 'c4900000-0000-4000-8000-000000000101',
 'c5900000-0000-4000-8000-000000000101',
 'HC-ACL-101',3.25000000,repeat('a',64));
do $acl$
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
 begin
  update baran_evidence_acl.events set provider_price_usd=9;
  raise exception 'FAIL service_role direct update unexpectedly succeeded';
 exception when insufficient_privilege then null;
 end;
end $acl$;
reset role;

-- Anonymous users have no schema/table/function access.
set role anon;
do $acl$
begin
 begin
  perform 1 from baran_evidence_acl.events;
  raise exception 'FAIL anon direct read unexpectedly succeeded';
 exception when insufficient_privilege then null;
 end;
end $acl$;
reset role;

-- Authenticated users cannot invoke the read RPC, regardless of app_role/sub claims.
set role authenticated;
select set_config('request.jwt.claim.role','authenticated',false);
select set_config('request.jwt.claim.app_role','owner',false);
select set_config('request.jwt.claim.sub','7c6f69ed-7786-43ce-b340-78c4c1f9a4d7',false);
do $acl$
begin
 begin
  perform * from baran_evidence_acl.read_admin_events('7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-TEST-1','c4900000-0000-4000-8000-000000000101');
  raise exception 'FAIL authenticated direct RPC call unexpectedly succeeded';
 exception when insufficient_privilege then null;
 end;
 begin
  perform 1 from baran_evidence_acl.events;
  raise exception 'FAIL customer direct read unexpectedly succeeded';
 exception when insufficient_privilege then null;
 end;
end $acl$;
reset role;

-- Trusted service gateway passes the actor ID only after independently validating
-- the bearer token with auth.getUser(token) and exact OWNER_ID equality.
set role service_role;
select set_config('request.jwt.claim.role','service_role',false);
do $acl$
declare n integer;
begin
 select count(*) into n from baran_evidence_acl.read_admin_events('7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-TEST-1','c4900000-0000-4000-8000-000000000101');
 if n<>1 then raise exception 'FAIL verified owner read expected one sanitized event, got %',n; end if;
 select count(*) into n from baran_evidence_acl.read_admin_events('7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-EMPTY-1','c4900000-0000-4000-8000-000000000999');
 if n<>0 then raise exception 'FAIL empty verified owner read should return zero rows'; end if;
 begin
  perform * from baran_evidence_acl.read_admin_events('c6900000-0000-4000-8000-000000000101','CASE-TEST-1','c4900000-0000-4000-8000-000000000101');
  raise exception 'FAIL non-owner actor was accepted';
 exception when raise_exception then
  if sqlerrm='FAIL non-owner actor was accepted' then raise; end if;
  if sqlerrm<>'verified owner actor, case reference and order required' then raise; end if;
 end;
end $acl$;
reset role;

-- Verify the audit record as the disposable database owner, not as the admin reader.
do $acl$
declare n integer;
begin
 select count(*) into n from baran_evidence_acl.read_audit
  where actor_id='7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'
    and case_reference='CASE-TEST-1'
    and target_order_id='c4900000-0000-4000-8000-000000000101'
    and returned_event_count=1;
 if n<>1 then raise exception 'FAIL owner read request was not audited'; end if;
 select count(*) into n from baran_evidence_acl.read_audit
  where actor_id='7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'
    and case_reference='CASE-EMPTY-1'
    and target_order_id='c4900000-0000-4000-8000-000000000999'
    and returned_event_count=0;
 if n<>1 then raise exception 'FAIL empty read request was not audited'; end if;
 begin
  update baran_evidence_acl.events set provider_price_usd=9 where event_id=1;
  raise exception 'FAIL evidence update unexpectedly succeeded';
 exception when raise_exception then
  if sqlerrm='FAIL evidence update unexpectedly succeeded' then raise; end if;
  if sqlerrm<>'append-only audit record' then raise; end if;
 end;
 begin
  delete from baran_evidence_acl.read_audit where audit_id=1;
  raise exception 'FAIL audit delete unexpectedly succeeded';
 exception when raise_exception then
  if sqlerrm='FAIL audit delete unexpectedly succeeded' then raise; end if;
  if sqlerrm<>'append-only audit record' then raise; end if;
 end;
end $acl$;

select 'PASS isolated supplier evidence access-control contract' as result;
