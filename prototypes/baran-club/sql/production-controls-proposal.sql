-- BARAN CLUB admin pause controls.
-- Drafted for review only: do not apply to production until separately approved.

create table if not exists public.baran_club_controls (
  id smallint primary key default 1 check (id = 1),
  club_enabled boolean not null default false,
  points_enabled boolean not null default false,
  activated_at timestamptz,
  activated_by uuid,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  constraint baran_club_points_require_club
    check (points_enabled = false or club_enabled = true)
);

insert into public.baran_club_controls (id, club_enabled, points_enabled)
values (1, false, false)
on conflict (id) do nothing;

alter table public.baran_club_controls enable row level security;
revoke all on table public.baran_club_controls from public, anon, authenticated;
grant select, insert, update on table public.baran_club_controls to service_role;

create or replace function public.admin_set_baran_club_controls(
  p_admin_id uuid,
  p_club_enabled boolean,
  p_points_enabled boolean
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_before public.baran_club_controls%rowtype;
  v_after public.baran_club_controls%rowtype;
begin
  if p_admin_id is null or not exists (
    select 1 from public.admin_users where user_id = p_admin_id
  ) then
    raise exception 'administrator_required' using errcode = '42501';
  end if;

  if p_club_enabled is null or p_points_enabled is null then
    raise exception 'both_control_values_required' using errcode = '22023';
  end if;

  if p_points_enabled and not p_club_enabled then
    raise exception 'points_require_club_enabled' using errcode = '22023';
  end if;

  select * into v_before
  from public.baran_club_controls
  where id = 1
  for update;

  if not found then
    raise exception 'club_controls_not_initialized' using errcode = '55000';
  end if;

  update public.baran_club_controls
  set club_enabled = p_club_enabled,
      points_enabled = p_points_enabled,
      activated_at = case
        when p_club_enabled and v_before.activated_at is null then now()
        else v_before.activated_at
      end,
      activated_by = case
        when p_club_enabled and v_before.activated_at is null then p_admin_id
        else v_before.activated_by
      end,
      updated_by = p_admin_id,
      updated_at = now()
  where id = 1
  returning * into v_after;

  insert into public.admin_audit_log (
    admin_id, action, entity_type, entity_id, details, actor_type
  ) values (
    p_admin_id,
    'baran_club_controls_updated',
    'baran_club_controls',
    '1',
    jsonb_build_object(
      'before', jsonb_build_object(
        'club_enabled', v_before.club_enabled,
        'points_enabled', v_before.points_enabled,
        'activated_at', v_before.activated_at
      ),
      'after', jsonb_build_object(
        'club_enabled', v_after.club_enabled,
        'points_enabled', v_after.points_enabled,
        'activated_at', v_after.activated_at
      )
    ),
    'admin'
  );

  return jsonb_build_object(
    'club_enabled', v_after.club_enabled,
    'points_enabled', v_after.points_enabled,
    'activated_at', v_after.activated_at,
    'updated_at', v_after.updated_at
  );
end;
$$;

revoke all on function public.admin_set_baran_club_controls(uuid, boolean, boolean)
  from public, anon, authenticated;
grant execute on function public.admin_set_baran_club_controls(uuid, boolean, boolean)
  to service_role;
