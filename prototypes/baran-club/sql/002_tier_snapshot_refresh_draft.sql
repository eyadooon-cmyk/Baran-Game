-- BARAN CLUB daily tier snapshot refresh — isolated prototype only.
-- This is NOT a production migration and is never applied to the live Supabase project.
-- Apply only after 001_isolated_schema_draft.sql in the disposable PostgreSQL CI database.

begin;

alter table baran_club_private.accounts
  add column if not exists tier_policy_version text
  references baran_club_private.policy_versions(policy_version);

create table if not exists baran_club_private.tier_refresh_state (
  singleton boolean primary key default true check (singleton),
  last_user_id uuid,
  last_completed_at timestamptz,
  last_policy_version text references baran_club_private.policy_versions(policy_version),
  updated_at timestamptz not null default now()
);

insert into baran_club_private.tier_refresh_state(singleton)
values (true)
on conflict (singleton) do nothing;

alter table baran_club_private.tier_refresh_state enable row level security;

create or replace function baran_club_private.refresh_tier_snapshots(
  p_as_of timestamptz default now(),
  p_batch_size integer default 500,
  p_max_batches integer default 20
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, baran_club_private
as $refresh$
declare
  v_policy baran_club_private.policy_versions%rowtype;
  v_cursor uuid;
  v_ids uuid[];
  v_batch_count integer;
  v_batch_processed integer;
  v_total_processed integer := 0;
  v_batches integer := 0;
  v_has_more boolean := false;
  v_cycle_complete boolean := false;
begin
  if p_as_of is null
     or p_batch_size is null or p_batch_size < 1 or p_batch_size > 1000
     or p_max_batches is null or p_max_batches < 1 or p_max_batches > 20 then
    raise exception 'BARAN CLUB: invalid tier refresh bounds or timestamp';
  end if;

  select * into v_policy
    from baran_club_private.policy_versions
   where not is_simulation_only
     and effective_from <= p_as_of
   order by effective_from desc, created_at desc
   limit 1;

  if not found then
    raise exception 'BARAN CLUB: no active tier policy is available for refresh';
  end if;

  -- Serialize refresh invocations; order-member row locks are acquired in UUID order.
  select last_user_id into v_cursor
    from baran_club_private.tier_refresh_state
   where singleton = true
   for update;

  loop
    exit when v_batches >= p_max_batches;

    -- Each page locks at most p_batch_size account rows. The cursor makes later
    -- invocations resume rather than repeatedly refreshing only the first page.
    select array_agg(page.user_id order by page.user_id)
      into v_ids
      from (
        select a.user_id
          from baran_club_private.accounts a
         where v_cursor is null or a.user_id > v_cursor
         order by a.user_id
         limit p_batch_size
         for update
      ) page;

    v_batch_count := coalesce(cardinality(v_ids), 0);
    if v_batch_count = 0 then
      v_cycle_complete := true;
      v_cursor := null;
      exit;
    end if;

    -- This is a separate SQL statement after row locks are acquired, so at
    -- READ COMMITTED it sees profit events committed while the lock was awaited.
    update baran_club_private.accounts a
       set rolling_365d_eligible_profit_usd = snapshot.rolling_profit_usd,
           tier_code = snapshot.tier_code,
           tier_calculated_at = p_as_of,
           tier_policy_version = v_policy.policy_version
      from unnest(v_ids) as picked(user_id)
      cross join lateral baran_club_private.tier_snapshot(
        picked.user_id, v_policy.policy_version, p_as_of
      ) snapshot
     where a.user_id = picked.user_id;

    get diagnostics v_batch_processed = row_count;
    v_total_processed := v_total_processed + v_batch_processed;
    v_batches := v_batches + 1;
    v_cursor := v_ids[v_batch_count];

    select exists (
      select 1 from baran_club_private.accounts a
       where a.user_id > v_cursor
    ) into v_has_more;

    if not v_has_more then
      v_cycle_complete := true;
      v_cursor := null;
      exit;
    end if;
  end loop;

  update baran_club_private.tier_refresh_state
     set last_user_id = v_cursor,
         last_completed_at = case when v_cycle_complete then p_as_of else last_completed_at end,
         last_policy_version = v_policy.policy_version,
         updated_at = p_as_of
   where singleton = true;

  return jsonb_build_object(
    'status', 'ok',
    'processed_accounts', v_total_processed,
    'batches', v_batches,
    'cycle_complete', v_cycle_complete,
    'next_user_id', v_cursor,
    'policy_version', v_policy.policy_version,
    'calculated_at', p_as_of
  );
end;
$refresh$;

revoke all on table baran_club_private.tier_refresh_state from public, anon, authenticated;
revoke all on function baran_club_private.refresh_tier_snapshots(timestamptz,integer,integer)
  from public, anon, authenticated;
grant execute on function baran_club_private.refresh_tier_snapshots(timestamptz,integer,integer)
  to service_role;
grant usage on schema baran_club_private to service_role;

commit;

-- Future activation only, after the prototype is reviewed and a production migration
-- is separately approved. Confirm pg_cron is enabled and review the job in Supabase
-- Dashboard > Integrations > Cron before enabling it.
--
-- select cron.schedule(
--   'baran-club-tier-snapshot-refresh',
--   '15 2 * * *',
--   $$select baran_club_private.refresh_tier_snapshots();$$
-- );
