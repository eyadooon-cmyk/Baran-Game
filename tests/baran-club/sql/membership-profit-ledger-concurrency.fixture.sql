-- Disposable PostgreSQL race fixture; test-only, never production.
\set ON_ERROR_STOP on
drop schema if exists baran_club_membership_race cascade;
create schema baran_club_membership_race;
create table baran_club_membership_race.order_guard(order_id text primary key);
create table baran_club_membership_race.events(
 event_id bigint generated always as identity primary key,
 idempotency_key text not null unique,
 order_id text not null references baran_club_membership_race.order_guard(order_id),
 policy_version text not null,
 payload text not null,
 unique(order_id,policy_version)
);
create function baran_club_membership_race.append_event(p_order text,p_policy text,p_key text,p_payload text)
returns bigint language plpgsql
set search_path=baran_club_membership_race,pg_catalog
as $$
declare found_event events%rowtype; new_id bigint;
begin
 perform 1 from order_guard where order_id=p_order for update;
 if not found then raise exception 'order guard missing'; end if;
 select * into found_event from events where idempotency_key=p_key;
 if found then
  if found_event.order_id=p_order and found_event.policy_version=p_policy and found_event.payload=p_payload then
   return found_event.event_id;
  end if;
  raise exception 'idempotency payload conflict';
 end if;
 if exists(select 1 from events where order_id=p_order and policy_version=p_policy) then
  raise exception 'duplicate initial event for order and policy';
 end if;
 insert into events(order_id,policy_version,idempotency_key,payload)
 values(p_order,p_policy,p_key,p_payload) returning event_id into new_id;
 return new_id;
end $$;
insert into baran_club_membership_race.order_guard values('same-order');
revoke all on schema baran_club_membership_race from public;
revoke all on all tables in schema baran_club_membership_race from public;
revoke all on all functions in schema baran_club_membership_race from public;
