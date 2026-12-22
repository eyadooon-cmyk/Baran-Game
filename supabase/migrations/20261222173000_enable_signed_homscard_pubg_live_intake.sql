-- Signed, read-only HomsCard PUBG intake on the same live catalog-sync worker.
-- System runs have no human actor; provenance is stored in audit_items.audit_data.execution_source.
alter table public.baran_homscard_audit_runs
  alter column created_by drop not null;

select cron.schedule(
  'baran-homscard-pubg-live-intake',
  '2,32 * * * *',
  $job$
  do $run$
  declare
    v_product_id text;
    v_timestamp text;
    v_body jsonb;
    v_body_text text;
    v_secret text;
    v_signature text;
  begin
    select decrypted_secret into v_secret
    from vault.decrypted_secrets
    where name = 'baran_homscard_reconcile_hmac'
    limit 1;

    if v_secret is null or length(v_secret) < 32 then
      raise warning 'HomsCard PUBG intake HMAC secret missing; no requests sent';
      return;
    end if;

    foreach v_product_id in array array['78','79','80','81','82','83'] loop
      v_timestamp := extract(epoch from clock_timestamp())::bigint::text;
      v_body := jsonb_build_object(
        'source', 'cron',
        'action', 'quick_intake',
        'product_id', v_product_id
      );
      v_body_text := v_body::text;
      v_signature := encode(
        extensions.hmac(
          convert_to(
            v_timestamp || chr(10) || 'POST' || chr(10) ||
            '/functions/v1/baran-homscard-catalog-sync' || chr(10) || v_body_text,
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
          'Content-Type', 'application/json',
          'x-baran-timestamp', v_timestamp,
          'x-baran-signature', v_signature
        ),
        body := v_body,
        timeout_milliseconds := 55000
      );
    end loop;
  end;
  $run$;
  $job$
);
