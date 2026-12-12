-- Independent purchase controls. All switches default OFF.
-- This migration only creates control metadata; it does not enable checkout or supplier execution.

create schema if not exists private;

create table if not exists private.baran_purchase_controls (
  scope text not null check (scope in ('store','supplier','game','product')),
  scope_key text not null,
  enabled boolean not null default false,
  note text not null default '',
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (scope, scope_key),
  constraint baran_purchase_controls_scope_key_valid check (
    (scope = 'store' and scope_key = 'checkout') or
    (scope = 'supplier' and scope_key = 'homscard') or
    (scope = 'game' and scope_key in ('freefire','pubg','jawaker')) or
    (scope = 'product' and scope_key in ('95','96','92','93','94'))
  )
);

create table if not exists private.baran_purchase_control_events (
  id bigint generated always as identity primary key,
  scope text not null,
  scope_key text not null,
  old_enabled boolean,
  new_enabled boolean not null,
  reason text not null,
  actor_id uuid not null,
  created_at timestamptz not null default now()
);

alter table private.baran_purchase_controls enable row level security;
alter table private.baran_purchase_control_events enable row level security;
revoke all on private.baran_purchase_controls from public, anon, authenticated;
revoke all on private.baran_purchase_control_events from public, anon, authenticated;
grant usage on schema private to service_role;
grant select, insert, update on private.baran_purchase_controls to service_role;
grant select, insert on private.baran_purchase_control_events to service_role;
grant usage, select on sequence private.baran_purchase_control_events_id_seq to service_role;

insert into private.baran_purchase_controls(scope, scope_key, enabled, note)
values
  ('store','checkout',false,'Master customer checkout switch; closed by default'),
  ('supplier','homscard',false,'HomsCard execution switch; closed by default'),
  ('game','freefire',false,'Free Fire game switch; closed until explicit launch approval'),
  ('game','pubg',false,'PUBG remains disabled'),
  ('game','jawaker',false,'Jawaker remains disabled'),
  ('product','95',false,'Free Fire SKU 95'),
  ('product','96',false,'Free Fire SKU 96'),
  ('product','92',false,'Free Fire SKU 92'),
  ('product','93',false,'Free Fire SKU 93'),
  ('product','94',false,'Free Fire SKU 94')
on conflict (scope, scope_key) do nothing;

create or replace function public.baran_purchase_controls_snapshot()
returns jsonb
language sql
security definer
set search_path = ''
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
    'scope', c.scope, 'scope_key', c.scope_key, 'enabled', c.enabled,
    'note', c.note, 'updated_at', c.updated_at
  ) order by c.scope, c.scope_key), '[]'::jsonb)
  from private.baran_purchase_controls c;
$function$;

create or replace function public.baran_purchase_control_allows(
  p_game text,
  p_supplier text,
  p_product_sku text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce((
    select bool_and(c.enabled)
    from private.baran_purchase_controls c
    where (c.scope = 'store' and c.scope_key = 'checkout')
       or (c.scope = 'supplier' and c.scope_key = lower(coalesce(p_supplier,'')))
       or (c.scope = 'game' and c.scope_key = lower(coalesce(p_game,'')))
       or (c.scope = 'product' and c.scope_key = coalesce(p_product_sku,''))
  ), false)
  and (
    select count(*) = 4
    from private.baran_purchase_controls c
    where (c.scope = 'store' and c.scope_key = 'checkout')
       or (c.scope = 'supplier' and c.scope_key = lower(coalesce(p_supplier,'')))
       or (c.scope = 'game' and c.scope_key = lower(coalesce(p_game,'')))
       or (c.scope = 'product' and c.scope_key = coalesce(p_product_sku,''))
  );
$function$;

create or replace function public.baran_set_purchase_control(
  p_scope text,
  p_scope_key text,
  p_enabled boolean,
  p_reason text,
  p_actor_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_old boolean;
  v_key text := lower(btrim(coalesce(p_scope_key,'')));
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_actor_id is null or not exists (
    select 1 from public.admin_users a where a.user_id = p_actor_id
  ) then
    raise exception 'admin actor required' using errcode = '42501';
  end if;
  if p_reason is null or length(btrim(p_reason)) < 5 or length(p_reason) > 500 then
    raise exception 'A reason of 5-500 characters is required' using errcode = '22023';
  end if;
  select enabled into v_old
  from private.baran_purchase_controls
  where scope = p_scope and scope_key = v_key
  for update;
  if not found then
    raise exception 'Unknown purchase control' using errcode = '22023';
  end if;
  update private.baran_purchase_controls
     set enabled = p_enabled, note = btrim(p_reason),
         updated_by = p_actor_id, updated_at = now()
   where scope = p_scope and scope_key = v_key;
  insert into private.baran_purchase_control_events(
    scope, scope_key, old_enabled, new_enabled, reason, actor_id
  ) values (p_scope, v_key, v_old, p_enabled, btrim(p_reason), p_actor_id);
  return jsonb_build_object('success', true, 'scope', p_scope,
    'scope_key', v_key, 'enabled', p_enabled);
end;
$function$;

revoke all on function public.baran_purchase_controls_snapshot() from public, anon, authenticated;
revoke all on function public.baran_purchase_control_allows(text,text,text) from public, anon, authenticated;
revoke all on function public.baran_set_purchase_control(text,text,boolean,text,uuid) from public, anon, authenticated;
grant execute on function public.baran_purchase_controls_snapshot() to service_role;
grant execute on function public.baran_purchase_control_allows(text,text,text) to service_role;
grant execute on function public.baran_set_purchase_control(text,text,boolean,text,uuid) to service_role;
