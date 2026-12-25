-- BARAN CLUB: keep points disabled by default, but allow a separately approved future activation.
-- This replaces the permanent phase-one points lock without enabling points or changing tier qualification.
-- No customer balances, orders, finance entries, or profit events are modified.

alter table public.baran_club_controls
  add column if not exists points_activation_approved_at timestamptz,
  add column if not exists points_activation_approved_by uuid references auth.users(id);

alter table public.baran_club_controls
  drop constraint if exists baran_club_points_disabled_phase1,
  drop constraint if exists baran_club_points_require_club;

alter table public.baran_club_controls
  add constraint baran_club_points_require_separate_approval
  check (
    points_enabled = false
    or (
      club_enabled = true
      and points_activation_approved_at is not null
      and points_activation_approved_by is not null
    )
  ) not valid;

alter table public.baran_club_controls
  validate constraint baran_club_points_require_separate_approval;

create or replace function public.admin_set_baran_club_points_approval(
  p_admin_id uuid,
  p_approved boolean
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

  if p_approved is null then
    raise exception 'approval_value_required' using errcode = '22023';
  end if;

  select * into v_before
  from public.baran_club_controls
  where id = 1
  for update;

  if not found then
    raise exception 'club_controls_not_initialized' using errcode = '55000';
  end if;

  if not p_approved and v_before.points_enabled then
    raise exception 'disable_points_before_revoking_approval'
      using errcode = '55000';
  end if;

  update public.baran_club_controls
  set points_activation_approved_at = case
        when p_approved then coalesce(points_activation_approved_at, now())
        else null
      end,
      points_activation_approved_by = case
        when p_approved then p_admin_id
        else null
      end,
      updated_by = p_admin_id,
      updated_at = now()
  where id = 1
  returning * into v_after;

  insert into public.admin_audit_log (
    admin_id, action, entity_type, entity_id, details, actor_type
  ) values (
    p_admin_id,
    'baran_club_points_approval_updated',
    'baran_club_controls',
    '1',
    jsonb_build_object(
      'before', jsonb_build_object(
        'points_enabled', v_before.points_enabled,
        'points_activation_approved_at', v_before.points_activation_approved_at,
        'points_activation_approved_by', v_before.points_activation_approved_by
      ),
      'after', jsonb_build_object(
        'points_enabled', v_after.points_enabled,
        'points_activation_approved_at', v_after.points_activation_approved_at,
        'points_activation_approved_by', v_after.points_activation_approved_by
      )
    ),
    'admin'
  );

  return jsonb_build_object(
    'points_enabled', v_after.points_enabled,
    'points_activation_approved_at', v_after.points_activation_approved_at,
    'points_activation_approved_by', v_after.points_activation_approved_by
  );
end;
$$;

revoke all on function public.admin_set_baran_club_points_approval(uuid, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_set_baran_club_points_approval(uuid, boolean)
  to service_role;
