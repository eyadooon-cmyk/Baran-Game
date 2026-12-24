-- Disposable concurrency fixture for correction serialization; never production schema/RPC.
\set ON_ERROR_STOP on
drop schema if exists baran_club_correction_race cascade;
create schema baran_club_correction_race;
create table baran_club_correction_race.members(
 user_id text primary key,available_points numeric not null check(available_points>=0),
 recovery_due_points numeric not null default 0 check(recovery_due_points>=0));
create table baran_club_correction_race.orders(
 order_id text primary key,user_id text not null references baran_club_correction_race.members,
 sale_amount numeric not null,supplier_cost numeric not null,original_profit numeric not null,original_points numeric not null);
create table baran_club_correction_race.evidence(
 event_key text primary key,order_id text not null references baran_club_correction_race.orders,
 amount numeric not null,status text not null);
create table baran_club_correction_race.corrections(
 event_key text primary key,source_key text not null unique references baran_club_correction_race.evidence,
 order_id text not null,points_reversed numeric not null,recovery_due_added numeric not null);
create function baran_club_correction_race.apply(p_key text,p_source text)
returns void language plpgsql as $$
declare e baran_club_correction_race.evidence%rowtype;
 o baran_club_correction_race.orders%rowtype;
 m baran_club_correction_race.members%rowtype;
 r numeric; entitlement numeric; reversed_before numeric; reverse_now numeric; take_now numeric;
begin
 select * into e from baran_club_correction_race.evidence where event_key=p_source;
 if not found or e.status<>'succeeded' then raise exception 'verified evidence required'; end if;
 select * into o from baran_club_correction_race.orders where order_id=e.order_id for update;
 select * into m from baran_club_correction_race.members where user_id=o.user_id for update;
 if exists(select 1 from baran_club_correction_race.corrections where event_key=p_key) then
  if not exists(select 1 from baran_club_correction_race.corrections where event_key=p_key and source_key=p_source) then
   raise exception 'idempotency payload mismatch'; end if;
  return;
 end if;
 select coalesce(sum(amount),0) into r from baran_club_correction_race.evidence
  where order_id=o.order_id and status='succeeded';
 if r>o.sale_amount then raise exception 'refund evidence exceeds sale'; end if;
 entitlement:=floor(o.original_points*greatest(0,(o.sale_amount-r-o.supplier_cost))/o.original_profit);
 select coalesce(sum(points_reversed),0) into reversed_before
  from baran_club_correction_race.corrections where order_id=o.order_id;
 reverse_now:=greatest(0,o.original_points-entitlement-reversed_before);
 take_now:=least(m.available_points,reverse_now);
 insert into baran_club_correction_race.corrections values(p_key,p_source,o.order_id,reverse_now,reverse_now-take_now);
 update baran_club_correction_race.members set available_points=available_points-take_now,
  recovery_due_points=recovery_due_points+(reverse_now-take_now) where user_id=o.user_id;
end $$;

insert into baran_club_correction_race.members values('member-race',10,0);
insert into baran_club_correction_race.orders values('order-race','member-race',10,0,10,100);
insert into baran_club_correction_race.evidence values
 ('refund-race-a','order-race',4,'succeeded'),
 ('refund-race-b','order-race',6,'succeeded');
