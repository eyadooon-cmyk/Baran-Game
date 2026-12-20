\set ON_ERROR_STOP on
-- Test-only release gate: a new CLUB award must never coexist with the legacy
-- public.orders BARAN loyalty trigger, because both can award the same order.
-- This fixture simulates the legacy trigger name, proves the guard blocks it,
-- then disables/drops the simulated trigger. It does not touch production.

create or replace function baran_club_live_cost_test.noop_legacy_award_trigger()
returns trigger language plpgsql set search_path=''
as $$
begin
  return new;
end;
$$;

create or replace function baran_club_live_cost_test.assert_legacy_loyalty_retired()
returns void language plpgsql set search_path=''
as $$
begin
  if exists (
    select 1 from pg_trigger
     where tgrelid='public.orders'::regclass
       and tgname='baran_award_order_loyalty_points'
       and not tgisinternal
       and tgenabled<>'D'
  ) then
    raise exception 'BARAN CLUB release blocked: legacy baran_award_order_loyalty_points trigger is still enabled';
  end if;
end;
$$;

create trigger baran_award_order_loyalty_points
after update on public.orders
for each row execute function baran_club_live_cost_test.noop_legacy_award_trigger();

do $$
begin
  begin
    perform baran_club_live_cost_test.assert_legacy_loyalty_retired();
    raise exception 'FAIL: active legacy loyalty trigger was not detected';
  exception when raise_exception then
    if sqlerrm='FAIL: active legacy loyalty trigger was not detected' then raise; end if;
    if sqlerrm not like 'BARAN CLUB release blocked:%' then raise; end if;
  end;

  alter table public.orders disable trigger baran_award_order_loyalty_points;
  perform baran_club_live_cost_test.assert_legacy_loyalty_retired();
end;
$$;

drop trigger baran_award_order_loyalty_points on public.orders;
drop function baran_club_live_cost_test.noop_legacy_award_trigger();
drop function baran_club_live_cost_test.assert_legacy_loyalty_retired();

select 'BARAN CLUB legacy-loyalty exclusivity release gate: PASS' as result;
