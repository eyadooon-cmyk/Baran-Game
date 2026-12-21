-- Allocate unique Unix-second HMAC timestamps per HomsCard method/path across
-- every Edge Function instance and region. Unrelated endpoints remain independent.
create table if not exists private.baran_homscard_hmac_timestamp_state (
  request_method text not null check (request_method in ('GET', 'POST')),
  request_path text not null check (
    request_path like '/reseller/%'
    and length(request_path) between 10 and 2048
    and pg_catalog.strpos(request_path, pg_catalog.chr(10)) = 0
    and pg_catalog.strpos(request_path, pg_catalog.chr(13)) = 0
    and pg_catalog.strpos(request_path, '#') = 0
  ),
  last_timestamp bigint not null,
  updated_at timestamptz not null default pg_catalog.clock_timestamp(),
  primary key (request_method, request_path)
);

alter table private.baran_homscard_hmac_timestamp_state enable row level security;
revoke all on table private.baran_homscard_hmac_timestamp_state from public, anon, authenticated, service_role;

create or replace function public.baran_allocate_homscard_hmac_timestamp(p_method text, p_path text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now bigint;
  v_timestamp bigint;
begin
  if p_method is null or p_method not in ('GET', 'POST')
     or p_path is null
     or p_path not like '/reseller/%'
     or length(p_path) not between 10 and 2048
     or pg_catalog.strpos(p_path, pg_catalog.chr(10)) > 0
     or pg_catalog.strpos(p_path, pg_catalog.chr(13)) > 0
     or pg_catalog.strpos(p_path, '#') > 0 then
    raise exception using errcode = '22023', message = 'Invalid HomsCard signing route';
  end if;

  v_now := floor(extract(epoch from pg_catalog.clock_timestamp()))::bigint;
  insert into private.baran_homscard_hmac_timestamp_state as state
    (request_method, request_path, last_timestamp, updated_at)
  values (p_method, p_path, v_now, pg_catalog.clock_timestamp())
  on conflict (request_method, request_path)
  do update set
    last_timestamp = greatest(state.last_timestamp + 1, excluded.last_timestamp),
    updated_at = pg_catalog.clock_timestamp()
  returning last_timestamp into v_timestamp;

  -- Fail closed if a burst or clock rollback would exceed HomsCard's five-minute window.
  if v_timestamp > v_now + 240 then
    raise exception using errcode = '55000', message = 'HomsCard HMAC timestamp capacity temporarily exhausted';
  end if;
  return v_timestamp::text;
end;
$$;

revoke all on function public.baran_allocate_homscard_hmac_timestamp(text, text) from public, anon, authenticated;
grant execute on function public.baran_allocate_homscard_hmac_timestamp(text, text) to service_role;
