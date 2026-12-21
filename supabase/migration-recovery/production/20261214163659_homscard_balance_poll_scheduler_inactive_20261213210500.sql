-- Create the five-minute HomsCard read-only balance poll caller.
-- The job is always created inactive. A separate reviewed activation is required.
-- Uses a dedicated HMAC secret; never reuses the order-reconciliation secret.

do $schedule$
declare
  v_job_id bigint;
begin
  for v_job_id in
    select jobid
    from cron.job
    where jobname='baran-homscard-balance-poll-every-five-minutes'
  loop
    perform cron.unschedule(v_job_id);
  end loop;

  v_job_id := cron.schedule(
    'baran-homscard-balance-poll-every-five-minutes',
    '*/5 * * * *',
    $job$
    do $run$
    declare
      v_timestamp text := extract(epoch from clock_timestamp())::bigint::text;
      v_body jsonb := jsonb_build_object('source','cron');
      v_body_text text;
      v_secret text;
      v_signature text;
    begin
      -- Do not even invoke the Edge Function while polling is disabled.
      -- The claim RPC repeats this gate before any supplier profile request.
      if coalesce((
        select balance_poll_enabled
        from private.baran_supplier_api_configs
        where adapter_key='homscard'
        order by created_at desc
        limit 1
      ), false) is not true then
        raise notice 'HomsCard balance polling disabled; no Edge Function request sent';
        return;
      end if;

      -- Sign the exact JSONB text serialization that is sent as the body.
      v_body_text := v_body::text;

      select decrypted_secret into v_secret
      from vault.decrypted_secrets
      where name='baran_homscard_balance_poll_hmac'
      limit 1;

      if v_secret is null or length(v_secret)<32 then
        raise warning 'Dedicated HomsCard balance poll HMAC secret missing; no request sent';
        return;
      end if;

      v_signature := encode(
        extensions.hmac(
          convert_to(
            v_timestamp || chr(10) || 'POST' || chr(10) ||
            '/functions/v1/baran-homscard-balance-poll' || chr(10) || v_body_text,
            'UTF8'
          ),
          convert_to(v_secret,'UTF8'),
          'sha256'
        ),
        'hex'
      );

      perform net.http_post(
        url := 'https://yabpmdzsiuyxxkcqakfs.supabase.co/functions/v1/baran-homscard-balance-poll',
        headers := jsonb_build_object(
          'Content-Type','application/json',
          'x-baran-timestamp',v_timestamp,
          'x-baran-signature',v_signature
        ),
        body := v_body,
        timeout_milliseconds := 25000
      );
    end;
    $run$;
    $job$
  );

  perform cron.alter_job(v_job_id, active := false);
end;
$schedule$;

comment on function public.baran_verify_homscard_balance_signature(text,text,text) is
  'Service-role-only HMAC verifier with one-time replay consumption for the dedicated HomsCard balance poll route.';

