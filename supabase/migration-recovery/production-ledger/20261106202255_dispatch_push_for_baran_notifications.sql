create or replace function public.baran_notify_push_on_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  hook_secret text;
begin
  select decrypted_secret into hook_secret
  from vault.decrypted_secrets
  where name = 'baran_push_webhook_secret'
  limit 1;

  if hook_secret is null or length(hook_secret) < 32 then
    return new;
  end if;

  perform net.http_post(
    url := 'https://yabpmdzsiuyxxkcqakfs.supabase.co/functions/v1/baran-push-dispatch',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-baran-hook-secret', hook_secret
    ),
    body := jsonb_build_object('notification_id', new.id::text),
    timeout_milliseconds := 5000
  );
  return new;
end;
$$;

revoke all on function public.baran_notify_push_on_insert() from public, anon, authenticated;

drop trigger if exists baran_push_notification_insert on public.baran_notifications;
create trigger baran_push_notification_insert
after insert on public.baran_notifications
for each row execute function public.baran_notify_push_on_insert();
