create table if not exists public.baran_homscard_catalog_sync_runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  status text not null default 'running' check (status in ('running','success','failed')),
  product_count integer not null default 0 check (product_count >= 0),
  added_count integer not null default 0 check (added_count >= 0),
  changed_count integer not null default 0 check (changed_count >= 0),
  removed_count integer not null default 0 check (removed_count >= 0),
  duration_ms integer check (duration_ms is null or duration_ms >= 0),
  error_message text,
  source text not null default 'cron' check (source in ('cron','admin'))
);
create index if not exists baran_homscard_catalog_sync_runs_started_idx
  on public.baran_homscard_catalog_sync_runs (started_at desc);

create table if not exists public.baran_homscard_catalog_cache (
  product_id text primary key check (product_id ~ '^[0-9]{1,10}$'),
  product_name text not null default '',
  product_data jsonb not null,
  content_hash text not null,
  is_present boolean not null default true,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  last_changed_at timestamptz not null default now()
);
create index if not exists baran_homscard_catalog_cache_present_idx
  on public.baran_homscard_catalog_cache (is_present, last_seen_at desc);

alter table public.baran_homscard_catalog_sync_runs enable row level security;
alter table public.baran_homscard_catalog_cache enable row level security;
revoke all on public.baran_homscard_catalog_sync_runs from anon, authenticated;
revoke all on public.baran_homscard_catalog_cache from anon, authenticated;
grant all on public.baran_homscard_catalog_sync_runs to service_role;
grant all on public.baran_homscard_catalog_cache to service_role;

create or replace function public.baran_verify_homscard_catalog_signature(
  p_timestamp text, p_body text, p_signature text
) returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_role text := coalesce(auth.jwt()->>'role','');
  v_secret text;
  v_epoch bigint;
  v_expected text;
begin
  if v_role <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if p_timestamp is null or p_timestamp !~ '^[0-9]{10}$'
     or p_body is null or length(p_body) > 2000
     or p_signature is null or p_signature !~ '^[0-9a-fA-F]{64}$' then
    return false;
  end if;
  v_epoch := p_timestamp::bigint;
  if abs(extract(epoch from clock_timestamp())::bigint - v_epoch) > 300 then
    return false;
  end if;
  select decrypted_secret into v_secret
  from vault.decrypted_secrets
  where name = 'baran_homscard_reconcile_hmac'
  limit 1;
  if v_secret is null or length(v_secret) < 32 then
    return false;
  end if;
  v_expected := encode(
    extensions.hmac(
      convert_to(
        p_timestamp || chr(10) || 'POST' || chr(10) ||
        '/functions/v1/baran-homscard-catalog-sync' || chr(10) || p_body,
        'UTF8'
      ),
      convert_to(v_secret, 'UTF8'),
      'sha256'
    ),
    'hex'
  );
  return lower(v_expected) = lower(p_signature);
end;
$function$;
revoke all on function public.baran_verify_homscard_catalog_signature(text,text,text) from public, anon, authenticated;
grant execute on function public.baran_verify_homscard_catalog_signature(text,text,text) to service_role;