-- Disposable race fixture for atomic profit corrections; never production.
\set ON_ERROR_STOP on
drop schema if exists baran_club_membership_correction_race cascade;
create schema baran_club_membership_correction_race;
set search_path = baran_club_membership_correction_race, pg_catalog;
create table baran_club_membership_correction_race.orders(
 order_id text primary key,customer_id text not null,sale_syp numeric(20,6) not null,
 supplier_cost_syp numeric(20,6) not null,policy_version text not null);
create table baran_club_membership_correction_race.evidence(
 evidence_id text primary key,order_id text not null references baran_club_membership_correction_race.orders,
 amount_syp numeric(20,6) not null,status text not null,verified boolean not null);
create table baran_club_membership_correction_race.events(
 event_id bigint generated always as identity primary key,
 idempotency_key text not null unique,order_id text not null,
 event_kind text not null,signed_profit_syp numeric(20,6) not null,
 source_evidence_id text unique);
create function baran_club_membership_correction_race.apply_refund(p_evidence text,p_key text)
returns void language plpgsql
set search_path=baran_club_membership_correction_race,pg_catalog
as $$
declare o orders%rowtype; e evidence%rowtype; refunds numeric(20,6); previous_profit numeric(20,6); corrected_profit numeric(20,6);
begin
 select * into e from evidence where evidence_id=p_evidence;
 if not found or e.status<>'succeeded' or e.verified is not true then
  raise exception 'verified final refund evidence required';
 end if;
 select * into o from orders where order_id=e.order_id for update;
 if not found then raise exception 'order missing'; end if;
 if exists(select 1 from events where idempotency_key=p_key) then return; end if;
 if exists(select 1 from events where source_evidence_id=p_evidence) then raise exception 'refund already applied'; end if;
 select coalesce(sum(amount_syp),0) into refunds from evidence ev
 where ev.order_id=o.order_id and ev.status='succeeded' and ev.verified
 and (ev.evidence_id=p_evidence or exists(select 1 from events x where x.source_evidence_id=ev.evidence_id));
 if refunds>o.sale_syp then raise exception 'verified customer refunds exceed original SYP sale'; end if;
 select coalesce(sum(signed_profit_syp),0) into previous_profit from events where order_id=o.order_id;
 corrected_profit:=o.sale_syp-refunds-o.supplier_cost_syp;
 insert into events(idempotency_key,order_id,event_kind,signed_profit_syp,source_evidence_id)
 values(p_key,o.order_id,'verified_correction',corrected_profit-previous_profit,p_evidence);
end $$;
insert into orders values('race-order','race-customer',12000,2000,'membership-profit-v1');
insert into events(idempotency_key,order_id,event_kind,signed_profit_syp)
values('initial:race-order','race-order','initial_realization',10000);
insert into evidence values
 ('race-refund-a','race-order',7000,'succeeded',true),
 ('race-refund-b','race-order',7000,'succeeded',true);
revoke all on schema baran_club_membership_correction_race from public;
revoke all on all tables in schema baran_club_membership_correction_race from public;
revoke all on all functions in schema baran_club_membership_correction_race from public;
