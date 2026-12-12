select cron.unschedule(jobid)
from cron.job
where jobname = 'baran-homscard-catalog-sync-30m';

select cron.schedule(
  'baran-homscard-catalog-sync-30m',
  '*/30 * * * *',
  $job$
  do $run$
  declare
    v_timestamp text := extract(epoch from clock_timestamp())::bigint::text;
    v_body text := jsonb_build_object('source','cron')::text;
    v_secret text;
    v_signature text;
  begin
    select decrypted_secret into v_secret
    from vault.decrypted_secrets
    where name = 'baran_homscard_reconcile_hmac'
    limit 1;
    if v_secret is null or length(v_secret) < 32 then
      raise warning 'HomsCard catalog sync HMAC secret is missing; no request sent';
      return;
    end if;
    v_signature := encode(
      extensions.hmac(
        convert_to(
          v_timestamp || chr(10) || 'POST' || chr(10) ||
          '/functions/v1/baran-homscard-catalog-sync' || chr(10) || v_body,
          'UTF8'
        ),
        convert_to(v_secret, 'UTF8'),
        'sha256'
      ),
      'hex'
    );
    perform net.http_post(
      url := 'https://yabpmdzsiuyxxkcqakfs.supabase.co/functions/v1/baran-homscard-catalog-sync',
      headers := jsonb_build_object(
        'Content-Type','application/json',
        'x-baran-timestamp',v_timestamp,
        'x-baran-signature',v_signature
      ),
      body := v_body::jsonb,
      timeout_milliseconds := 55000
    );
  end;
  $run$;
  $job$
);