-- PROPOSAL ONLY — prototype; never apply to production.
-- Independent, disabled-by-default HomsCard health probe.
-- Reconciled against live private.baran_supplier_api_configs and
-- private.baran_supplier_events on 2026-12-21. No scheduler is created here.

ALTER TABLE private.baran_supplier_api_configs
  ADD COLUMN IF NOT EXISTS health_probe_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS health_probe_last_attempt_at timestamptz,
  ADD COLUMN IF NOT EXISTS health_probe_lease_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS health_probe_claim_token text,
  ADD COLUMN IF NOT EXISTS health_probe_retry_after_until timestamptz;

DO $health_probe_constraint$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid='private.baran_supplier_api_configs'::regclass
       AND conname='baran_supplier_api_configs_health_probe_claim_pair_check'
  ) THEN
    ALTER TABLE private.baran_supplier_api_configs
      ADD CONSTRAINT baran_supplier_api_configs_health_probe_claim_pair_check
      CHECK (
        (health_probe_claim_token IS NULL AND health_probe_lease_expires_at IS NULL)
        OR
        (health_probe_claim_token IS NOT NULL
         AND health_probe_claim_token ~ '^[0-9a-f]{64}$'
         AND health_probe_lease_expires_at IS NOT NULL)
      );
  END IF;
END
$health_probe_constraint$;

