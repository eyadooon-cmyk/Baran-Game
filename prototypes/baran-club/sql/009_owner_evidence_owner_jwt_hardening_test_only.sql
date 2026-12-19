-- TEST ENVIRONMENT ONLY: Baran-Restore-Test.
-- Explicit follow-up migration for test projects where the earlier 008 version was already applied.
-- Security hardening: bind RPC execution to the authenticated owner JWT itself.
-- The Edge Function calls this RPC with the verified end-user JWT, not service_role.
CREATE OR REPLACE FUNCTION public.baran_owner_evidence_read_gateway(
  p_actor_id uuid,
  p_case_reference text,
  p_order_id uuid,
  p_request_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_owner CONSTANT uuid := '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid;
  v_claims jsonb;
  v_jwt_role text;
  v_jwt_sub text;
  v_now timestamptz;
  v_window_started_at timestamptz;
  v_request_count integer;
  v_outcome text;
  v_event_count integer := 0;
  v_events jsonb := '[]'::jsonb;
BEGIN
  BEGIN
    v_claims := NULLIF(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb;
  EXCEPTION WHEN OTHERS THEN
    v_claims := NULL;
  END;
  v_jwt_role := COALESCE(
    NULLIF(pg_catalog.current_setting('request.jwt.claim.role', true), ''),
    v_claims ->> 'role'
  );
  v_jwt_sub := COALESCE(
    NULLIF(pg_catalog.current_setting('request.jwt.claim.sub', true), ''),
    v_claims ->> 'sub'
  );

  IF v_jwt_role IS DISTINCT FROM 'authenticated' OR v_jwt_sub IS DISTINCT FROM v_owner::text THEN
    RAISE EXCEPTION 'Verified owner JWT required' USING ERRCODE = '42501';
  END IF;

  IF p_actor_id IS DISTINCT FROM v_owner
     OR p_order_id IS NULL
     OR p_request_id IS NULL
     OR p_case_reference IS NULL
     OR pg_catalog.char_length(pg_catalog.btrim(p_case_reference)) NOT BETWEEN 3 AND 100 THEN
    RAISE EXCEPTION 'Verified owner and bounded order scope required' USING ERRCODE = '22023';
  END IF;

  v_now := pg_catalog.clock_timestamp();
  INSERT INTO private.baran_owner_evidence_rate_state(actor_id, window_started_at, request_count, updated_at)
  VALUES (v_owner, v_now, 0, v_now)
  ON CONFLICT (actor_id) DO NOTHING;

  SELECT window_started_at, request_count
    INTO v_window_started_at, v_request_count
  FROM private.baran_owner_evidence_rate_state
  WHERE actor_id = v_owner
  FOR UPDATE;

  v_now := pg_catalog.clock_timestamp();
  IF v_now >= v_window_started_at + INTERVAL '60 seconds' THEN
    v_window_started_at := v_now;
    v_request_count := 0;
  END IF;

  -- Test-only policy: at most 3 allowed read attempts per rolling 60-second window.
  IF v_request_count >= 3 THEN
    v_outcome := 'rate_limited';
  ELSE
    v_request_count := v_request_count + 1;
    v_outcome := 'failed';
    UPDATE private.baran_owner_evidence_rate_state
       SET window_started_at = v_window_started_at,
           request_count = v_request_count,
           updated_at = v_now
     WHERE actor_id = v_owner;

    BEGIN
      SELECT
        pg_catalog.count(*)::integer,
        COALESCE(
          pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'event_reference', e.id::text,
              'order_reference', e.order_id::text,
              'supplier', e.supplier,
              'attempt_reference', e.supplier_attempt_id::text,
              'request_method', e.request_method,
              'request_path', e.request_path,
              'response_http_status', e.response_http_status,
              'response_content_type', e.response_content_type,
              'credential_key_fingerprint', e.credential_key_fingerprint,
              'request_body_fingerprint', CASE WHEN e.request_body_sha256 IS NULL THEN NULL ELSE 'sha256:' || pg_catalog.encode(e.request_body_sha256, 'hex') END,
              'request_auth_scheme', e.request_auth_scheme,
              'request_hmac_key_fingerprint', e.request_hmac_key_fingerprint,
              'response_signature_status', e.response_signature_status,
              'provider_order_reference', e.provider_order_reference,
              'provider_order_uuid', e.provider_order_uuid::text,
              'provider_event_id', e.provider_event_id,
              'provider_error_code', e.provider_error_code,
              'provider_error_message_redacted', NULL,
              'provider_status', e.provider_status,
              'provider_amount', CASE WHEN e.provider_amount IS NULL THEN NULL ELSE e.provider_amount::text END,
              'provider_currency', e.provider_currency,
              'provider_quantity', e.provider_quantity,
              'provider_created_at', e.provider_created_at,
              'evidence_fingerprint', 'sha256:' || pg_catalog.encode(e.response_sha256, 'hex'),
              'received_at', e.received_at,
              'recorded_at', e.ingested_at,
              'evidence_classification', e.evidence_classification,
              'assurance_note', e.assurance_note
            ) ORDER BY e.ingested_at DESC, e.id DESC
          ),
          '[]'::jsonb
        )
      INTO v_event_count, v_events
      FROM (
        SELECT *
        FROM private.baran_owner_supplier_evidence
        WHERE order_id = p_order_id
        ORDER BY ingested_at DESC, id DESC
        LIMIT 25
      ) e;

      v_outcome := CASE WHEN v_event_count = 0 THEN 'zero_rows' ELSE 'success' END;
    EXCEPTION WHEN OTHERS THEN
      v_event_count := 0;
      v_events := '[]'::jsonb;
      v_outcome := 'failed';
    END;
  END IF;

  INSERT INTO private.baran_owner_evidence_access_audit
    (actor_id, request_id, case_reference, order_id, purpose, result_kind, event_count)
  VALUES
    (v_owner, p_request_id, pg_catalog.btrim(p_case_reference), p_order_id,
     'supplier_recovery_review', v_outcome, v_event_count);

  RETURN pg_catalog.jsonb_build_object(
    'outcome', v_outcome,
    'events', v_events,
    'audit_persisted', true
  );
END
$function$;

-- Replace the earlier service-role-only ACL from migration 003.
REVOKE ALL ON FUNCTION public.baran_owner_evidence_read_gateway(uuid,text,uuid,uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.baran_owner_evidence_read_gateway(uuid,text,uuid,uuid)
  TO authenticated;
