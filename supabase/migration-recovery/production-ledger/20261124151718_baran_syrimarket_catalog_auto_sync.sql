
select vault.create_secret(
  gen_random_uuid()::text || gen_random_uuid()::text,
  'baran_syrimarket_cron_secret',
  'Private authentication token for the Syria Market catalog cron worker'
)
where not exists (
  select 1 from vault.secrets where name = 'baran_syrimarket_cron_secret'
);

create or replace function public.baran_verify_syrimarket_cron_secret(p_secret text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select p_secret is not null
    and length(p_secret) >= 64
    and exists (
      select 1
      from vault.decrypted_secrets
      where name = 'baran_syrimarket_cron_secret'
        and decrypted_secret = p_secret
    );
$$;

revoke all on function public.baran_verify_syrimarket_cron_secret(text) from public, anon, authenticated;
grant execute on function public.baran_verify_syrimarket_cron_secret(text) to service_role;

select cron.schedule(
  'baran-syrimarket-catalog-auto-sync',
  '*/2 * * * *',
  $job$
    select net.http_post(
      url := 'https://yabpmdzsiuyxxkcqakfs.supabase.co/functions/v1/baran-syrimarket-v1-catalog',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlhYnBtZHpzaXV5eHhrY3Fha2ZzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTM4MDQ1MjEsImV4cCI6MjEwOTM4MDUyMX0.rCmb54yirubhzyN2tPcl89L2ljgtXTbGDibgDLvoIxQ',
        'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'baran_syrimarket_cron_secret')
      ),
      body := '{"action":"sync"}'::jsonb,
      timeout_milliseconds := 25000
    )
    where exists (
      select 1 from public.syrimarket_catalog_cache
      where id = 'main' and coalesce(sync_status, 'not_synced') <> 'success'
    );
  $job$
);