-- Separate signed-cron verifier and replay ledger; never reuse the balance poll signature domain.
CREATE TABLE IF NOT EXISTS private.baran_homscard_health_probe_replays (
  request_hash bytea PRIMARY KEY,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS baran_homscard_health_probe_replays_expires_idx
  ON private.baran_homscard_health_probe_replays(expires_at);

-- The replay ledger is used only by the SECURITY DEFINER verifier. No API role
-- needs direct table access; keep it inaccessible even to service_role.
ALTER TABLE private.baran_homscard_health_probe_replays ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.baran_homscard_health_probe_replays
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.baran_verify_homscard_health_probe_signature(
  p_timestamp text,p_body text,p_signature text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_secret text;
  v_epoch bigint;
  v_expected bytea;
  v_actual bytea;
  v_diff integer:=0;
  v_consumed boolean:=false;
  v_replay_hash bytea;
  v_i integer;
BEGIN
  IF coalesce(auth.jwt()->>'role','')<>'service_role' THEN
    RAISE EXCEPTION 'Service role required' USING errcode='42501';
  END IF;
  IF p_timestamp IS NULL OR length(p_timestamp)<>10
     OR p_timestamp !~ '^[0-9]{10}
     OR p_body IS DISTINCT FROM '{"source": "cron"}'
     OR p_signature IS NULL OR length(p_signature)<>64
     OR p_signature !~ '^[0-9a-fA-F]{64} THEN
    RETURN false;
  END IF;
  v_epoch:=p_timestamp::bigint;
  IF abs(extract(epoch FROM clock_timestamp())::bigint-v_epoch)>300 THEN
    RETURN false;
  END IF;
  SELECT decrypted_secret INTO v_secret
    FROM vault.decrypted_secrets
   WHERE name='baran_homscard_health_probe_hmac'
   LIMIT 1;
  IF v_secret IS NULL OR length(v_secret)<32 THEN RETURN false; END IF;

  v_expected:=extensions.hmac(
    convert_to(p_timestamp||chr(10)||'POST'||chr(10)||
      '/functions/v1/baran-homscard-health-probe'||chr(10)||p_body,'UTF8'),
    convert_to(v_secret,'UTF8'),'sha256');
  v_actual:=decode(lower(p_signature),'hex');
  FOR v_i IN 0..31 LOOP
    v_diff:=v_diff|(get_byte(v_expected,v_i)#get_byte(v_actual,v_i));
  END LOOP;
  IF v_diff<>0 THEN RETURN false; END IF;

  v_replay_hash:=extensions.digest(
    convert_to(p_timestamp||chr(10)||p_body||chr(10)||lower(p_signature),'UTF8'),'sha256');
  DELETE FROM private.baran_homscard_health_probe_replays
   WHERE expires_at<=clock_timestamp();
  INSERT INTO private.baran_homscard_health_probe_replays(request_hash,expires_at)
  VALUES(v_replay_hash,clock_timestamp()+interval '10 minutes')
  ON CONFLICT(request_hash) DO NOTHING
  RETURNING true INTO v_consumed;
  RETURN coalesce(v_consumed,false);
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'HomsCard health probe signature verification failed closed';
  RETURN false;
END;
$function$;

REVOKE ALL ON FUNCTION public.baran_verify_homscard_health_probe_signature(text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.baran_verify_homscard_health_probe_signature(text,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.baran_homscard_health_probe_claim()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_config record;
  v_token text;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF coalesce(auth.jwt()->>'role','') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role required' USING errcode='42501';
  END IF;

  SELECT c.supplier_id,c.api_base_url,c.health_path,c.auth_secret_name,
         c.auth_header_name,c.auth_prefix,c.integration_enabled,
         c.health_probe_enabled,c.health_probe_retry_after_until,
         c.health_probe_last_attempt_at,c.health_probe_lease_expires_at,
         s.is_active AS supplier_active
    INTO v_config
    FROM private.baran_supplier_api_configs c
    JOIN public.suppliers s ON s.id=c.supplier_id
   WHERE c.adapter_key='homscard'
   ORDER BY c.created_at DESC
   LIMIT 1
   FOR UPDATE OF c;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success',false,'error','supplier_config_missing');
  END IF;
  IF v_config.health_probe_enabled IS NOT TRUE THEN
    RETURN jsonb_build_object('success',true,'claimed',false,'reason','probe_disabled');
  END IF;
  IF v_config.integration_enabled IS NOT TRUE OR v_config.supplier_active IS NOT TRUE THEN
    RETURN jsonb_build_object('success',true,'claimed',false,'reason','supplier_unavailable');
  END IF;
  IF v_config.health_probe_retry_after_until IS NOT NULL
     AND v_config.health_probe_retry_after_until>v_now THEN
    RETURN jsonb_build_object('success',true,'claimed',false,
      'reason','supplier_retry_after','retry_at',v_config.health_probe_retry_after_until);
  END IF;
  IF v_config.health_probe_lease_expires_at IS NOT NULL
     AND v_config.health_probe_lease_expires_at>v_now THEN
    RETURN jsonb_build_object('success',true,'claimed',false,
      'reason','probe_lease_active','retry_at',v_config.health_probe_lease_expires_at);
  END IF;
  IF v_config.health_probe_last_attempt_at IS NOT NULL
     AND v_config.health_probe_last_attempt_at>v_now-interval '5 minutes' THEN
    RETURN jsonb_build_object('success',true,'claimed',false,
      'reason','probe_throttled',
      'retry_at',v_config.health_probe_last_attempt_at+interval '5 minutes');
  END IF;
  IF v_config.api_base_url IS NULL OR v_config.health_path IS NULL
     OR v_config.auth_secret_name IS NULL
     OR v_config.auth_header_name IS NULL THEN
    RETURN jsonb_build_object('success',false,'error','health_probe_configuration_incomplete');
  END IF;

  v_token := encode(extensions.gen_random_bytes(32),'hex');
  UPDATE private.baran_supplier_api_configs
     SET health_probe_last_attempt_at=v_now,
         health_probe_lease_expires_at=v_now+interval '2 minutes',
         health_probe_claim_token=v_token,
         updated_at=now()
   WHERE supplier_id=v_config.supplier_id;

  RETURN jsonb_build_object(
    'success',true,'claimed',true,
    'supplier_id',v_config.supplier_id,
    'claim_token',v_token,
    'api_base_url',v_config.api_base_url,
    'health_path',v_config.health_path,
    'auth_secret_name',v_config.auth_secret_name,
    'auth_header_name',v_config.auth_header_name,
    'auth_prefix',v_config.auth_prefix
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.baran_homscard_health_probe_commit(
  p_supplier_id uuid,
  p_claim_token text,
  p_outcome text,
  p_http_status integer DEFAULT NULL,
  p_error_code text DEFAULT NULL,
  p_retry_after_seconds integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_config private.baran_supplier_api_configs%rowtype;
  v_old_status text;
  v_new_status text;
  v_low_balance boolean := false;
  v_message text;
  v_severity text;
  v_retry integer;
BEGIN
  IF coalesce(auth.jwt()->>'role','') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role required' USING errcode='42501';
  END IF;
  IF p_supplier_id IS NULL OR p_claim_token IS NULL
     OR p_claim_token !~ '^[0-9a-f]{64}$'
     OR p_outcome IS NULL
     OR p_outcome NOT IN ('healthy','upstream_unavailable','upstream_rejected','rate_limited','local_error')
     OR p_retry_after_seconds IS NULL OR p_retry_after_seconds<0 THEN
    RAISE EXCEPTION 'Invalid health probe result' USING errcode='22023';
  END IF;
  IF p_outcome='healthy' AND (p_http_status IS NULL OR p_http_status<200 OR p_http_status>299 OR p_error_code IS NOT NULL) THEN
    RAISE EXCEPTION 'Invalid healthy result' USING errcode='22023';
  END IF;
  IF p_outcome='rate_limited' AND p_http_status IS DISTINCT FROM 429 THEN
    RAISE EXCEPTION 'Rate-limited outcome requires HTTP 429' USING errcode='22023';
  END IF;
  IF p_outcome IN ('upstream_unavailable','upstream_rejected','local_error')
     AND (p_error_code IS NULL OR p_error_code NOT IN (
       'supplier_timeout','supplier_network_error','supplier_http_5xx',
       'supplier_auth_rejected','supplier_profile_rejected',
       'invalid_profile_json','invalid_profile_payload',
       'invalid_health_endpoint','missing_api_token',
       'invalid_auth_configuration','supplier_redirect_rejected',
       'supplier_request_signing_failed'
     )) THEN
    RAISE EXCEPTION 'Unsupported health probe error code' USING errcode='22023';
  END IF;

  SELECT * INTO v_config
    FROM private.baran_supplier_api_configs
   WHERE supplier_id=p_supplier_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Supplier API configuration not found' USING errcode='P0002';
  END IF;
  IF v_config.health_probe_claim_token IS DISTINCT FROM p_claim_token
     OR v_config.health_probe_lease_expires_at IS NULL
     OR v_config.health_probe_lease_expires_at<=clock_timestamp() THEN
    RAISE EXCEPTION 'HomsCard health probe claim is stale or expired' USING errcode='40001';
  END IF;

  IF v_config.integration_enabled IS NOT TRUE THEN
    UPDATE private.baran_supplier_api_configs
       SET health_probe_claim_token=NULL,
           health_probe_lease_expires_at=NULL,
           updated_at=now()
     WHERE supplier_id=p_supplier_id;
    RETURN jsonb_build_object('success',true,'recorded',false,'reason','integration_disabled_during_probe');
  END IF;

  v_old_status:=v_config.connection_status;
  SELECT coalesce((
    SELECT b.status='low'
      FROM private.baran_supplier_balance_snapshots b
     WHERE b.supplier_id=p_supplier_id
     ORDER BY b.checked_at DESC LIMIT 1
  ),false) INTO v_low_balance;

  IF p_outcome='healthy' THEN
    v_new_status:='ready';
    v_message:='استجاب API المورد للفحص الصحي المستقل';
    v_severity:='info';
    UPDATE private.baran_supplier_api_configs
       SET connection_status='ready',
           last_health_check_at=clock_timestamp(),
           last_error=CASE WHEN v_low_balance THEN last_error ELSE NULL END,
           health_probe_claim_token=NULL,
           health_probe_lease_expires_at=NULL,
           health_probe_retry_after_until=NULL,
           updated_at=now()
     WHERE supplier_id=p_supplier_id;
  ELSIF p_outcome IN ('upstream_unavailable','upstream_rejected') THEN
    v_new_status:='offline';
    v_message:='فشل فحص اتصال HomsCard المستقل ('||p_error_code||')';
    v_severity:='error';
    UPDATE private.baran_supplier_api_configs
       SET connection_status='offline',
           last_health_check_at=clock_timestamp(),
           last_error=CASE WHEN v_low_balance THEN last_error ELSE left(v_message,500) END,
           health_probe_claim_token=NULL,
           health_probe_lease_expires_at=NULL,
           updated_at=now()
     WHERE supplier_id=p_supplier_id;
  ELSIF p_outcome='rate_limited' THEN
    v_new_status:=v_old_status;
    v_message:='فرض المورد حدّاً مؤقتاً على فحص الصحة (HTTP 429)';
    v_severity:='warning';
    v_retry:=greatest(30,least(coalesce(p_retry_after_seconds,0),3600));
    UPDATE private.baran_supplier_api_configs
       SET health_probe_retry_after_until=clock_timestamp()+make_interval(secs=>v_retry),
           health_probe_claim_token=NULL,
           health_probe_lease_expires_at=NULL,
           updated_at=now()
     WHERE supplier_id=p_supplier_id;
  ELSE
    v_new_status:=v_old_status;
    v_message:='تعذر تنفيذ فحص الصحة بسبب إعداد محلي ('||p_error_code||')';
    v_severity:='warning';
    UPDATE private.baran_supplier_api_configs
       SET health_probe_claim_token=NULL,
           health_probe_lease_expires_at=NULL,
           updated_at=now()
     WHERE supplier_id=p_supplier_id;
  END IF;

  INSERT INTO private.baran_supplier_events(
    supplier_id,event_type,severity,message,details
  ) VALUES (
    p_supplier_id,'health_check',v_severity,left(v_message,500),
    jsonb_build_object(
      'source','scheduled_health_probe',
      'outcome',p_outcome,
      'http_status',p_http_status,
      'error_code',p_error_code,
      'retry_after_seconds',CASE WHEN p_outcome='rate_limited' THEN v_retry ELSE NULL END,
      'connection_status',v_new_status
    )
  );

  IF p_outcome IN ('healthy','upstream_unavailable','upstream_rejected')
     AND v_new_status IS DISTINCT FROM v_old_status
     AND v_new_status IN ('offline','ready') THEN
    INSERT INTO public.baran_notifications(
      recipient_id,audience,kind,title,body,entity_type,entity_id
    )
    SELECT a.user_id,'admin','admin_monitor',
      CASE WHEN v_new_status='offline' THEN 'توقف اتصال المورد' ELSE 'عودة اتصال المورد' END,
      left((SELECT name FROM public.suppliers WHERE id=p_supplier_id)||': '||v_message,500),
      'supplier',p_supplier_id
    FROM public.admin_users a;
  END IF;

  RETURN jsonb_build_object(
    'success',true,'recorded',true,'outcome',p_outcome,
    'connection_status',v_new_status,'previous_status',v_old_status,
    'low_balance_warning_preserved',v_low_balance
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.baran_homscard_health_probe_claim() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.baran_homscard_health_probe_claim() TO service_role;
REVOKE ALL ON FUNCTION public.baran_homscard_health_probe_commit(uuid,text,text,integer,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.baran_homscard_health_probe_commit(uuid,text,text,integer,text,integer) TO service_role;

     OR p_body IS DISTINCT FROM '{"source": "cron"}'
     OR p_signature IS NULL OR length(p_signature)<>64
     OR p_signature !~ '^[0-9a-fA-F]{64}' THEN
    RETURN false;
  END IF;
  v_epoch:=p_timestamp::bigint;
  IF abs(extract(epoch FROM clock_timestamp())::bigint-v_epoch)>300 THEN
    RETURN false;
  END IF;
  SELECT decrypted_secret INTO v_secret
    FROM vault.decrypted_secrets
   WHERE name='baran_homscard_health_probe_hmac'
   LIMIT 1;
  IF v_secret IS NULL OR length(v_secret)<32 THEN RETURN false; END IF;

  v_expected:=extensions.hmac(
    convert_to(p_timestamp||chr(10)||'POST'||chr(10)||
      '/functions/v1/baran-homscard-health-probe'||chr(10)||p_body,'UTF8'),
    convert_to(v_secret,'UTF8'),'sha256');
  v_actual:=decode(lower(p_signature),'hex');
  FOR v_i IN 0..31 LOOP
    v_diff:=v_diff|(get_byte(v_expected,v_i)#get_byte(v_actual,v_i));
  END LOOP;
  IF v_diff<>0 THEN RETURN false; END IF;

  v_replay_hash:=extensions.digest(
    convert_to(p_timestamp||chr(10)||p_body||chr(10)||lower(p_signature),'UTF8'),'sha256');
  DELETE FROM private.baran_homscard_health_probe_replays
   WHERE expires_at<=clock_timestamp();
  INSERT INTO private.baran_homscard_health_probe_replays(request_hash,expires_at)
  VALUES(v_replay_hash,clock_timestamp()+interval '10 minutes')
  ON CONFLICT(request_hash) DO NOTHING
  RETURNING true INTO v_consumed;
  RETURN coalesce(v_consumed,false);
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'HomsCard health probe signature verification failed closed';
  RETURN false;
END;
$function$;

REVOKE ALL ON FUNCTION public.baran_verify_homscard_health_probe_signature(text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.baran_verify_homscard_health_probe_signature(text,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.baran_homscard_health_probe_claim()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_config record;
  v_token text;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF coalesce(auth.jwt()->>'role','') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role required' USING errcode='42501';
  END IF;

  SELECT c.supplier_id,c.api_base_url,c.health_path,c.auth_secret_name,
         c.auth_header_name,c.auth_prefix,c.integration_enabled,
         c.health_probe_enabled,c.health_probe_retry_after_until,
         c.health_probe_last_attempt_at,c.health_probe_lease_expires_at,
         s.is_active AS supplier_active
    INTO v_config
    FROM private.baran_supplier_api_configs c
    JOIN public.suppliers s ON s.id=c.supplier_id
   WHERE c.adapter_key='homscard'
   ORDER BY c.created_at DESC
   LIMIT 1
   FOR UPDATE OF c;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success',false,'error','supplier_config_missing');
  END IF;
  IF v_config.health_probe_enabled IS NOT TRUE THEN
    RETURN jsonb_build_object('success',true,'claimed',false,'reason','probe_disabled');
  END IF;
  IF v_config.integration_enabled IS NOT TRUE OR v_config.supplier_active IS NOT TRUE THEN
    RETURN jsonb_build_object('success',true,'claimed',false,'reason','supplier_unavailable');
  END IF;
  IF v_config.health_probe_retry_after_until IS NOT NULL
     AND v_config.health_probe_retry_after_until>v_now THEN
    RETURN jsonb_build_object('success',true,'claimed',false,
      'reason','supplier_retry_after','retry_at',v_config.health_probe_retry_after_until);
  END IF;
  IF v_config.health_probe_lease_expires_at IS NOT NULL
     AND v_config.health_probe_lease_expires_at>v_now THEN
    RETURN jsonb_build_object('success',true,'claimed',false,
      'reason','probe_lease_active','retry_at',v_config.health_probe_lease_expires_at);
  END IF;
  IF v_config.health_probe_last_attempt_at IS NOT NULL
     AND v_config.health_probe_last_attempt_at>v_now-interval '5 minutes' THEN
    RETURN jsonb_build_object('success',true,'claimed',false,
      'reason','probe_throttled',
      'retry_at',v_config.health_probe_last_attempt_at+interval '5 minutes');
  END IF;
  IF v_config.api_base_url IS NULL OR v_config.health_path IS NULL
     OR v_config.auth_secret_name IS NULL
     OR v_config.auth_header_name IS NULL THEN
    RETURN jsonb_build_object('success',false,'error','health_probe_configuration_incomplete');
  END IF;

  v_token := encode(extensions.gen_random_bytes(32),'hex');
  UPDATE private.baran_supplier_api_configs
     SET health_probe_last_attempt_at=v_now,
         health_probe_lease_expires_at=v_now+interval '2 minutes',
         health_probe_claim_token=v_token,
         updated_at=now()
   WHERE supplier_id=v_config.supplier_id;

  RETURN jsonb_build_object(
    'success',true,'claimed',true,
    'supplier_id',v_config.supplier_id,
    'claim_token',v_token,
    'api_base_url',v_config.api_base_url,
    'health_path',v_config.health_path,
    'auth_secret_name',v_config.auth_secret_name,
    'auth_header_name',v_config.auth_header_name,
    'auth_prefix',v_config.auth_prefix
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.baran_homscard_health_probe_commit(
  p_supplier_id uuid,
  p_claim_token text,
  p_outcome text,
  p_http_status integer DEFAULT NULL,
  p_error_code text DEFAULT NULL,
  p_retry_after_seconds integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_config private.baran_supplier_api_configs%rowtype;
  v_old_status text;
  v_new_status text;
  v_low_balance boolean := false;
  v_message text;
  v_severity text;
  v_retry integer;
BEGIN
  IF coalesce(auth.jwt()->>'role','') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role required' USING errcode='42501';
  END IF;
  IF p_supplier_id IS NULL OR p_claim_token IS NULL
     OR p_claim_token !~ '^[0-9a-f]{64}$'
     OR p_outcome IS NULL
     OR p_outcome NOT IN ('healthy','upstream_unavailable','upstream_rejected','rate_limited','local_error')
     OR p_retry_after_seconds IS NULL OR p_retry_after_seconds<0 THEN
    RAISE EXCEPTION 'Invalid health probe result' USING errcode='22023';
  END IF;
  IF p_outcome='healthy' AND (p_http_status IS NULL OR p_http_status<200 OR p_http_status>299 OR p_error_code IS NOT NULL) THEN
    RAISE EXCEPTION 'Invalid healthy result' USING errcode='22023';
  END IF;
  IF p_outcome='rate_limited' AND p_http_status IS DISTINCT FROM 429 THEN
    RAISE EXCEPTION 'Rate-limited outcome requires HTTP 429' USING errcode='22023';
  END IF;
  IF p_outcome IN ('upstream_unavailable','upstream_rejected','local_error')
     AND (p_error_code IS NULL OR p_error_code NOT IN (
       'supplier_timeout','supplier_network_error','supplier_http_5xx',
       'supplier_auth_rejected','supplier_profile_rejected',
       'invalid_profile_json','invalid_profile_payload',
       'invalid_health_endpoint','missing_api_token',
       'invalid_auth_configuration','supplier_redirect_rejected',
       'supplier_request_signing_failed'
     )) THEN
    RAISE EXCEPTION 'Unsupported health probe error code' USING errcode='22023';
  END IF;

  SELECT * INTO v_config
    FROM private.baran_supplier_api_configs
   WHERE supplier_id=p_supplier_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Supplier API configuration not found' USING errcode='P0002';
  END IF;
  IF v_config.health_probe_claim_token IS DISTINCT FROM p_claim_token
     OR v_config.health_probe_lease_expires_at IS NULL
     OR v_config.health_probe_lease_expires_at<=clock_timestamp() THEN
    RAISE EXCEPTION 'HomsCard health probe claim is stale or expired' USING errcode='40001';
  END IF;

  IF v_config.integration_enabled IS NOT TRUE THEN
    UPDATE private.baran_supplier_api_configs
       SET health_probe_claim_token=NULL,
           health_probe_lease_expires_at=NULL,
           updated_at=now()
     WHERE supplier_id=p_supplier_id;
    RETURN jsonb_build_object('success',true,'recorded',false,'reason','integration_disabled_during_probe');
  END IF;

  v_old_status:=v_config.connection_status;
  SELECT coalesce((
    SELECT b.status='low'
      FROM private.baran_supplier_balance_snapshots b
     WHERE b.supplier_id=p_supplier_id
     ORDER BY b.checked_at DESC LIMIT 1
  ),false) INTO v_low_balance;

  IF p_outcome='healthy' THEN
    v_new_status:='ready';
    v_message:='استجاب API المورد للفحص الصحي المستقل';
    v_severity:='info';
    UPDATE private.baran_supplier_api_configs
       SET connection_status='ready',
           last_health_check_at=clock_timestamp(),
           last_error=CASE WHEN v_low_balance THEN last_error ELSE NULL END,
           health_probe_claim_token=NULL,
           health_probe_lease_expires_at=NULL,
           health_probe_retry_after_until=NULL,
           updated_at=now()
     WHERE supplier_id=p_supplier_id;
  ELSIF p_outcome IN ('upstream_unavailable','upstream_rejected') THEN
    v_new_status:='offline';
    v_message:='فشل فحص اتصال HomsCard المستقل ('||p_error_code||')';
    v_severity:='error';
    UPDATE private.baran_supplier_api_configs
       SET connection_status='offline',
           last_health_check_at=clock_timestamp(),
           last_error=CASE WHEN v_low_balance THEN last_error ELSE left(v_message,500) END,
           health_probe_claim_token=NULL,
           health_probe_lease_expires_at=NULL,
           updated_at=now()
     WHERE supplier_id=p_supplier_id;
  ELSIF p_outcome='rate_limited' THEN
    v_new_status:=v_old_status;
    v_message:='فرض المورد حدّاً مؤقتاً على فحص الصحة (HTTP 429)';
    v_severity:='warning';
    v_retry:=greatest(30,least(coalesce(p_retry_after_seconds,0),3600));
    UPDATE private.baran_supplier_api_configs
       SET health_probe_retry_after_until=clock_timestamp()+make_interval(secs=>v_retry),
           health_probe_claim_token=NULL,
           health_probe_lease_expires_at=NULL,
           updated_at=now()
     WHERE supplier_id=p_supplier_id;
  ELSE
    v_new_status:=v_old_status;
    v_message:='تعذر تنفيذ فحص الصحة بسبب إعداد محلي ('||p_error_code||')';
    v_severity:='warning';
    UPDATE private.baran_supplier_api_configs
       SET health_probe_claim_token=NULL,
           health_probe_lease_expires_at=NULL,
           updated_at=now()
     WHERE supplier_id=p_supplier_id;
  END IF;

  INSERT INTO private.baran_supplier_events(
    supplier_id,event_type,severity,message,details
  ) VALUES (
    p_supplier_id,'health_check',v_severity,left(v_message,500),
    jsonb_build_object(
      'source','scheduled_health_probe',
      'outcome',p_outcome,
      'http_status',p_http_status,
      'error_code',p_error_code,
      'retry_after_seconds',CASE WHEN p_outcome='rate_limited' THEN v_retry ELSE NULL END,
      'connection_status',v_new_status
    )
  );

  IF p_outcome IN ('healthy','upstream_unavailable','upstream_rejected')
     AND v_new_status IS DISTINCT FROM v_old_status
     AND v_new_status IN ('offline','ready') THEN
    INSERT INTO public.baran_notifications(
      recipient_id,audience,kind,title,body,entity_type,entity_id
    )
    SELECT a.user_id,'admin','admin_monitor',
      CASE WHEN v_new_status='offline' THEN 'توقف اتصال المورد' ELSE 'عودة اتصال المورد' END,
      left((SELECT name FROM public.suppliers WHERE id=p_supplier_id)||': '||v_message,500),
      'supplier',p_supplier_id
    FROM public.admin_users a;
  END IF;

  RETURN jsonb_build_object(
    'success',true,'recorded',true,'outcome',p_outcome,
    'connection_status',v_new_status,'previous_status',v_old_status,
    'low_balance_warning_preserved',v_low_balance
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.baran_homscard_health_probe_claim() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.baran_homscard_health_probe_claim() TO service_role;
REVOKE ALL ON FUNCTION public.baran_homscard_health_probe_commit(uuid,text,text,integer,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.baran_homscard_health_probe_commit(uuid,text,text,integer,text,integer) TO service_role;
 THEN
    RETURN false;
  END IF;
  v_epoch:=p_timestamp::bigint;
  IF abs(extract(epoch FROM clock_timestamp())::bigint-v_epoch)>300 THEN
    RETURN false;
  END IF;
  SELECT decrypted_secret INTO v_secret
    FROM vault.decrypted_secrets
   WHERE name='baran_homscard_health_probe_hmac'
   LIMIT 1;
  IF v_secret IS NULL OR length(v_secret)<32 THEN RETURN false; END IF;

  v_expected:=extensions.hmac(
    convert_to(p_timestamp||chr(10)||'POST'||chr(10)||
      '/functions/v1/baran-homscard-health-probe'||chr(10)||p_body,'UTF8'),
    convert_to(v_secret,'UTF8'),'sha256');
  v_actual:=decode(lower(p_signature),'hex');
  FOR v_i IN 0..31 LOOP
    v_diff:=v_diff|(get_byte(v_expected,v_i)#get_byte(v_actual,v_i));
  END LOOP;
  IF v_diff<>0 THEN RETURN false; END IF;

  v_replay_hash:=extensions.digest(
    convert_to(p_timestamp||chr(10)||p_body||chr(10)||lower(p_signature),'UTF8'),'sha256');
  DELETE FROM private.baran_homscard_health_probe_replays
   WHERE expires_at<=clock_timestamp();
  INSERT INTO private.baran_homscard_health_probe_replays(request_hash,expires_at)
  VALUES(v_replay_hash,clock_timestamp()+interval '10 minutes')
  ON CONFLICT(request_hash) DO NOTHING
  RETURNING true INTO v_consumed;
  RETURN coalesce(v_consumed,false);
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'HomsCard health probe signature verification failed closed';
  RETURN false;
END;
$function$;

REVOKE ALL ON FUNCTION public.baran_verify_homscard_health_probe_signature(text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.baran_verify_homscard_health_probe_signature(text,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.baran_homscard_health_probe_claim()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_config record;
  v_token text;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF coalesce(auth.jwt()->>'role','') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role required' USING errcode='42501';
  END IF;

  SELECT c.supplier_id,c.api_base_url,c.health_path,c.auth_secret_name,
         c.auth_header_name,c.auth_prefix,c.integration_enabled,
         c.health_probe_enabled,c.health_probe_retry_after_until,
         c.health_probe_last_attempt_at,c.health_probe_lease_expires_at,
         s.is_active AS supplier_active
    INTO v_config
    FROM private.baran_supplier_api_configs c
    JOIN public.suppliers s ON s.id=c.supplier_id
   WHERE c.adapter_key='homscard'
   ORDER BY c.created_at DESC
   LIMIT 1
   FOR UPDATE OF c;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success',false,'error','supplier_config_missing');
  END IF;
  IF v_config.health_probe_enabled IS NOT TRUE THEN
    RETURN jsonb_build_object('success',true,'claimed',false,'reason','probe_disabled');
  END IF;
  IF v_config.integration_enabled IS NOT TRUE OR v_config.supplier_active IS NOT TRUE THEN
    RETURN jsonb_build_object('success',true,'claimed',false,'reason','supplier_unavailable');
  END IF;
  IF v_config.health_probe_retry_after_until IS NOT NULL
     AND v_config.health_probe_retry_after_until>v_now THEN
    RETURN jsonb_build_object('success',true,'claimed',false,
      'reason','supplier_retry_after','retry_at',v_config.health_probe_retry_after_until);
  END IF;
  IF v_config.health_probe_lease_expires_at IS NOT NULL
     AND v_config.health_probe_lease_expires_at>v_now THEN
    RETURN jsonb_build_object('success',true,'claimed',false,
      'reason','probe_lease_active','retry_at',v_config.health_probe_lease_expires_at);
  END IF;
  IF v_config.health_probe_last_attempt_at IS NOT NULL
     AND v_config.health_probe_last_attempt_at>v_now-interval '5 minutes' THEN
    RETURN jsonb_build_object('success',true,'claimed',false,
      'reason','probe_throttled',
      'retry_at',v_config.health_probe_last_attempt_at+interval '5 minutes');
  END IF;
  IF v_config.api_base_url IS NULL OR v_config.health_path IS NULL
     OR v_config.auth_secret_name IS NULL
     OR v_config.auth_header_name IS NULL THEN
    RETURN jsonb_build_object('success',false,'error','health_probe_configuration_incomplete');
  END IF;

  v_token := encode(extensions.gen_random_bytes(32),'hex');
  UPDATE private.baran_supplier_api_configs
     SET health_probe_last_attempt_at=v_now,
         health_probe_lease_expires_at=v_now+interval '2 minutes',
         health_probe_claim_token=v_token,
         updated_at=now()
   WHERE supplier_id=v_config.supplier_id;

  RETURN jsonb_build_object(
    'success',true,'claimed',true,
    'supplier_id',v_config.supplier_id,
    'claim_token',v_token,
    'api_base_url',v_config.api_base_url,
    'health_path',v_config.health_path,
    'auth_secret_name',v_config.auth_secret_name,
    'auth_header_name',v_config.auth_header_name,
    'auth_prefix',v_config.auth_prefix
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.baran_homscard_health_probe_commit(
  p_supplier_id uuid,
  p_claim_token text,
  p_outcome text,
  p_http_status integer DEFAULT NULL,
  p_error_code text DEFAULT NULL,
  p_retry_after_seconds integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_config private.baran_supplier_api_configs%rowtype;
  v_old_status text;
  v_new_status text;
  v_low_balance boolean := false;
  v_message text;
  v_severity text;
  v_retry integer;
BEGIN
  IF coalesce(auth.jwt()->>'role','') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role required' USING errcode='42501';
  END IF;
  IF p_supplier_id IS NULL OR p_claim_token IS NULL
     OR p_claim_token !~ '^[0-9a-f]{64}$'
     OR p_outcome IS NULL
     OR p_outcome NOT IN ('healthy','upstream_unavailable','upstream_rejected','rate_limited','local_error')
     OR p_retry_after_seconds IS NULL OR p_retry_after_seconds<0 THEN
    RAISE EXCEPTION 'Invalid health probe result' USING errcode='22023';
  END IF;
  IF p_outcome='healthy' AND (p_http_status IS NULL OR p_http_status<200 OR p_http_status>299 OR p_error_code IS NOT NULL) THEN
    RAISE EXCEPTION 'Invalid healthy result' USING errcode='22023';
  END IF;
  IF p_outcome='rate_limited' AND p_http_status IS DISTINCT FROM 429 THEN
    RAISE EXCEPTION 'Rate-limited outcome requires HTTP 429' USING errcode='22023';
  END IF;
  IF p_outcome IN ('upstream_unavailable','upstream_rejected','local_error')
     AND (p_error_code IS NULL OR p_error_code NOT IN (
       'supplier_timeout','supplier_network_error','supplier_http_5xx',
       'supplier_auth_rejected','supplier_profile_rejected',
       'invalid_profile_json','invalid_profile_payload',
       'invalid_health_endpoint','missing_api_token',
       'invalid_auth_configuration','supplier_redirect_rejected',
       'supplier_request_signing_failed'
     )) THEN
    RAISE EXCEPTION 'Unsupported health probe error code' USING errcode='22023';
  END IF;

  SELECT * INTO v_config
    FROM private.baran_supplier_api_configs
   WHERE supplier_id=p_supplier_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Supplier API configuration not found' USING errcode='P0002';
  END IF;
  IF v_config.health_probe_claim_token IS DISTINCT FROM p_claim_token
     OR v_config.health_probe_lease_expires_at IS NULL
     OR v_config.health_probe_lease_expires_at<=clock_timestamp() THEN
    RAISE EXCEPTION 'HomsCard health probe claim is stale or expired' USING errcode='40001';
  END IF;

  IF v_config.integration_enabled IS NOT TRUE THEN
    UPDATE private.baran_supplier_api_configs
       SET health_probe_claim_token=NULL,
           health_probe_lease_expires_at=NULL,
           updated_at=now()
     WHERE supplier_id=p_supplier_id;
    RETURN jsonb_build_object('success',true,'recorded',false,'reason','integration_disabled_during_probe');
  END IF;

  v_old_status:=v_config.connection_status;
  SELECT coalesce((
    SELECT b.status='low'
      FROM private.baran_supplier_balance_snapshots b
     WHERE b.supplier_id=p_supplier_id
     ORDER BY b.checked_at DESC LIMIT 1
  ),false) INTO v_low_balance;

  IF p_outcome='healthy' THEN
    v_new_status:='ready';
    v_message:='استجاب API المورد للفحص الصحي المستقل';
    v_severity:='info';
    UPDATE private.baran_supplier_api_configs
       SET connection_status='ready',
           last_health_check_at=clock_timestamp(),
           last_error=CASE WHEN v_low_balance THEN last_error ELSE NULL END,
           health_probe_claim_token=NULL,
           health_probe_lease_expires_at=NULL,
           health_probe_retry_after_until=NULL,
           updated_at=now()
     WHERE supplier_id=p_supplier_id;
  ELSIF p_outcome IN ('upstream_unavailable','upstream_rejected') THEN
    v_new_status:='offline';
    v_message:='فشل فحص اتصال HomsCard المستقل ('||p_error_code||')';
    v_severity:='error';
    UPDATE private.baran_supplier_api_configs
       SET connection_status='offline',
           last_health_check_at=clock_timestamp(),
           last_error=CASE WHEN v_low_balance THEN last_error ELSE left(v_message,500) END,
           health_probe_claim_token=NULL,
           health_probe_lease_expires_at=NULL,
           updated_at=now()
     WHERE supplier_id=p_supplier_id;
  ELSIF p_outcome='rate_limited' THEN
    v_new_status:=v_old_status;
    v_message:='فرض المورد حدّاً مؤقتاً على فحص الصحة (HTTP 429)';
    v_severity:='warning';
    v_retry:=greatest(30,least(coalesce(p_retry_after_seconds,0),3600));
    UPDATE private.baran_supplier_api_configs
       SET health_probe_retry_after_until=clock_timestamp()+make_interval(secs=>v_retry),
           health_probe_claim_token=NULL,
           health_probe_lease_expires_at=NULL,
           updated_at=now()
     WHERE supplier_id=p_supplier_id;
  ELSE
    v_new_status:=v_old_status;
    v_message:='تعذر تنفيذ فحص الصحة بسبب إعداد محلي ('||p_error_code||')';
    v_severity:='warning';
    UPDATE private.baran_supplier_api_configs
       SET health_probe_claim_token=NULL,
           health_probe_lease_expires_at=NULL,
           updated_at=now()
     WHERE supplier_id=p_supplier_id;
  END IF;

  INSERT INTO private.baran_supplier_events(
    supplier_id,event_type,severity,message,details
  ) VALUES (
    p_supplier_id,'health_check',v_severity,left(v_message,500),
    jsonb_build_object(
      'source','scheduled_health_probe',
      'outcome',p_outcome,
      'http_status',p_http_status,
      'error_code',p_error_code,
      'retry_after_seconds',CASE WHEN p_outcome='rate_limited' THEN v_retry ELSE NULL END,
      'connection_status',v_new_status
    )
  );

  IF p_outcome IN ('healthy','upstream_unavailable','upstream_rejected')
     AND v_new_status IS DISTINCT FROM v_old_status
     AND v_new_status IN ('offline','ready') THEN
    INSERT INTO public.baran_notifications(
      recipient_id,audience,kind,title,body,entity_type,entity_id
    )
    SELECT a.user_id,'admin','admin_monitor',
      CASE WHEN v_new_status='offline' THEN 'توقف اتصال المورد' ELSE 'عودة اتصال المورد' END,
      left((SELECT name FROM public.suppliers WHERE id=p_supplier_id)||': '||v_message,500),
      'supplier',p_supplier_id
    FROM public.admin_users a;
  END IF;

  RETURN jsonb_build_object(
    'success',true,'recorded',true,'outcome',p_outcome,
    'connection_status',v_new_status,'previous_status',v_old_status,
    'low_balance_warning_preserved',v_low_balance
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.baran_homscard_health_probe_claim() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.baran_homscard_health_probe_claim() TO service_role;
REVOKE ALL ON FUNCTION public.baran_homscard_health_probe_commit(uuid,text,text,integer,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.baran_homscard_health_probe_commit(uuid,text,text,integer,text,integer) TO service_role;

     OR p_body IS DISTINCT FROM '{"source": "cron"}'
     OR p_signature IS NULL OR length(p_signature)<>64
     OR p_signature !~ '^[0-9a-fA-F]{64}' THEN
    RETURN false;
  END IF;
  v_epoch:=p_timestamp::bigint;
  IF abs(extract(epoch FROM clock_timestamp())::bigint-v_epoch)>300 THEN
    RETURN false;
  END IF;
  SELECT decrypted_secret INTO v_secret
    FROM vault.decrypted_secrets
   WHERE name='baran_homscard_health_probe_hmac'
   LIMIT 1;
  IF v_secret IS NULL OR length(v_secret)<32 THEN RETURN false; END IF;

  v_expected:=extensions.hmac(
    convert_to(p_timestamp||chr(10)||'POST'||chr(10)||
      '/functions/v1/baran-homscard-health-probe'||chr(10)||p_body,'UTF8'),
    convert_to(v_secret,'UTF8'),'sha256');
  v_actual:=decode(lower(p_signature),'hex');
  FOR v_i IN 0..31 LOOP
    v_diff:=v_diff|(get_byte(v_expected,v_i)#get_byte(v_actual,v_i));
  END LOOP;
  IF v_diff<>0 THEN RETURN false; END IF;

  v_replay_hash:=extensions.digest(
    convert_to(p_timestamp||chr(10)||p_body||chr(10)||lower(p_signature),'UTF8'),'sha256');
  DELETE FROM private.baran_homscard_health_probe_replays
   WHERE expires_at<=clock_timestamp();
  INSERT INTO private.baran_homscard_health_probe_replays(request_hash,expires_at)
  VALUES(v_replay_hash,clock_timestamp()+interval '10 minutes')
  ON CONFLICT(request_hash) DO NOTHING
  RETURNING true INTO v_consumed;
  RETURN coalesce(v_consumed,false);
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'HomsCard health probe signature verification failed closed';
  RETURN false;
END;
$function$;

REVOKE ALL ON FUNCTION public.baran_verify_homscard_health_probe_signature(text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.baran_verify_homscard_health_probe_signature(text,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.baran_homscard_health_probe_claim()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_config record;
  v_token text;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF coalesce(auth.jwt()->>'role','') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role required' USING errcode='42501';
  END IF;

  SELECT c.supplier_id,c.api_base_url,c.health_path,c.auth_secret_name,
         c.auth_header_name,c.auth_prefix,c.integration_enabled,
         c.health_probe_enabled,c.health_probe_retry_after_until,
         c.health_probe_last_attempt_at,c.health_probe_lease_expires_at,
         s.is_active AS supplier_active
    INTO v_config
    FROM private.baran_supplier_api_configs c
    JOIN public.suppliers s ON s.id=c.supplier_id
   WHERE c.adapter_key='homscard'
   ORDER BY c.created_at DESC
   LIMIT 1
   FOR UPDATE OF c;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success',false,'error','supplier_config_missing');
  END IF;
  IF v_config.health_probe_enabled IS NOT TRUE THEN
    RETURN jsonb_build_object('success',true,'claimed',false,'reason','probe_disabled');
  END IF;
  IF v_config.integration_enabled IS NOT TRUE OR v_config.supplier_active IS NOT TRUE THEN
    RETURN jsonb_build_object('success',true,'claimed',false,'reason','supplier_unavailable');
  END IF;
  IF v_config.health_probe_retry_after_until IS NOT NULL
     AND v_config.health_probe_retry_after_until>v_now THEN
    RETURN jsonb_build_object('success',true,'claimed',false,
      'reason','supplier_retry_after','retry_at',v_config.health_probe_retry_after_until);
  END IF;
  IF v_config.health_probe_lease_expires_at IS NOT NULL
     AND v_config.health_probe_lease_expires_at>v_now THEN
    RETURN jsonb_build_object('success',true,'claimed',false,
      'reason','probe_lease_active','retry_at',v_config.health_probe_lease_expires_at);
  END IF;
  IF v_config.health_probe_last_attempt_at IS NOT NULL
     AND v_config.health_probe_last_attempt_at>v_now-interval '5 minutes' THEN
    RETURN jsonb_build_object('success',true,'claimed',false,
      'reason','probe_throttled',
      'retry_at',v_config.health_probe_last_attempt_at+interval '5 minutes');
  END IF;
  IF v_config.api_base_url IS NULL OR v_config.health_path IS NULL
     OR v_config.auth_secret_name IS NULL
     OR v_config.auth_header_name IS NULL THEN
    RETURN jsonb_build_object('success',false,'error','health_probe_configuration_incomplete');
  END IF;

  v_token := encode(extensions.gen_random_bytes(32),'hex');
  UPDATE private.baran_supplier_api_configs
     SET health_probe_last_attempt_at=v_now,
         health_probe_lease_expires_at=v_now+interval '2 minutes',
         health_probe_claim_token=v_token,
         updated_at=now()
   WHERE supplier_id=v_config.supplier_id;

  RETURN jsonb_build_object(
    'success',true,'claimed',true,
    'supplier_id',v_config.supplier_id,
    'claim_token',v_token,
    'api_base_url',v_config.api_base_url,
    'health_path',v_config.health_path,
    'auth_secret_name',v_config.auth_secret_name,
    'auth_header_name',v_config.auth_header_name,
    'auth_prefix',v_config.auth_prefix
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.baran_homscard_health_probe_commit(
  p_supplier_id uuid,
  p_claim_token text,
  p_outcome text,
  p_http_status integer DEFAULT NULL,
  p_error_code text DEFAULT NULL,
  p_retry_after_seconds integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_config private.baran_supplier_api_configs%rowtype;
  v_old_status text;
  v_new_status text;
  v_low_balance boolean := false;
  v_message text;
  v_severity text;
  v_retry integer;
BEGIN
  IF coalesce(auth.jwt()->>'role','') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role required' USING errcode='42501';
  END IF;
  IF p_supplier_id IS NULL OR p_claim_token IS NULL
     OR p_claim_token !~ '^[0-9a-f]{64}$'
     OR p_outcome IS NULL
     OR p_outcome NOT IN ('healthy','upstream_unavailable','upstream_rejected','rate_limited','local_error')
     OR p_retry_after_seconds IS NULL OR p_retry_after_seconds<0 THEN
    RAISE EXCEPTION 'Invalid health probe result' USING errcode='22023';
  END IF;
  IF p_outcome='healthy' AND (p_http_status IS NULL OR p_http_status<200 OR p_http_status>299 OR p_error_code IS NOT NULL) THEN
    RAISE EXCEPTION 'Invalid healthy result' USING errcode='22023';
  END IF;
  IF p_outcome='rate_limited' AND p_http_status IS DISTINCT FROM 429 THEN
    RAISE EXCEPTION 'Rate-limited outcome requires HTTP 429' USING errcode='22023';
  END IF;
  IF p_outcome IN ('upstream_unavailable','upstream_rejected','local_error')
     AND (p_error_code IS NULL OR p_error_code NOT IN (
       'supplier_timeout','supplier_network_error','supplier_http_5xx',
       'supplier_auth_rejected','supplier_profile_rejected',
       'invalid_profile_json','invalid_profile_payload',
       'invalid_health_endpoint','missing_api_token',
       'invalid_auth_configuration','supplier_redirect_rejected',
       'supplier_request_signing_failed'
     )) THEN
    RAISE EXCEPTION 'Unsupported health probe error code' USING errcode='22023';
  END IF;

  SELECT * INTO v_config
    FROM private.baran_supplier_api_configs
   WHERE supplier_id=p_supplier_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Supplier API configuration not found' USING errcode='P0002';
  END IF;
  IF v_config.health_probe_claim_token IS DISTINCT FROM p_claim_token
     OR v_config.health_probe_lease_expires_at IS NULL
     OR v_config.health_probe_lease_expires_at<=clock_timestamp() THEN
    RAISE EXCEPTION 'HomsCard health probe claim is stale or expired' USING errcode='40001';
  END IF;

  IF v_config.integration_enabled IS NOT TRUE THEN
    UPDATE private.baran_supplier_api_configs
       SET health_probe_claim_token=NULL,
           health_probe_lease_expires_at=NULL,
           updated_at=now()
     WHERE supplier_id=p_supplier_id;
    RETURN jsonb_build_object('success',true,'recorded',false,'reason','integration_disabled_during_probe');
  END IF;

  v_old_status:=v_config.connection_status;
  SELECT coalesce((
    SELECT b.status='low'
      FROM private.baran_supplier_balance_snapshots b
     WHERE b.supplier_id=p_supplier_id
     ORDER BY b.checked_at DESC LIMIT 1
  ),false) INTO v_low_balance;

  IF p_outcome='healthy' THEN
    v_new_status:='ready';
    v_message:='استجاب API المورد للفحص الصحي المستقل';
    v_severity:='info';
    UPDATE private.baran_supplier_api_configs
       SET connection_status='ready',
           last_health_check_at=clock_timestamp(),
           last_error=CASE WHEN v_low_balance THEN last_error ELSE NULL END,
           health_probe_claim_token=NULL,
           health_probe_lease_expires_at=NULL,
           health_probe_retry_after_until=NULL,
           updated_at=now()
     WHERE supplier_id=p_supplier_id;
  ELSIF p_outcome IN ('upstream_unavailable','upstream_rejected') THEN
    v_new_status:='offline';
    v_message:='فشل فحص اتصال HomsCard المستقل ('||p_error_code||')';
    v_severity:='error';
    UPDATE private.baran_supplier_api_configs
       SET connection_status='offline',
           last_health_check_at=clock_timestamp(),
           last_error=CASE WHEN v_low_balance THEN last_error ELSE left(v_message,500) END,
           health_probe_claim_token=NULL,
           health_probe_lease_expires_at=NULL,
           updated_at=now()
     WHERE supplier_id=p_supplier_id;
  ELSIF p_outcome='rate_limited' THEN
    v_new_status:=v_old_status;
    v_message:='فرض المورد حدّاً مؤقتاً على فحص الصحة (HTTP 429)';
    v_severity:='warning';
    v_retry:=greatest(30,least(coalesce(p_retry_after_seconds,0),3600));
    UPDATE private.baran_supplier_api_configs
       SET health_probe_retry_after_until=clock_timestamp()+make_interval(secs=>v_retry),
           health_probe_claim_token=NULL,
           health_probe_lease_expires_at=NULL,
           updated_at=now()
     WHERE supplier_id=p_supplier_id;
  ELSE
    v_new_status:=v_old_status;
    v_message:='تعذر تنفيذ فحص الصحة بسبب إعداد محلي ('||p_error_code||')';
    v_severity:='warning';
    UPDATE private.baran_supplier_api_configs
       SET health_probe_claim_token=NULL,
           health_probe_lease_expires_at=NULL,
           updated_at=now()
     WHERE supplier_id=p_supplier_id;
  END IF;

  INSERT INTO private.baran_supplier_events(
    supplier_id,event_type,severity,message,details
  ) VALUES (
    p_supplier_id,'health_check',v_severity,left(v_message,500),
    jsonb_build_object(
      'source','scheduled_health_probe',
      'outcome',p_outcome,
      'http_status',p_http_status,
      'error_code',p_error_code,
      'retry_after_seconds',CASE WHEN p_outcome='rate_limited' THEN v_retry ELSE NULL END,
      'connection_status',v_new_status
    )
  );

  IF p_outcome IN ('healthy','upstream_unavailable','upstream_rejected')
     AND v_new_status IS DISTINCT FROM v_old_status
     AND v_new_status IN ('offline','ready') THEN
    INSERT INTO public.baran_notifications(
      recipient_id,audience,kind,title,body,entity_type,entity_id
    )
    SELECT a.user_id,'admin','admin_monitor',
      CASE WHEN v_new_status='offline' THEN 'توقف اتصال المورد' ELSE 'عودة اتصال المورد' END,
      left((SELECT name FROM public.suppliers WHERE id=p_supplier_id)||': '||v_message,500),
      'supplier',p_supplier_id
    FROM public.admin_users a;
  END IF;

  RETURN jsonb_build_object(
    'success',true,'recorded',true,'outcome',p_outcome,
    'connection_status',v_new_status,'previous_status',v_old_status,
    'low_balance_warning_preserved',v_low_balance
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.baran_homscard_health_probe_claim() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.baran_homscard_health_probe_claim() TO service_role;
REVOKE ALL ON FUNCTION public.baran_homscard_health_probe_commit(uuid,text,text,integer,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.baran_homscard_health_probe_commit(uuid,text,text,integer,text,integer) TO service_role;
