-- Retry transient push delivery failures on a bounded schedule.
-- Each notification/subscription pair is protected by baran_claim_push_delivery
-- and the unique (notification_id, subscription_id) key, so sent devices are never resent.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'baran-push-retry-every-5m') then
    perform cron.unschedule('baran-push-retry-every-5m');
  end if;
end
$$;

select cron.schedule(
  'baran-push-retry-every-5m',
  '*/5 * * * *',
  $job$
  do $retry$
  declare
    item record;
    hook_secret text;
  begin
    select decrypted_secret into hook_secret
    from vault.decrypted_secrets
    where name = 'baran_push_webhook_secret'
    limit 1;

    if hook_secret is null or length(hook_secret) < 32 then
      raise warning 'Push retry skipped: webhook secret is missing or invalid';
      return;
    end if;

    for item in
      select notification_id
      from public.baran_push_delivery_logs
      where attempt_count < 5
        and (
          (status in ('failed','pending') and updated_at < now() - interval '5 minutes')
          or (status = 'processing' and updated_at < now() - interval '3 minutes')
        )
      group by notification_id
      order by min(updated_at)
      limit 40
    loop
      perform net.http_post(
        url := 'https://yabpmdzsiuyxxkcqakfs.supabase.co/functions/v1/baran-push-dispatch',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-baran-hook-secret', hook_secret
        ),
        body := jsonb_build_object('notification_id', item.notification_id::text),
        timeout_milliseconds := 15000
      );
    end loop;
  end;
  $retry$;
  $job$
);
