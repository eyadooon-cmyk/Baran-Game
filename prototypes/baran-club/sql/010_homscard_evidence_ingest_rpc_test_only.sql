-- ISOLATED CANDIDATE ONLY. Do not apply to production or Baran-Restore-Test.
-- Requires the existing evidence schema plus supplier_order_uuid on the attempt table.
-- A dedicated NOBYPASSRLS executor keeps ingestion separate from the owner-read gateway.

DO $role$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='baran_homscard_evidence_ingest_exec') THEN
    CREATE ROLE baran_homscard_evidence_ingest_exec NOLOGIN NOBYPASSRLS;
  ELSE
    ALTER ROLE baran_homscard_evidence_ingest_exec NOLOGIN NOBYPASSRLS;
  END IF;
END
$role$;

GRANT USAGE ON SCHEMA private TO baran_homscard_evidence_ingest_exec;
GRANT SELECT (id, order_id, supplier_id, supplier_order_uuid)
  ON private.baran_supplier_order_attempts
  TO baran_homscard_evidence_ingest_exec;
GRANT INSERT (
  order_id, supplier_id, supplier_attempt_id, supplier,
  provider_order_reference, provider_event_id, provider_status,
  provider_amount, provider_currency, provider_quantity, provider_created_at,
  response_sha256, evidence_classification, assurance_note, received_at,
  request_method, request_path, response_http_status, response_content_type,
  credential_key_fingerprint, request_body_sha256, request_auth_scheme,
  request_hmac_key_fingerprint, response_signature_status,
  provider_order_uuid, provider_error_code, provider_error_message_redacted
) ON private.baran_owner_supplier_evidence
  TO baran_homscard_evidence_ingest_exec;
-- PostgreSQL's conflict arbiter may read only the two idempotency-key columns.
GRANT SELECT (supplier_attempt_id, response_sha256)
  ON private.baran_owner_supplier_evidence
  TO baran_homscard_evidence_ingest_exec;

CREATE POLICY baran_homscard_evidence_ingest_attempt_read
  ON private.baran_supplier_order_attempts
  FOR SELECT TO baran_homscard_evidence_ingest_exec
  USING (true);

CREATE POLICY baran_homscard_evidence_ingest_append
  ON private.baran_owner_supplier_evidence
  FOR INSERT TO baran_homscard_evidence_ingest_exec
  WITH CHECK (true);
CREATE POLICY baran_homscard_evidence_ingest_conflict_key_read
  ON private.baran_owner_supplier_evidence
  FOR SELECT TO baran_homscard_evidence_ingest_exec
  USING (true);

-- Temporarily allow the no-login executor to own this narrowly scoped public RPC.
GRANT baran_homscard_evidence_ingest_exec TO postgres;
GRANT CREATE ON SCHEMA private TO baran_homscard_evidence_ingest_exec;
SET ROLE baran_homscard_evidence_ingest_exec;

CREATE FUNCTION private.baran_homscard_evidence_ingest_internal(p_candidate jsonb)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $ingest_fn$
DECLARE
  v_allowed_keys constant text[] := ARRAY[
    'order_id','supplier_id','supplier_attempt_id','supplier',
    'provider_order_reference','provider_event_id','provider_status',
    'provider_amount','provider_currency','provider_quantity','provider_created_at',
    'response_sha256','evidence_classification','assurance_note','received_at',
    'request_method','request_path','response_http_status','response_content_type',
    'credential_key_fingerprint','request_body_sha256','request_auth_scheme',
    'request_hmac_key_fingerprint','response_signature_status',
    'provider_order_uuid','provider_error_code','provider_error_message_redacted'
  ];
  v_order_id uuid;
  v_supplier_id uuid;
  v_attempt_id uuid;
  v_supplier_uuid uuid;
  v_matches integer;
  v_response_hash_text text;
  v_request_hash_text text;
  v_response_hash bytea;
  v_request_hash bytea;
  v_provider_amount numeric;
  v_provider_quantity integer;
  v_inserted integer;
BEGIN
  IF pg_catalog.current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Trusted server role required' USING ERRCODE='42501';
  END IF;

  IF p_candidate IS NULL OR pg_catalog.jsonb_typeof(p_candidate) IS DISTINCT FROM 'object'
     OR NOT (p_candidate ?& v_allowed_keys)
     OR (p_candidate - v_allowed_keys) <> '{}'::jsonb THEN
    RAISE EXCEPTION 'Candidate keys do not match the evidence allowlist' USING ERRCODE='22023';
  END IF;

  -- Reject nulls on all fields that define identity, provenance, or classification.
  IF p_candidate->>'order_id' IS NULL
     OR p_candidate->>'supplier_id' IS NULL
     OR p_candidate->>'supplier_attempt_id' IS NULL
     OR p_candidate->>'provider_order_uuid' IS NULL
     OR p_candidate->>'supplier' IS DISTINCT FROM 'homscard'
     OR p_candidate->>'provider_status' IS NULL
     OR p_candidate->>'provider_status' NOT IN ('cancelled','rejected','pending','unclassified')
     OR p_candidate->>'evidence_classification' IS NULL
     OR p_candidate->>'evidence_classification' NOT IN (
       'homscard_confirmed_rejection','homscard_unclassified_response',
       'homscard_cancelled_response','homscard_pending_response'
     )
     OR p_candidate->>'assurance_note' IS NULL
     OR p_candidate->>'assurance_note' NOT IN (
       'Exact supplier UUID matched a cancelled status; this is evidence only, not an automatic refund command.',
       'Exact supplier UUID matched a pending status; no success or refund is inferred.',
       'HTTP response parsed; documented rejection code allow-listed; no financial action performed.',
       'Error came from a status-check response; it is not definitive rejection evidence.',
       'Missing or unrecognized provider envelope status; requires manual verification.',
       'Provider error was not an allow-listed definitive rejection; requires manual verification.',
       'No exact matching supplier UUID in response; requires manual verification.',
       'Duplicate matching supplier UUID rows; requires manual verification.',
       'Response is outside the failed-supplier recovery evidence classes; no delivery content is retained.',
       'Non-success HTTP status; provider payload is not treated as definitive evidence.',
       'Response content type is not JSON; provider payload is not classified.'
     )
     OR p_candidate->>'received_at' IS NULL
     OR p_candidate->>'request_method' IS NULL
     OR p_candidate->>'request_path' IS NULL
     OR p_candidate->>'request_auth_scheme' IS NULL
     OR p_candidate->>'response_signature_status' IS NULL
     OR p_candidate->>'request_method' NOT IN ('GET','POST')
     OR p_candidate->>'request_path' NOT IN ('/order.php','/check.php')
     OR NOT (
       (p_candidate->>'request_method'='POST' AND p_candidate->>'request_path'='/order.php')
       OR (p_candidate->>'request_method'='GET' AND p_candidate->>'request_path'='/check.php')
     )
     OR p_candidate->>'request_auth_scheme' NOT IN ('hmac-sha256','unknown')
     OR p_candidate->>'response_signature_status' IS DISTINCT FROM 'not_documented' THEN
    RAISE EXCEPTION 'Evidence identity or classification is invalid' USING ERRCODE='22023';
  END IF;

  IF p_candidate->>'credential_key_fingerprint' IS NULL
     OR p_candidate->>'credential_key_fingerprint' !~ '^sha256:[0-9a-f]{64}$'
     OR (p_candidate->>'request_hmac_key_fingerprint' IS NOT NULL
         AND p_candidate->>'request_hmac_key_fingerprint' !~ '^sha256:[0-9a-f]{64}$')
     OR (p_candidate->>'response_content_type' IS NOT NULL
         AND pg_catalog.char_length(p_candidate->>'response_content_type') NOT BETWEEN 1 AND 120)
     OR (p_candidate->>'provider_order_reference' IS NOT NULL
         AND p_candidate->>'provider_order_reference' !~* '^HC-[A-Za-z0-9-]{1,140}
     OR (p_candidate->>'provider_currency' IS NOT NULL
         AND p_candidate->>'provider_currency' IS DISTINCT FROM 'USD')
     OR (p_candidate->>'provider_error_code' IS NOT NULL
         AND p_candidate->>'provider_error_code' NOT IN ('100','103','109','110','112','113','114'))
     OR (p_candidate->>'provider_error_message_redacted' IS NOT NULL
         AND p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
             'Documented HomsCard rejection; original message intentionally omitted.') THEN
    RAISE EXCEPTION 'Evidence metadata is invalid or not safely redacted' USING ERRCODE='22023';
  END IF;

  IF p_candidate->>'response_http_status' IS NULL
     OR (p_candidate->>'response_http_status') !~ '^[1-5][0-9][0-9]$'
     OR pg_catalog.length(p_candidate->>'response_http_status') <> 3 THEN
    RAISE EXCEPTION 'HTTP status is invalid' USING ERRCODE='22023';
  END IF;

  v_response_hash_text := p_candidate->>'response_sha256';
  IF v_response_hash_text IS NULL
     OR pg_catalog.left(v_response_hash_text,2) <> pg_catalog.chr(92)||'x'
     OR pg_catalog.substr(v_response_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Response digest must be exactly 32 bytes' USING ERRCODE='22023';
  END IF;
  v_response_hash := pg_catalog.decode(pg_catalog.substr(v_response_hash_text,3),'hex');

  v_request_hash_text := p_candidate->>'request_body_sha256';
  IF v_request_hash_text IS NOT NULL THEN
    IF pg_catalog.left(v_request_hash_text,2) <> pg_catalog.chr(92)||'x'
       OR pg_catalog.substr(v_request_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'Request digest must be exactly 32 bytes' USING ERRCODE='22023';
    END IF;
    v_request_hash := pg_catalog.decode(pg_catalog.substr(v_request_hash_text,3),'hex');
  END IF;

  IF (p_candidate->>'provider_status'='cancelled'
        AND (p_candidate->>'evidence_classification' <> 'homscard_cancelled_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a cancelled status; this is evidence only, not an automatic refund command.'))
     OR (p_candidate->>'provider_status'='pending'
        AND (p_candidate->>'evidence_classification' <> 'homscard_pending_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a pending status; no success or refund is inferred.'))
     OR (p_candidate->>'provider_status'='rejected'
        AND (p_candidate->>'evidence_classification' <> 'homscard_confirmed_rejection'
             OR p_candidate->>'provider_error_code' IS NULL
             OR p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
                'Documented HomsCard rejection; original message intentionally omitted.'
             OR p_candidate->>'assurance_note' <> 'HTTP response parsed; documented rejection code allow-listed; no financial action performed.'
             OR p_candidate->>'request_method' <> 'POST'
             OR p_candidate->>'request_path' <> '/order.php'))
     OR (p_candidate->>'provider_status'='unclassified'
        AND p_candidate->>'evidence_classification' <> 'homscard_unclassified_response')
     OR (p_candidate->>'provider_status' <> 'rejected'
        AND (p_candidate->>'provider_error_code' IS NOT NULL
             OR p_candidate->>'provider_error_message_redacted' IS NOT NULL)) THEN
    RAISE EXCEPTION 'Provider status and evidence classification do not match' USING ERRCODE='22023';
  END IF;

  v_order_id := (p_candidate->>'order_id')::uuid;
  v_supplier_id := (p_candidate->>'supplier_id')::uuid;
  v_attempt_id := (p_candidate->>'supplier_attempt_id')::uuid;
  v_supplier_uuid := (p_candidate->>'provider_order_uuid')::uuid;

  IF (p_candidate->>'provider_amount') IS NOT NULL THEN
    v_provider_amount := (p_candidate->>'provider_amount')::numeric;
    IF v_provider_amount < 0 OR v_provider_amount > 999999999999.99999999
       OR v_provider_amount <> pg_catalog.trunc(v_provider_amount,8) THEN
      RAISE EXCEPTION 'Provider amount is outside the exact storage range' USING ERRCODE='22023';
    END IF;
  END IF;
  IF (p_candidate->>'provider_quantity') IS NOT NULL THEN
    v_provider_quantity := (p_candidate->>'provider_quantity')::integer;
    IF v_provider_quantity <= 0 THEN
      RAISE EXCEPTION 'Provider quantity must be positive' USING ERRCODE='22023';
    END IF;
  END IF;

  -- Independent final binding: exact attempt ID + order + supplier + supplier UUID.
  SELECT pg_catalog.count(*)::integer INTO v_matches
  FROM private.baran_supplier_order_attempts a
  WHERE a.id = v_attempt_id
    AND a.order_id = v_order_id
    AND a.supplier_id = v_supplier_id
    AND a.supplier_order_uuid = v_supplier_uuid;

  IF v_matches <> 1 THEN
    RAISE EXCEPTION 'No unique exact supplier attempt matches this evidence' USING ERRCODE='23503';
  END IF;

  INSERT INTO private.baran_owner_supplier_evidence (
    order_id,supplier_id,supplier_attempt_id,supplier,
    provider_order_reference,provider_event_id,provider_status,
    provider_amount,provider_currency,provider_quantity,provider_created_at,
    response_sha256,evidence_classification,assurance_note,received_at,
    request_method,request_path,response_http_status,response_content_type,
    credential_key_fingerprint,request_body_sha256,request_auth_scheme,
    request_hmac_key_fingerprint,response_signature_status,
    provider_order_uuid,provider_error_code,provider_error_message_redacted
  ) VALUES (
    v_order_id,v_supplier_id,v_attempt_id,'homscard',
    p_candidate->>'provider_order_reference',p_candidate->>'provider_event_id',
    p_candidate->>'provider_status',v_provider_amount,p_candidate->>'provider_currency',
    v_provider_quantity,(p_candidate->>'provider_created_at')::timestamptz,
    v_response_hash,p_candidate->>'evidence_classification',p_candidate->>'assurance_note',
    (p_candidate->>'received_at')::timestamptz,
    p_candidate->>'request_method',p_candidate->>'request_path',
    (p_candidate->>'response_http_status')::integer,p_candidate->>'response_content_type',
    p_candidate->>'credential_key_fingerprint',v_request_hash,
    p_candidate->>'request_auth_scheme',p_candidate->>'request_hmac_key_fingerprint',
    p_candidate->>'response_signature_status',v_supplier_uuid,
    p_candidate->>'provider_error_code',p_candidate->>'provider_error_message_redacted'
  )
  ON CONFLICT (supplier_attempt_id,response_sha256) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN CASE WHEN v_inserted=1 THEN 'inserted' ELSE 'duplicate' END;
END
$ingest_fn$;

RESET ROLE;
REVOKE CREATE ON SCHEMA private FROM baran_homscard_evidence_ingest_exec;
REVOKE baran_homscard_evidence_ingest_exec FROM postgres;

-- The SECURITY DEFINER implementation remains in the non-exposed private schema.
-- PostgREST sees only this SECURITY INVOKER wrapper in public.
GRANT USAGE ON SCHEMA private TO service_role;
REVOKE ALL ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  TO service_role;

CREATE FUNCTION public.baran_homscard_evidence_ingest(p_candidate jsonb)
RETURNS text
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $wrapper$
  SELECT private.baran_homscard_evidence_ingest_internal(p_candidate)
$wrapper$;

REVOKE ALL ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  TO service_role;)
     OR p_candidate->>'provider_event_id' IS NOT NULL
     OR (p_candidate->>'provider_currency' IS NOT NULL
         AND p_candidate->>'provider_currency' IS DISTINCT FROM 'USD')
     OR (p_candidate->>'provider_error_code' IS NOT NULL
         AND p_candidate->>'provider_error_code' NOT IN ('100','103','109','110','112','113','114'))
     OR (p_candidate->>'provider_error_message_redacted' IS NOT NULL
         AND p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
             'Documented HomsCard rejection; original message intentionally omitted.') THEN
    RAISE EXCEPTION 'Evidence metadata is invalid or not safely redacted' USING ERRCODE='22023';
  END IF;

  IF p_candidate->>'response_http_status' IS NULL
     OR (p_candidate->>'response_http_status') !~ '^[1-5][0-9][0-9]$'
     OR pg_catalog.length(p_candidate->>'response_http_status') <> 3 THEN
    RAISE EXCEPTION 'HTTP status is invalid' USING ERRCODE='22023';
  END IF;

  v_response_hash_text := p_candidate->>'response_sha256';
  IF v_response_hash_text IS NULL
     OR pg_catalog.left(v_response_hash_text,2) <> pg_catalog.chr(92)||'x'
     OR pg_catalog.substr(v_response_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Response digest must be exactly 32 bytes' USING ERRCODE='22023';
  END IF;
  v_response_hash := pg_catalog.decode(pg_catalog.substr(v_response_hash_text,3),'hex');

  v_request_hash_text := p_candidate->>'request_body_sha256';
  IF v_request_hash_text IS NOT NULL THEN
    IF pg_catalog.left(v_request_hash_text,2) <> pg_catalog.chr(92)||'x'
       OR pg_catalog.substr(v_request_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'Request digest must be exactly 32 bytes' USING ERRCODE='22023';
    END IF;
    v_request_hash := pg_catalog.decode(pg_catalog.substr(v_request_hash_text,3),'hex');
  END IF;

  IF (p_candidate->>'provider_status'='cancelled'
        AND (p_candidate->>'evidence_classification' <> 'homscard_cancelled_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a cancelled status; this is evidence only, not an automatic refund command.'))
     OR (p_candidate->>'provider_status'='pending'
        AND (p_candidate->>'evidence_classification' <> 'homscard_pending_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a pending status; no success or refund is inferred.'))
     OR (p_candidate->>'provider_status'='rejected'
        AND (p_candidate->>'evidence_classification' <> 'homscard_confirmed_rejection'
             OR p_candidate->>'provider_error_code' IS NULL
             OR p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
                'Documented HomsCard rejection; original message intentionally omitted.'
             OR p_candidate->>'assurance_note' <> 'HTTP response parsed; documented rejection code allow-listed; no financial action performed.'
             OR p_candidate->>'request_method' <> 'POST'
             OR p_candidate->>'request_path' <> '/order.php'))
     OR (p_candidate->>'provider_status'='unclassified'
        AND p_candidate->>'evidence_classification' <> 'homscard_unclassified_response')
     OR (p_candidate->>'provider_status' <> 'rejected'
        AND (p_candidate->>'provider_error_code' IS NOT NULL
             OR p_candidate->>'provider_error_message_redacted' IS NOT NULL)) THEN
    RAISE EXCEPTION 'Provider status and evidence classification do not match' USING ERRCODE='22023';
  END IF;

  v_order_id := (p_candidate->>'order_id')::uuid;
  v_supplier_id := (p_candidate->>'supplier_id')::uuid;
  v_attempt_id := (p_candidate->>'supplier_attempt_id')::uuid;
  v_supplier_uuid := (p_candidate->>'provider_order_uuid')::uuid;

  IF (p_candidate->>'provider_amount') IS NOT NULL THEN
    v_provider_amount := (p_candidate->>'provider_amount')::numeric;
    IF v_provider_amount < 0 OR v_provider_amount > 999999999999.99999999
       OR v_provider_amount <> pg_catalog.trunc(v_provider_amount,8) THEN
      RAISE EXCEPTION 'Provider amount is outside the exact storage range' USING ERRCODE='22023';
    END IF;
  END IF;
  IF (p_candidate->>'provider_quantity') IS NOT NULL THEN
    v_provider_quantity := (p_candidate->>'provider_quantity')::integer;
    IF v_provider_quantity <= 0 THEN
      RAISE EXCEPTION 'Provider quantity must be positive' USING ERRCODE='22023';
    END IF;
  END IF;

  -- Independent final binding: exact attempt ID + order + supplier + supplier UUID.
  SELECT pg_catalog.count(*)::integer INTO v_matches
  FROM private.baran_supplier_order_attempts a
  WHERE a.id = v_attempt_id
    AND a.order_id = v_order_id
    AND a.supplier_id = v_supplier_id
    AND a.supplier_order_uuid = v_supplier_uuid;

  IF v_matches <> 1 THEN
    RAISE EXCEPTION 'No unique exact supplier attempt matches this evidence' USING ERRCODE='23503';
  END IF;

  INSERT INTO private.baran_owner_supplier_evidence (
    order_id,supplier_id,supplier_attempt_id,supplier,
    provider_order_reference,provider_event_id,provider_status,
    provider_amount,provider_currency,provider_quantity,provider_created_at,
    response_sha256,evidence_classification,assurance_note,received_at,
    request_method,request_path,response_http_status,response_content_type,
    credential_key_fingerprint,request_body_sha256,request_auth_scheme,
    request_hmac_key_fingerprint,response_signature_status,
    provider_order_uuid,provider_error_code,provider_error_message_redacted
  ) VALUES (
    v_order_id,v_supplier_id,v_attempt_id,'homscard',
    p_candidate->>'provider_order_reference',p_candidate->>'provider_event_id',
    p_candidate->>'provider_status',v_provider_amount,p_candidate->>'provider_currency',
    v_provider_quantity,(p_candidate->>'provider_created_at')::timestamptz,
    v_response_hash,p_candidate->>'evidence_classification',p_candidate->>'assurance_note',
    (p_candidate->>'received_at')::timestamptz,
    p_candidate->>'request_method',p_candidate->>'request_path',
    (p_candidate->>'response_http_status')::integer,p_candidate->>'response_content_type',
    p_candidate->>'credential_key_fingerprint',v_request_hash,
    p_candidate->>'request_auth_scheme',p_candidate->>'request_hmac_key_fingerprint',
    p_candidate->>'response_signature_status',v_supplier_uuid,
    p_candidate->>'provider_error_code',p_candidate->>'provider_error_message_redacted'
  )
  ON CONFLICT (supplier_attempt_id,response_sha256) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN CASE WHEN v_inserted=1 THEN 'inserted' ELSE 'duplicate' END;
END
$ingest_fn$;

RESET ROLE;
REVOKE CREATE ON SCHEMA private FROM baran_homscard_evidence_ingest_exec;
REVOKE baran_homscard_evidence_ingest_exec FROM postgres;

-- The SECURITY DEFINER implementation remains in the non-exposed private schema.
-- PostgREST sees only this SECURITY INVOKER wrapper in public.
GRANT USAGE ON SCHEMA private TO service_role;
REVOKE ALL ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  TO service_role;

CREATE FUNCTION public.baran_homscard_evidence_ingest(p_candidate jsonb)
RETURNS text
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $wrapper$
  SELECT private.baran_homscard_evidence_ingest_internal(p_candidate)
$wrapper$;

REVOKE ALL ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  TO service_role;)
     OR p_candidate->>'provider_event_id' IS NOT NULL
     OR (p_candidate->>'provider_currency' IS NOT NULL
         AND p_candidate->>'provider_currency' IS DISTINCT FROM 'USD')
     OR (p_candidate->>'provider_error_code' IS NOT NULL
         AND p_candidate->>'provider_error_code' NOT IN ('100','103','109','110','112','113','114'))
     OR (p_candidate->>'provider_error_message_redacted' IS NOT NULL
         AND p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
             'Documented HomsCard rejection; original message intentionally omitted.') THEN
    RAISE EXCEPTION 'Evidence metadata is invalid or not safely redacted' USING ERRCODE='22023';
  END IF;

  IF p_candidate->>'response_http_status' IS NULL
     OR (p_candidate->>'response_http_status') !~ '^[1-5][0-9][0-9]$'
     OR pg_catalog.length(p_candidate->>'response_http_status') <> 3 THEN
    RAISE EXCEPTION 'HTTP status is invalid' USING ERRCODE='22023';
  END IF;

  v_response_hash_text := p_candidate->>'response_sha256';
  IF v_response_hash_text IS NULL
     OR pg_catalog.left(v_response_hash_text,2) <> pg_catalog.chr(92)||'x'
     OR pg_catalog.substr(v_response_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Response digest must be exactly 32 bytes' USING ERRCODE='22023';
  END IF;
  v_response_hash := pg_catalog.decode(pg_catalog.substr(v_response_hash_text,3),'hex');

  v_request_hash_text := p_candidate->>'request_body_sha256';
  IF v_request_hash_text IS NOT NULL THEN
    IF pg_catalog.left(v_request_hash_text,2) <> pg_catalog.chr(92)||'x'
       OR pg_catalog.substr(v_request_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'Request digest must be exactly 32 bytes' USING ERRCODE='22023';
    END IF;
    v_request_hash := pg_catalog.decode(pg_catalog.substr(v_request_hash_text,3),'hex');
  END IF;

  IF (p_candidate->>'provider_status'='cancelled'
        AND (p_candidate->>'evidence_classification' <> 'homscard_cancelled_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a cancelled status; this is evidence only, not an automatic refund command.'))
     OR (p_candidate->>'provider_status'='pending'
        AND (p_candidate->>'evidence_classification' <> 'homscard_pending_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a pending status; no success or refund is inferred.'))
     OR (p_candidate->>'provider_status'='rejected'
        AND (p_candidate->>'evidence_classification' <> 'homscard_confirmed_rejection'
             OR p_candidate->>'provider_error_code' IS NULL
             OR p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
                'Documented HomsCard rejection; original message intentionally omitted.'
             OR p_candidate->>'assurance_note' <> 'HTTP response parsed; documented rejection code allow-listed; no financial action performed.'
             OR p_candidate->>'request_method' <> 'POST'
             OR p_candidate->>'request_path' <> '/order.php'))
     OR (p_candidate->>'provider_status'='unclassified'
        AND p_candidate->>'evidence_classification' <> 'homscard_unclassified_response')
     OR (p_candidate->>'provider_status' <> 'rejected'
        AND (p_candidate->>'provider_error_code' IS NOT NULL
             OR p_candidate->>'provider_error_message_redacted' IS NOT NULL)) THEN
    RAISE EXCEPTION 'Provider status and evidence classification do not match' USING ERRCODE='22023';
  END IF;

  v_order_id := (p_candidate->>'order_id')::uuid;
  v_supplier_id := (p_candidate->>'supplier_id')::uuid;
  v_attempt_id := (p_candidate->>'supplier_attempt_id')::uuid;
  v_supplier_uuid := (p_candidate->>'provider_order_uuid')::uuid;

  IF (p_candidate->>'provider_amount') IS NOT NULL THEN
    v_provider_amount := (p_candidate->>'provider_amount')::numeric;
    IF v_provider_amount < 0 OR v_provider_amount > 999999999999.99999999
       OR v_provider_amount <> pg_catalog.trunc(v_provider_amount,8) THEN
      RAISE EXCEPTION 'Provider amount is outside the exact storage range' USING ERRCODE='22023';
    END IF;
  END IF;
  IF (p_candidate->>'provider_quantity') IS NOT NULL THEN
    v_provider_quantity := (p_candidate->>'provider_quantity')::integer;
    IF v_provider_quantity <= 0 THEN
      RAISE EXCEPTION 'Provider quantity must be positive' USING ERRCODE='22023';
    END IF;
  END IF;

  -- Independent final binding: exact attempt ID + order + supplier + supplier UUID.
  SELECT pg_catalog.count(*)::integer INTO v_matches
  FROM private.baran_supplier_order_attempts a
  WHERE a.id = v_attempt_id
    AND a.order_id = v_order_id
    AND a.supplier_id = v_supplier_id
    AND a.supplier_order_uuid = v_supplier_uuid;

  IF v_matches <> 1 THEN
    RAISE EXCEPTION 'No unique exact supplier attempt matches this evidence' USING ERRCODE='23503';
  END IF;

  INSERT INTO private.baran_owner_supplier_evidence (
    order_id,supplier_id,supplier_attempt_id,supplier,
    provider_order_reference,provider_event_id,provider_status,
    provider_amount,provider_currency,provider_quantity,provider_created_at,
    response_sha256,evidence_classification,assurance_note,received_at,
    request_method,request_path,response_http_status,response_content_type,
    credential_key_fingerprint,request_body_sha256,request_auth_scheme,
    request_hmac_key_fingerprint,response_signature_status,
    provider_order_uuid,provider_error_code,provider_error_message_redacted
  ) VALUES (
    v_order_id,v_supplier_id,v_attempt_id,'homscard',
    p_candidate->>'provider_order_reference',p_candidate->>'provider_event_id',
    p_candidate->>'provider_status',v_provider_amount,p_candidate->>'provider_currency',
    v_provider_quantity,(p_candidate->>'provider_created_at')::timestamptz,
    v_response_hash,p_candidate->>'evidence_classification',p_candidate->>'assurance_note',
    (p_candidate->>'received_at')::timestamptz,
    p_candidate->>'request_method',p_candidate->>'request_path',
    (p_candidate->>'response_http_status')::integer,p_candidate->>'response_content_type',
    p_candidate->>'credential_key_fingerprint',v_request_hash,
    p_candidate->>'request_auth_scheme',p_candidate->>'request_hmac_key_fingerprint',
    p_candidate->>'response_signature_status',v_supplier_uuid,
    p_candidate->>'provider_error_code',p_candidate->>'provider_error_message_redacted'
  )
  ON CONFLICT (supplier_attempt_id,response_sha256) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN CASE WHEN v_inserted=1 THEN 'inserted' ELSE 'duplicate' END;
END
$ingest_fn$;

RESET ROLE;
REVOKE CREATE ON SCHEMA private FROM baran_homscard_evidence_ingest_exec;
REVOKE baran_homscard_evidence_ingest_exec FROM postgres;

-- The SECURITY DEFINER implementation remains in the non-exposed private schema.
-- PostgREST sees only this SECURITY INVOKER wrapper in public.
GRANT USAGE ON SCHEMA private TO service_role;
REVOKE ALL ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  TO service_role;

CREATE FUNCTION public.baran_homscard_evidence_ingest(p_candidate jsonb)
RETURNS text
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $wrapper$
  SELECT private.baran_homscard_evidence_ingest_internal(p_candidate)
$wrapper$;

REVOKE ALL ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  TO service_role;)
     OR p_candidate->>'provider_event_id' IS NOT NULL
     OR (p_candidate->>'provider_currency' IS NOT NULL
         AND p_candidate->>'provider_currency' IS DISTINCT FROM 'USD')
     OR (p_candidate->>'provider_error_code' IS NOT NULL
         AND p_candidate->>'provider_error_code' NOT IN ('100','103','109','110','112','113','114'))
     OR (p_candidate->>'provider_error_message_redacted' IS NOT NULL
         AND p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
             'Documented HomsCard rejection; original message intentionally omitted.') THEN
    RAISE EXCEPTION 'Evidence metadata is invalid or not safely redacted' USING ERRCODE='22023';
  END IF;

  IF p_candidate->>'response_http_status' IS NULL
     OR (p_candidate->>'response_http_status') !~ '^[1-5][0-9][0-9]$'
     OR pg_catalog.length(p_candidate->>'response_http_status') <> 3 THEN
    RAISE EXCEPTION 'HTTP status is invalid' USING ERRCODE='22023';
  END IF;

  v_response_hash_text := p_candidate->>'response_sha256';
  IF v_response_hash_text IS NULL
     OR pg_catalog.left(v_response_hash_text,2) <> pg_catalog.chr(92)||'x'
     OR pg_catalog.substr(v_response_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Response digest must be exactly 32 bytes' USING ERRCODE='22023';
  END IF;
  v_response_hash := pg_catalog.decode(pg_catalog.substr(v_response_hash_text,3),'hex');

  v_request_hash_text := p_candidate->>'request_body_sha256';
  IF v_request_hash_text IS NOT NULL THEN
    IF pg_catalog.left(v_request_hash_text,2) <> pg_catalog.chr(92)||'x'
       OR pg_catalog.substr(v_request_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'Request digest must be exactly 32 bytes' USING ERRCODE='22023';
    END IF;
    v_request_hash := pg_catalog.decode(pg_catalog.substr(v_request_hash_text,3),'hex');
  END IF;

  IF (p_candidate->>'provider_status'='cancelled'
        AND (p_candidate->>'evidence_classification' <> 'homscard_cancelled_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a cancelled status; this is evidence only, not an automatic refund command.'))
     OR (p_candidate->>'provider_status'='pending'
        AND (p_candidate->>'evidence_classification' <> 'homscard_pending_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a pending status; no success or refund is inferred.'))
     OR (p_candidate->>'provider_status'='rejected'
        AND (p_candidate->>'evidence_classification' <> 'homscard_confirmed_rejection'
             OR p_candidate->>'provider_error_code' IS NULL
             OR p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
                'Documented HomsCard rejection; original message intentionally omitted.'
             OR p_candidate->>'assurance_note' <> 'HTTP response parsed; documented rejection code allow-listed; no financial action performed.'
             OR p_candidate->>'request_method' <> 'POST'
             OR p_candidate->>'request_path' <> '/order.php'))
     OR (p_candidate->>'provider_status'='unclassified'
        AND p_candidate->>'evidence_classification' <> 'homscard_unclassified_response')
     OR (p_candidate->>'provider_status' <> 'rejected'
        AND (p_candidate->>'provider_error_code' IS NOT NULL
             OR p_candidate->>'provider_error_message_redacted' IS NOT NULL)) THEN
    RAISE EXCEPTION 'Provider status and evidence classification do not match' USING ERRCODE='22023';
  END IF;

  v_order_id := (p_candidate->>'order_id')::uuid;
  v_supplier_id := (p_candidate->>'supplier_id')::uuid;
  v_attempt_id := (p_candidate->>'supplier_attempt_id')::uuid;
  v_supplier_uuid := (p_candidate->>'provider_order_uuid')::uuid;

  IF (p_candidate->>'provider_amount') IS NOT NULL THEN
    v_provider_amount := (p_candidate->>'provider_amount')::numeric;
    IF v_provider_amount < 0 OR v_provider_amount > 999999999999.99999999
       OR v_provider_amount <> pg_catalog.trunc(v_provider_amount,8) THEN
      RAISE EXCEPTION 'Provider amount is outside the exact storage range' USING ERRCODE='22023';
    END IF;
  END IF;
  IF (p_candidate->>'provider_quantity') IS NOT NULL THEN
    v_provider_quantity := (p_candidate->>'provider_quantity')::integer;
    IF v_provider_quantity <= 0 THEN
      RAISE EXCEPTION 'Provider quantity must be positive' USING ERRCODE='22023';
    END IF;
  END IF;

  -- Independent final binding: exact attempt ID + order + supplier + supplier UUID.
  SELECT pg_catalog.count(*)::integer INTO v_matches
  FROM private.baran_supplier_order_attempts a
  WHERE a.id = v_attempt_id
    AND a.order_id = v_order_id
    AND a.supplier_id = v_supplier_id
    AND a.supplier_order_uuid = v_supplier_uuid;

  IF v_matches <> 1 THEN
    RAISE EXCEPTION 'No unique exact supplier attempt matches this evidence' USING ERRCODE='23503';
  END IF;

  INSERT INTO private.baran_owner_supplier_evidence (
    order_id,supplier_id,supplier_attempt_id,supplier,
    provider_order_reference,provider_event_id,provider_status,
    provider_amount,provider_currency,provider_quantity,provider_created_at,
    response_sha256,evidence_classification,assurance_note,received_at,
    request_method,request_path,response_http_status,response_content_type,
    credential_key_fingerprint,request_body_sha256,request_auth_scheme,
    request_hmac_key_fingerprint,response_signature_status,
    provider_order_uuid,provider_error_code,provider_error_message_redacted
  ) VALUES (
    v_order_id,v_supplier_id,v_attempt_id,'homscard',
    p_candidate->>'provider_order_reference',p_candidate->>'provider_event_id',
    p_candidate->>'provider_status',v_provider_amount,p_candidate->>'provider_currency',
    v_provider_quantity,(p_candidate->>'provider_created_at')::timestamptz,
    v_response_hash,p_candidate->>'evidence_classification',p_candidate->>'assurance_note',
    (p_candidate->>'received_at')::timestamptz,
    p_candidate->>'request_method',p_candidate->>'request_path',
    (p_candidate->>'response_http_status')::integer,p_candidate->>'response_content_type',
    p_candidate->>'credential_key_fingerprint',v_request_hash,
    p_candidate->>'request_auth_scheme',p_candidate->>'request_hmac_key_fingerprint',
    p_candidate->>'response_signature_status',v_supplier_uuid,
    p_candidate->>'provider_error_code',p_candidate->>'provider_error_message_redacted'
  )
  ON CONFLICT (supplier_attempt_id,response_sha256) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN CASE WHEN v_inserted=1 THEN 'inserted' ELSE 'duplicate' END;
END
$ingest_fn$;

RESET ROLE;
REVOKE CREATE ON SCHEMA private FROM baran_homscard_evidence_ingest_exec;
REVOKE baran_homscard_evidence_ingest_exec FROM postgres;

-- The SECURITY DEFINER implementation remains in the non-exposed private schema.
-- PostgREST sees only this SECURITY INVOKER wrapper in public.
GRANT USAGE ON SCHEMA private TO service_role;
REVOKE ALL ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  TO service_role;

CREATE FUNCTION public.baran_homscard_evidence_ingest(p_candidate jsonb)
RETURNS text
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $wrapper$
  SELECT private.baran_homscard_evidence_ingest_internal(p_candidate)
$wrapper$;

REVOKE ALL ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  TO service_role;)
     OR p_candidate->>'provider_event_id' IS NOT NULL
     OR (p_candidate->>'provider_currency' IS NOT NULL
         AND p_candidate->>'provider_currency' IS DISTINCT FROM 'USD')
     OR (p_candidate->>'provider_error_code' IS NOT NULL
         AND p_candidate->>'provider_error_code' NOT IN ('100','103','109','110','112','113','114'))
     OR (p_candidate->>'provider_error_message_redacted' IS NOT NULL
         AND p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
             'Documented HomsCard rejection; original message intentionally omitted.') THEN
    RAISE EXCEPTION 'Evidence metadata is invalid or not safely redacted' USING ERRCODE='22023';
  END IF;

  IF p_candidate->>'response_http_status' IS NULL
     OR (p_candidate->>'response_http_status') !~ '^[1-5][0-9][0-9]$'
     OR pg_catalog.length(p_candidate->>'response_http_status') <> 3 THEN
    RAISE EXCEPTION 'HTTP status is invalid' USING ERRCODE='22023';
  END IF;

  v_response_hash_text := p_candidate->>'response_sha256';
  IF v_response_hash_text IS NULL
     OR pg_catalog.left(v_response_hash_text,2) <> pg_catalog.chr(92)||'x'
     OR pg_catalog.substr(v_response_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Response digest must be exactly 32 bytes' USING ERRCODE='22023';
  END IF;
  v_response_hash := pg_catalog.decode(pg_catalog.substr(v_response_hash_text,3),'hex');

  v_request_hash_text := p_candidate->>'request_body_sha256';
  IF v_request_hash_text IS NOT NULL THEN
    IF pg_catalog.left(v_request_hash_text,2) <> pg_catalog.chr(92)||'x'
       OR pg_catalog.substr(v_request_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'Request digest must be exactly 32 bytes' USING ERRCODE='22023';
    END IF;
    v_request_hash := pg_catalog.decode(pg_catalog.substr(v_request_hash_text,3),'hex');
  END IF;

  IF (p_candidate->>'provider_status'='cancelled'
        AND (p_candidate->>'evidence_classification' <> 'homscard_cancelled_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a cancelled status; this is evidence only, not an automatic refund command.'))
     OR (p_candidate->>'provider_status'='pending'
        AND (p_candidate->>'evidence_classification' <> 'homscard_pending_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a pending status; no success or refund is inferred.'))
     OR (p_candidate->>'provider_status'='rejected'
        AND (p_candidate->>'evidence_classification' <> 'homscard_confirmed_rejection'
             OR p_candidate->>'provider_error_code' IS NULL
             OR p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
                'Documented HomsCard rejection; original message intentionally omitted.'
             OR p_candidate->>'assurance_note' <> 'HTTP response parsed; documented rejection code allow-listed; no financial action performed.'
             OR p_candidate->>'request_method' <> 'POST'
             OR p_candidate->>'request_path' <> '/order.php'))
     OR (p_candidate->>'provider_status'='unclassified'
        AND p_candidate->>'evidence_classification' <> 'homscard_unclassified_response')
     OR (p_candidate->>'provider_status' <> 'rejected'
        AND (p_candidate->>'provider_error_code' IS NOT NULL
             OR p_candidate->>'provider_error_message_redacted' IS NOT NULL)) THEN
    RAISE EXCEPTION 'Provider status and evidence classification do not match' USING ERRCODE='22023';
  END IF;

  v_order_id := (p_candidate->>'order_id')::uuid;
  v_supplier_id := (p_candidate->>'supplier_id')::uuid;
  v_attempt_id := (p_candidate->>'supplier_attempt_id')::uuid;
  v_supplier_uuid := (p_candidate->>'provider_order_uuid')::uuid;

  IF (p_candidate->>'provider_amount') IS NOT NULL THEN
    v_provider_amount := (p_candidate->>'provider_amount')::numeric;
    IF v_provider_amount < 0 OR v_provider_amount > 999999999999.99999999
       OR v_provider_amount <> pg_catalog.trunc(v_provider_amount,8) THEN
      RAISE EXCEPTION 'Provider amount is outside the exact storage range' USING ERRCODE='22023';
    END IF;
  END IF;
  IF (p_candidate->>'provider_quantity') IS NOT NULL THEN
    v_provider_quantity := (p_candidate->>'provider_quantity')::integer;
    IF v_provider_quantity <= 0 THEN
      RAISE EXCEPTION 'Provider quantity must be positive' USING ERRCODE='22023';
    END IF;
  END IF;

  -- Independent final binding: exact attempt ID + order + supplier + supplier UUID.
  SELECT pg_catalog.count(*)::integer INTO v_matches
  FROM private.baran_supplier_order_attempts a
  WHERE a.id = v_attempt_id
    AND a.order_id = v_order_id
    AND a.supplier_id = v_supplier_id
    AND a.supplier_order_uuid = v_supplier_uuid;

  IF v_matches <> 1 THEN
    RAISE EXCEPTION 'No unique exact supplier attempt matches this evidence' USING ERRCODE='23503';
  END IF;

  INSERT INTO private.baran_owner_supplier_evidence (
    order_id,supplier_id,supplier_attempt_id,supplier,
    provider_order_reference,provider_event_id,provider_status,
    provider_amount,provider_currency,provider_quantity,provider_created_at,
    response_sha256,evidence_classification,assurance_note,received_at,
    request_method,request_path,response_http_status,response_content_type,
    credential_key_fingerprint,request_body_sha256,request_auth_scheme,
    request_hmac_key_fingerprint,response_signature_status,
    provider_order_uuid,provider_error_code,provider_error_message_redacted
  ) VALUES (
    v_order_id,v_supplier_id,v_attempt_id,'homscard',
    p_candidate->>'provider_order_reference',p_candidate->>'provider_event_id',
    p_candidate->>'provider_status',v_provider_amount,p_candidate->>'provider_currency',
    v_provider_quantity,(p_candidate->>'provider_created_at')::timestamptz,
    v_response_hash,p_candidate->>'evidence_classification',p_candidate->>'assurance_note',
    (p_candidate->>'received_at')::timestamptz,
    p_candidate->>'request_method',p_candidate->>'request_path',
    (p_candidate->>'response_http_status')::integer,p_candidate->>'response_content_type',
    p_candidate->>'credential_key_fingerprint',v_request_hash,
    p_candidate->>'request_auth_scheme',p_candidate->>'request_hmac_key_fingerprint',
    p_candidate->>'response_signature_status',v_supplier_uuid,
    p_candidate->>'provider_error_code',p_candidate->>'provider_error_message_redacted'
  )
  ON CONFLICT (supplier_attempt_id,response_sha256) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN CASE WHEN v_inserted=1 THEN 'inserted' ELSE 'duplicate' END;
END
$ingest_fn$;

RESET ROLE;
REVOKE CREATE ON SCHEMA private FROM baran_homscard_evidence_ingest_exec;
REVOKE baran_homscard_evidence_ingest_exec FROM postgres;

-- The SECURITY DEFINER implementation remains in the non-exposed private schema.
-- PostgREST sees only this SECURITY INVOKER wrapper in public.
GRANT USAGE ON SCHEMA private TO service_role;
REVOKE ALL ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  TO service_role;

CREATE FUNCTION public.baran_homscard_evidence_ingest(p_candidate jsonb)
RETURNS text
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $wrapper$
  SELECT private.baran_homscard_evidence_ingest_internal(p_candidate)
$wrapper$;

REVOKE ALL ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  TO service_role;)
     OR p_candidate->>'provider_event_id' IS NOT NULL
     OR (p_candidate->>'provider_currency' IS NOT NULL
         AND p_candidate->>'provider_currency' IS DISTINCT FROM 'USD')
     OR (p_candidate->>'provider_error_code' IS NOT NULL
         AND p_candidate->>'provider_error_code' NOT IN ('100','103','109','110','112','113','114'))
     OR (p_candidate->>'provider_error_message_redacted' IS NOT NULL
         AND p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
             'Documented HomsCard rejection; original message intentionally omitted.') THEN
    RAISE EXCEPTION 'Evidence metadata is invalid or not safely redacted' USING ERRCODE='22023';
  END IF;

  IF p_candidate->>'response_http_status' IS NULL
     OR (p_candidate->>'response_http_status') !~ '^[1-5][0-9][0-9]$'
     OR pg_catalog.length(p_candidate->>'response_http_status') <> 3 THEN
    RAISE EXCEPTION 'HTTP status is invalid' USING ERRCODE='22023';
  END IF;

  v_response_hash_text := p_candidate->>'response_sha256';
  IF v_response_hash_text IS NULL
     OR pg_catalog.left(v_response_hash_text,2) <> pg_catalog.chr(92)||'x'
     OR pg_catalog.substr(v_response_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Response digest must be exactly 32 bytes' USING ERRCODE='22023';
  END IF;
  v_response_hash := pg_catalog.decode(pg_catalog.substr(v_response_hash_text,3),'hex');

  v_request_hash_text := p_candidate->>'request_body_sha256';
  IF v_request_hash_text IS NOT NULL THEN
    IF pg_catalog.left(v_request_hash_text,2) <> pg_catalog.chr(92)||'x'
       OR pg_catalog.substr(v_request_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'Request digest must be exactly 32 bytes' USING ERRCODE='22023';
    END IF;
    v_request_hash := pg_catalog.decode(pg_catalog.substr(v_request_hash_text,3),'hex');
  END IF;

  IF (p_candidate->>'provider_status'='cancelled'
        AND (p_candidate->>'evidence_classification' <> 'homscard_cancelled_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a cancelled status; this is evidence only, not an automatic refund command.'))
     OR (p_candidate->>'provider_status'='pending'
        AND (p_candidate->>'evidence_classification' <> 'homscard_pending_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a pending status; no success or refund is inferred.'))
     OR (p_candidate->>'provider_status'='rejected'
        AND (p_candidate->>'evidence_classification' <> 'homscard_confirmed_rejection'
             OR p_candidate->>'provider_error_code' IS NULL
             OR p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
                'Documented HomsCard rejection; original message intentionally omitted.'
             OR p_candidate->>'assurance_note' <> 'HTTP response parsed; documented rejection code allow-listed; no financial action performed.'
             OR p_candidate->>'request_method' <> 'POST'
             OR p_candidate->>'request_path' <> '/order.php'))
     OR (p_candidate->>'provider_status'='unclassified'
        AND p_candidate->>'evidence_classification' <> 'homscard_unclassified_response')
     OR (p_candidate->>'provider_status' <> 'rejected'
        AND (p_candidate->>'provider_error_code' IS NOT NULL
             OR p_candidate->>'provider_error_message_redacted' IS NOT NULL)) THEN
    RAISE EXCEPTION 'Provider status and evidence classification do not match' USING ERRCODE='22023';
  END IF;

  v_order_id := (p_candidate->>'order_id')::uuid;
  v_supplier_id := (p_candidate->>'supplier_id')::uuid;
  v_attempt_id := (p_candidate->>'supplier_attempt_id')::uuid;
  v_supplier_uuid := (p_candidate->>'provider_order_uuid')::uuid;

  IF (p_candidate->>'provider_amount') IS NOT NULL THEN
    v_provider_amount := (p_candidate->>'provider_amount')::numeric;
    IF v_provider_amount < 0 OR v_provider_amount > 999999999999.99999999
       OR v_provider_amount <> pg_catalog.trunc(v_provider_amount,8) THEN
      RAISE EXCEPTION 'Provider amount is outside the exact storage range' USING ERRCODE='22023';
    END IF;
  END IF;
  IF (p_candidate->>'provider_quantity') IS NOT NULL THEN
    v_provider_quantity := (p_candidate->>'provider_quantity')::integer;
    IF v_provider_quantity <= 0 THEN
      RAISE EXCEPTION 'Provider quantity must be positive' USING ERRCODE='22023';
    END IF;
  END IF;

  -- Independent final binding: exact attempt ID + order + supplier + supplier UUID.
  SELECT pg_catalog.count(*)::integer INTO v_matches
  FROM private.baran_supplier_order_attempts a
  WHERE a.id = v_attempt_id
    AND a.order_id = v_order_id
    AND a.supplier_id = v_supplier_id
    AND a.supplier_order_uuid = v_supplier_uuid;

  IF v_matches <> 1 THEN
    RAISE EXCEPTION 'No unique exact supplier attempt matches this evidence' USING ERRCODE='23503';
  END IF;

  INSERT INTO private.baran_owner_supplier_evidence (
    order_id,supplier_id,supplier_attempt_id,supplier,
    provider_order_reference,provider_event_id,provider_status,
    provider_amount,provider_currency,provider_quantity,provider_created_at,
    response_sha256,evidence_classification,assurance_note,received_at,
    request_method,request_path,response_http_status,response_content_type,
    credential_key_fingerprint,request_body_sha256,request_auth_scheme,
    request_hmac_key_fingerprint,response_signature_status,
    provider_order_uuid,provider_error_code,provider_error_message_redacted
  ) VALUES (
    v_order_id,v_supplier_id,v_attempt_id,'homscard',
    p_candidate->>'provider_order_reference',p_candidate->>'provider_event_id',
    p_candidate->>'provider_status',v_provider_amount,p_candidate->>'provider_currency',
    v_provider_quantity,(p_candidate->>'provider_created_at')::timestamptz,
    v_response_hash,p_candidate->>'evidence_classification',p_candidate->>'assurance_note',
    (p_candidate->>'received_at')::timestamptz,
    p_candidate->>'request_method',p_candidate->>'request_path',
    (p_candidate->>'response_http_status')::integer,p_candidate->>'response_content_type',
    p_candidate->>'credential_key_fingerprint',v_request_hash,
    p_candidate->>'request_auth_scheme',p_candidate->>'request_hmac_key_fingerprint',
    p_candidate->>'response_signature_status',v_supplier_uuid,
    p_candidate->>'provider_error_code',p_candidate->>'provider_error_message_redacted'
  )
  ON CONFLICT (supplier_attempt_id,response_sha256) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN CASE WHEN v_inserted=1 THEN 'inserted' ELSE 'duplicate' END;
END
$ingest_fn$;

RESET ROLE;
REVOKE CREATE ON SCHEMA private FROM baran_homscard_evidence_ingest_exec;
REVOKE baran_homscard_evidence_ingest_exec FROM postgres;

-- The SECURITY DEFINER implementation remains in the non-exposed private schema.
-- PostgREST sees only this SECURITY INVOKER wrapper in public.
GRANT USAGE ON SCHEMA private TO service_role;
REVOKE ALL ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  TO service_role;

CREATE FUNCTION public.baran_homscard_evidence_ingest(p_candidate jsonb)
RETURNS text
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $wrapper$
  SELECT private.baran_homscard_evidence_ingest_internal(p_candidate)
$wrapper$;

REVOKE ALL ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  TO service_role;)
     OR p_candidate->>'provider_event_id' IS NOT NULL
     OR (p_candidate->>'provider_currency' IS NOT NULL
         AND p_candidate->>'provider_currency' IS DISTINCT FROM 'USD')
     OR (p_candidate->>'provider_error_code' IS NOT NULL
         AND p_candidate->>'provider_error_code' NOT IN ('100','103','109','110','112','113','114'))
     OR (p_candidate->>'provider_error_message_redacted' IS NOT NULL
         AND p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
             'Documented HomsCard rejection; original message intentionally omitted.') THEN
    RAISE EXCEPTION 'Evidence metadata is invalid or not safely redacted' USING ERRCODE='22023';
  END IF;

  IF p_candidate->>'response_http_status' IS NULL
     OR (p_candidate->>'response_http_status') !~ '^[1-5][0-9][0-9]$'
     OR pg_catalog.length(p_candidate->>'response_http_status') <> 3 THEN
    RAISE EXCEPTION 'HTTP status is invalid' USING ERRCODE='22023';
  END IF;

  v_response_hash_text := p_candidate->>'response_sha256';
  IF v_response_hash_text IS NULL
     OR pg_catalog.left(v_response_hash_text,2) <> pg_catalog.chr(92)||'x'
     OR pg_catalog.substr(v_response_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Response digest must be exactly 32 bytes' USING ERRCODE='22023';
  END IF;
  v_response_hash := pg_catalog.decode(pg_catalog.substr(v_response_hash_text,3),'hex');

  v_request_hash_text := p_candidate->>'request_body_sha256';
  IF v_request_hash_text IS NOT NULL THEN
    IF pg_catalog.left(v_request_hash_text,2) <> pg_catalog.chr(92)||'x'
       OR pg_catalog.substr(v_request_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'Request digest must be exactly 32 bytes' USING ERRCODE='22023';
    END IF;
    v_request_hash := pg_catalog.decode(pg_catalog.substr(v_request_hash_text,3),'hex');
  END IF;

  IF (p_candidate->>'provider_status'='cancelled'
        AND (p_candidate->>'evidence_classification' <> 'homscard_cancelled_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a cancelled status; this is evidence only, not an automatic refund command.'))
     OR (p_candidate->>'provider_status'='pending'
        AND (p_candidate->>'evidence_classification' <> 'homscard_pending_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a pending status; no success or refund is inferred.'))
     OR (p_candidate->>'provider_status'='rejected'
        AND (p_candidate->>'evidence_classification' <> 'homscard_confirmed_rejection'
             OR p_candidate->>'provider_error_code' IS NULL
             OR p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
                'Documented HomsCard rejection; original message intentionally omitted.'
             OR p_candidate->>'assurance_note' <> 'HTTP response parsed; documented rejection code allow-listed; no financial action performed.'
             OR p_candidate->>'request_method' <> 'POST'
             OR p_candidate->>'request_path' <> '/order.php'))
     OR (p_candidate->>'provider_status'='unclassified'
        AND p_candidate->>'evidence_classification' <> 'homscard_unclassified_response')
     OR (p_candidate->>'provider_status' <> 'rejected'
        AND (p_candidate->>'provider_error_code' IS NOT NULL
             OR p_candidate->>'provider_error_message_redacted' IS NOT NULL)) THEN
    RAISE EXCEPTION 'Provider status and evidence classification do not match' USING ERRCODE='22023';
  END IF;

  v_order_id := (p_candidate->>'order_id')::uuid;
  v_supplier_id := (p_candidate->>'supplier_id')::uuid;
  v_attempt_id := (p_candidate->>'supplier_attempt_id')::uuid;
  v_supplier_uuid := (p_candidate->>'provider_order_uuid')::uuid;

  IF (p_candidate->>'provider_amount') IS NOT NULL THEN
    v_provider_amount := (p_candidate->>'provider_amount')::numeric;
    IF v_provider_amount < 0 OR v_provider_amount > 999999999999.99999999
       OR v_provider_amount <> pg_catalog.trunc(v_provider_amount,8) THEN
      RAISE EXCEPTION 'Provider amount is outside the exact storage range' USING ERRCODE='22023';
    END IF;
  END IF;
  IF (p_candidate->>'provider_quantity') IS NOT NULL THEN
    v_provider_quantity := (p_candidate->>'provider_quantity')::integer;
    IF v_provider_quantity <= 0 THEN
      RAISE EXCEPTION 'Provider quantity must be positive' USING ERRCODE='22023';
    END IF;
  END IF;

  -- Independent final binding: exact attempt ID + order + supplier + supplier UUID.
  SELECT pg_catalog.count(*)::integer INTO v_matches
  FROM private.baran_supplier_order_attempts a
  WHERE a.id = v_attempt_id
    AND a.order_id = v_order_id
    AND a.supplier_id = v_supplier_id
    AND a.supplier_order_uuid = v_supplier_uuid;

  IF v_matches <> 1 THEN
    RAISE EXCEPTION 'No unique exact supplier attempt matches this evidence' USING ERRCODE='23503';
  END IF;

  INSERT INTO private.baran_owner_supplier_evidence (
    order_id,supplier_id,supplier_attempt_id,supplier,
    provider_order_reference,provider_event_id,provider_status,
    provider_amount,provider_currency,provider_quantity,provider_created_at,
    response_sha256,evidence_classification,assurance_note,received_at,
    request_method,request_path,response_http_status,response_content_type,
    credential_key_fingerprint,request_body_sha256,request_auth_scheme,
    request_hmac_key_fingerprint,response_signature_status,
    provider_order_uuid,provider_error_code,provider_error_message_redacted
  ) VALUES (
    v_order_id,v_supplier_id,v_attempt_id,'homscard',
    p_candidate->>'provider_order_reference',p_candidate->>'provider_event_id',
    p_candidate->>'provider_status',v_provider_amount,p_candidate->>'provider_currency',
    v_provider_quantity,(p_candidate->>'provider_created_at')::timestamptz,
    v_response_hash,p_candidate->>'evidence_classification',p_candidate->>'assurance_note',
    (p_candidate->>'received_at')::timestamptz,
    p_candidate->>'request_method',p_candidate->>'request_path',
    (p_candidate->>'response_http_status')::integer,p_candidate->>'response_content_type',
    p_candidate->>'credential_key_fingerprint',v_request_hash,
    p_candidate->>'request_auth_scheme',p_candidate->>'request_hmac_key_fingerprint',
    p_candidate->>'response_signature_status',v_supplier_uuid,
    p_candidate->>'provider_error_code',p_candidate->>'provider_error_message_redacted'
  )
  ON CONFLICT (supplier_attempt_id,response_sha256) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN CASE WHEN v_inserted=1 THEN 'inserted' ELSE 'duplicate' END;
END
$ingest_fn$;

RESET ROLE;
REVOKE CREATE ON SCHEMA private FROM baran_homscard_evidence_ingest_exec;
REVOKE baran_homscard_evidence_ingest_exec FROM postgres;

-- The SECURITY DEFINER implementation remains in the non-exposed private schema.
-- PostgREST sees only this SECURITY INVOKER wrapper in public.
GRANT USAGE ON SCHEMA private TO service_role;
REVOKE ALL ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  TO service_role;

CREATE FUNCTION public.baran_homscard_evidence_ingest(p_candidate jsonb)
RETURNS text
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $wrapper$
  SELECT private.baran_homscard_evidence_ingest_internal(p_candidate)
$wrapper$;

REVOKE ALL ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  TO service_role;)
     OR p_candidate->>'provider_event_id' IS NOT NULL
     OR (p_candidate->>'provider_currency' IS NOT NULL
         AND p_candidate->>'provider_currency' IS DISTINCT FROM 'USD')
     OR (p_candidate->>'provider_error_code' IS NOT NULL
         AND p_candidate->>'provider_error_code' NOT IN ('100','103','109','110','112','113','114'))
     OR (p_candidate->>'provider_error_message_redacted' IS NOT NULL
         AND p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
             'Documented HomsCard rejection; original message intentionally omitted.') THEN
    RAISE EXCEPTION 'Evidence metadata is invalid or not safely redacted' USING ERRCODE='22023';
  END IF;

  IF p_candidate->>'response_http_status' IS NULL
     OR (p_candidate->>'response_http_status') !~ '^[1-5][0-9][0-9]$'
     OR pg_catalog.length(p_candidate->>'response_http_status') <> 3 THEN
    RAISE EXCEPTION 'HTTP status is invalid' USING ERRCODE='22023';
  END IF;

  v_response_hash_text := p_candidate->>'response_sha256';
  IF v_response_hash_text IS NULL
     OR pg_catalog.left(v_response_hash_text,2) <> pg_catalog.chr(92)||'x'
     OR pg_catalog.substr(v_response_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Response digest must be exactly 32 bytes' USING ERRCODE='22023';
  END IF;
  v_response_hash := pg_catalog.decode(pg_catalog.substr(v_response_hash_text,3),'hex');

  v_request_hash_text := p_candidate->>'request_body_sha256';
  IF v_request_hash_text IS NOT NULL THEN
    IF pg_catalog.left(v_request_hash_text,2) <> pg_catalog.chr(92)||'x'
       OR pg_catalog.substr(v_request_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'Request digest must be exactly 32 bytes' USING ERRCODE='22023';
    END IF;
    v_request_hash := pg_catalog.decode(pg_catalog.substr(v_request_hash_text,3),'hex');
  END IF;

  IF (p_candidate->>'provider_status'='cancelled'
        AND (p_candidate->>'evidence_classification' <> 'homscard_cancelled_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a cancelled status; this is evidence only, not an automatic refund command.'))
     OR (p_candidate->>'provider_status'='pending'
        AND (p_candidate->>'evidence_classification' <> 'homscard_pending_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a pending status; no success or refund is inferred.'))
     OR (p_candidate->>'provider_status'='rejected'
        AND (p_candidate->>'evidence_classification' <> 'homscard_confirmed_rejection'
             OR p_candidate->>'provider_error_code' IS NULL
             OR p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
                'Documented HomsCard rejection; original message intentionally omitted.'
             OR p_candidate->>'assurance_note' <> 'HTTP response parsed; documented rejection code allow-listed; no financial action performed.'
             OR p_candidate->>'request_method' <> 'POST'
             OR p_candidate->>'request_path' <> '/order.php'))
     OR (p_candidate->>'provider_status'='unclassified'
        AND p_candidate->>'evidence_classification' <> 'homscard_unclassified_response')
     OR (p_candidate->>'provider_status' <> 'rejected'
        AND (p_candidate->>'provider_error_code' IS NOT NULL
             OR p_candidate->>'provider_error_message_redacted' IS NOT NULL)) THEN
    RAISE EXCEPTION 'Provider status and evidence classification do not match' USING ERRCODE='22023';
  END IF;

  v_order_id := (p_candidate->>'order_id')::uuid;
  v_supplier_id := (p_candidate->>'supplier_id')::uuid;
  v_attempt_id := (p_candidate->>'supplier_attempt_id')::uuid;
  v_supplier_uuid := (p_candidate->>'provider_order_uuid')::uuid;

  IF (p_candidate->>'provider_amount') IS NOT NULL THEN
    v_provider_amount := (p_candidate->>'provider_amount')::numeric;
    IF v_provider_amount < 0 OR v_provider_amount > 999999999999.99999999
       OR v_provider_amount <> pg_catalog.trunc(v_provider_amount,8) THEN
      RAISE EXCEPTION 'Provider amount is outside the exact storage range' USING ERRCODE='22023';
    END IF;
  END IF;
  IF (p_candidate->>'provider_quantity') IS NOT NULL THEN
    v_provider_quantity := (p_candidate->>'provider_quantity')::integer;
    IF v_provider_quantity <= 0 THEN
      RAISE EXCEPTION 'Provider quantity must be positive' USING ERRCODE='22023';
    END IF;
  END IF;

  -- Independent final binding: exact attempt ID + order + supplier + supplier UUID.
  SELECT pg_catalog.count(*)::integer INTO v_matches
  FROM private.baran_supplier_order_attempts a
  WHERE a.id = v_attempt_id
    AND a.order_id = v_order_id
    AND a.supplier_id = v_supplier_id
    AND a.supplier_order_uuid = v_supplier_uuid;

  IF v_matches <> 1 THEN
    RAISE EXCEPTION 'No unique exact supplier attempt matches this evidence' USING ERRCODE='23503';
  END IF;

  INSERT INTO private.baran_owner_supplier_evidence (
    order_id,supplier_id,supplier_attempt_id,supplier,
    provider_order_reference,provider_event_id,provider_status,
    provider_amount,provider_currency,provider_quantity,provider_created_at,
    response_sha256,evidence_classification,assurance_note,received_at,
    request_method,request_path,response_http_status,response_content_type,
    credential_key_fingerprint,request_body_sha256,request_auth_scheme,
    request_hmac_key_fingerprint,response_signature_status,
    provider_order_uuid,provider_error_code,provider_error_message_redacted
  ) VALUES (
    v_order_id,v_supplier_id,v_attempt_id,'homscard',
    p_candidate->>'provider_order_reference',p_candidate->>'provider_event_id',
    p_candidate->>'provider_status',v_provider_amount,p_candidate->>'provider_currency',
    v_provider_quantity,(p_candidate->>'provider_created_at')::timestamptz,
    v_response_hash,p_candidate->>'evidence_classification',p_candidate->>'assurance_note',
    (p_candidate->>'received_at')::timestamptz,
    p_candidate->>'request_method',p_candidate->>'request_path',
    (p_candidate->>'response_http_status')::integer,p_candidate->>'response_content_type',
    p_candidate->>'credential_key_fingerprint',v_request_hash,
    p_candidate->>'request_auth_scheme',p_candidate->>'request_hmac_key_fingerprint',
    p_candidate->>'response_signature_status',v_supplier_uuid,
    p_candidate->>'provider_error_code',p_candidate->>'provider_error_message_redacted'
  )
  ON CONFLICT (supplier_attempt_id,response_sha256) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN CASE WHEN v_inserted=1 THEN 'inserted' ELSE 'duplicate' END;
END
$ingest_fn$;

RESET ROLE;
REVOKE CREATE ON SCHEMA private FROM baran_homscard_evidence_ingest_exec;
REVOKE baran_homscard_evidence_ingest_exec FROM postgres;

-- The SECURITY DEFINER implementation remains in the non-exposed private schema.
-- PostgREST sees only this SECURITY INVOKER wrapper in public.
GRANT USAGE ON SCHEMA private TO service_role;
REVOKE ALL ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  TO service_role;

CREATE FUNCTION public.baran_homscard_evidence_ingest(p_candidate jsonb)
RETURNS text
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $wrapper$
  SELECT private.baran_homscard_evidence_ingest_internal(p_candidate)
$wrapper$;

REVOKE ALL ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  TO service_role;)
     OR p_candidate->>'provider_event_id' IS NOT NULL
     OR (p_candidate->>'provider_currency' IS NOT NULL
         AND p_candidate->>'provider_currency' IS DISTINCT FROM 'USD')
     OR (p_candidate->>'provider_error_code' IS NOT NULL
         AND p_candidate->>'provider_error_code' NOT IN ('100','103','109','110','112','113','114'))
     OR (p_candidate->>'provider_error_message_redacted' IS NOT NULL
         AND p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
             'Documented HomsCard rejection; original message intentionally omitted.') THEN
    RAISE EXCEPTION 'Evidence metadata is invalid or not safely redacted' USING ERRCODE='22023';
  END IF;

  IF p_candidate->>'response_http_status' IS NULL
     OR (p_candidate->>'response_http_status') !~ '^[1-5][0-9][0-9]$'
     OR pg_catalog.length(p_candidate->>'response_http_status') <> 3 THEN
    RAISE EXCEPTION 'HTTP status is invalid' USING ERRCODE='22023';
  END IF;

  v_response_hash_text := p_candidate->>'response_sha256';
  IF v_response_hash_text IS NULL
     OR pg_catalog.left(v_response_hash_text,2) <> pg_catalog.chr(92)||'x'
     OR pg_catalog.substr(v_response_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Response digest must be exactly 32 bytes' USING ERRCODE='22023';
  END IF;
  v_response_hash := pg_catalog.decode(pg_catalog.substr(v_response_hash_text,3),'hex');

  v_request_hash_text := p_candidate->>'request_body_sha256';
  IF v_request_hash_text IS NOT NULL THEN
    IF pg_catalog.left(v_request_hash_text,2) <> pg_catalog.chr(92)||'x'
       OR pg_catalog.substr(v_request_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'Request digest must be exactly 32 bytes' USING ERRCODE='22023';
    END IF;
    v_request_hash := pg_catalog.decode(pg_catalog.substr(v_request_hash_text,3),'hex');
  END IF;

  IF (p_candidate->>'provider_status'='cancelled'
        AND (p_candidate->>'evidence_classification' <> 'homscard_cancelled_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a cancelled status; this is evidence only, not an automatic refund command.'))
     OR (p_candidate->>'provider_status'='pending'
        AND (p_candidate->>'evidence_classification' <> 'homscard_pending_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a pending status; no success or refund is inferred.'))
     OR (p_candidate->>'provider_status'='rejected'
        AND (p_candidate->>'evidence_classification' <> 'homscard_confirmed_rejection'
             OR p_candidate->>'provider_error_code' IS NULL
             OR p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
                'Documented HomsCard rejection; original message intentionally omitted.'
             OR p_candidate->>'assurance_note' <> 'HTTP response parsed; documented rejection code allow-listed; no financial action performed.'
             OR p_candidate->>'request_method' <> 'POST'
             OR p_candidate->>'request_path' <> '/order.php'))
     OR (p_candidate->>'provider_status'='unclassified'
        AND p_candidate->>'evidence_classification' <> 'homscard_unclassified_response')
     OR (p_candidate->>'provider_status' <> 'rejected'
        AND (p_candidate->>'provider_error_code' IS NOT NULL
             OR p_candidate->>'provider_error_message_redacted' IS NOT NULL)) THEN
    RAISE EXCEPTION 'Provider status and evidence classification do not match' USING ERRCODE='22023';
  END IF;

  v_order_id := (p_candidate->>'order_id')::uuid;
  v_supplier_id := (p_candidate->>'supplier_id')::uuid;
  v_attempt_id := (p_candidate->>'supplier_attempt_id')::uuid;
  v_supplier_uuid := (p_candidate->>'provider_order_uuid')::uuid;

  IF (p_candidate->>'provider_amount') IS NOT NULL THEN
    v_provider_amount := (p_candidate->>'provider_amount')::numeric;
    IF v_provider_amount < 0 OR v_provider_amount > 999999999999.99999999
       OR v_provider_amount <> pg_catalog.trunc(v_provider_amount,8) THEN
      RAISE EXCEPTION 'Provider amount is outside the exact storage range' USING ERRCODE='22023';
    END IF;
  END IF;
  IF (p_candidate->>'provider_quantity') IS NOT NULL THEN
    v_provider_quantity := (p_candidate->>'provider_quantity')::integer;
    IF v_provider_quantity <= 0 THEN
      RAISE EXCEPTION 'Provider quantity must be positive' USING ERRCODE='22023';
    END IF;
  END IF;

  -- Independent final binding: exact attempt ID + order + supplier + supplier UUID.
  SELECT pg_catalog.count(*)::integer INTO v_matches
  FROM private.baran_supplier_order_attempts a
  WHERE a.id = v_attempt_id
    AND a.order_id = v_order_id
    AND a.supplier_id = v_supplier_id
    AND a.supplier_order_uuid = v_supplier_uuid;

  IF v_matches <> 1 THEN
    RAISE EXCEPTION 'No unique exact supplier attempt matches this evidence' USING ERRCODE='23503';
  END IF;

  INSERT INTO private.baran_owner_supplier_evidence (
    order_id,supplier_id,supplier_attempt_id,supplier,
    provider_order_reference,provider_event_id,provider_status,
    provider_amount,provider_currency,provider_quantity,provider_created_at,
    response_sha256,evidence_classification,assurance_note,received_at,
    request_method,request_path,response_http_status,response_content_type,
    credential_key_fingerprint,request_body_sha256,request_auth_scheme,
    request_hmac_key_fingerprint,response_signature_status,
    provider_order_uuid,provider_error_code,provider_error_message_redacted
  ) VALUES (
    v_order_id,v_supplier_id,v_attempt_id,'homscard',
    p_candidate->>'provider_order_reference',p_candidate->>'provider_event_id',
    p_candidate->>'provider_status',v_provider_amount,p_candidate->>'provider_currency',
    v_provider_quantity,(p_candidate->>'provider_created_at')::timestamptz,
    v_response_hash,p_candidate->>'evidence_classification',p_candidate->>'assurance_note',
    (p_candidate->>'received_at')::timestamptz,
    p_candidate->>'request_method',p_candidate->>'request_path',
    (p_candidate->>'response_http_status')::integer,p_candidate->>'response_content_type',
    p_candidate->>'credential_key_fingerprint',v_request_hash,
    p_candidate->>'request_auth_scheme',p_candidate->>'request_hmac_key_fingerprint',
    p_candidate->>'response_signature_status',v_supplier_uuid,
    p_candidate->>'provider_error_code',p_candidate->>'provider_error_message_redacted'
  )
  ON CONFLICT (supplier_attempt_id,response_sha256) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN CASE WHEN v_inserted=1 THEN 'inserted' ELSE 'duplicate' END;
END
$ingest_fn$;

RESET ROLE;
REVOKE CREATE ON SCHEMA private FROM baran_homscard_evidence_ingest_exec;
REVOKE baran_homscard_evidence_ingest_exec FROM postgres;

-- The SECURITY DEFINER implementation remains in the non-exposed private schema.
-- PostgREST sees only this SECURITY INVOKER wrapper in public.
GRANT USAGE ON SCHEMA private TO service_role;
REVOKE ALL ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  TO service_role;

CREATE FUNCTION public.baran_homscard_evidence_ingest(p_candidate jsonb)
RETURNS text
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $wrapper$
  SELECT private.baran_homscard_evidence_ingest_internal(p_candidate)
$wrapper$;

REVOKE ALL ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  TO service_role;)
     OR p_candidate->>'provider_event_id' IS NOT NULL
     OR (p_candidate->>'provider_currency' IS NOT NULL
         AND p_candidate->>'provider_currency' IS DISTINCT FROM 'USD')
     OR (p_candidate->>'provider_error_code' IS NOT NULL
         AND p_candidate->>'provider_error_code' NOT IN ('100','103','109','110','112','113','114'))
     OR (p_candidate->>'provider_error_message_redacted' IS NOT NULL
         AND p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
             'Documented HomsCard rejection; original message intentionally omitted.') THEN
    RAISE EXCEPTION 'Evidence metadata is invalid or not safely redacted' USING ERRCODE='22023';
  END IF;

  IF p_candidate->>'response_http_status' IS NULL
     OR (p_candidate->>'response_http_status') !~ '^[1-5][0-9][0-9]$'
     OR pg_catalog.length(p_candidate->>'response_http_status') <> 3 THEN
    RAISE EXCEPTION 'HTTP status is invalid' USING ERRCODE='22023';
  END IF;

  v_response_hash_text := p_candidate->>'response_sha256';
  IF v_response_hash_text IS NULL
     OR pg_catalog.left(v_response_hash_text,2) <> pg_catalog.chr(92)||'x'
     OR pg_catalog.substr(v_response_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Response digest must be exactly 32 bytes' USING ERRCODE='22023';
  END IF;
  v_response_hash := pg_catalog.decode(pg_catalog.substr(v_response_hash_text,3),'hex');

  v_request_hash_text := p_candidate->>'request_body_sha256';
  IF v_request_hash_text IS NOT NULL THEN
    IF pg_catalog.left(v_request_hash_text,2) <> pg_catalog.chr(92)||'x'
       OR pg_catalog.substr(v_request_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'Request digest must be exactly 32 bytes' USING ERRCODE='22023';
    END IF;
    v_request_hash := pg_catalog.decode(pg_catalog.substr(v_request_hash_text,3),'hex');
  END IF;

  IF (p_candidate->>'provider_status'='cancelled'
        AND (p_candidate->>'evidence_classification' <> 'homscard_cancelled_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a cancelled status; this is evidence only, not an automatic refund command.'))
     OR (p_candidate->>'provider_status'='pending'
        AND (p_candidate->>'evidence_classification' <> 'homscard_pending_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a pending status; no success or refund is inferred.'))
     OR (p_candidate->>'provider_status'='rejected'
        AND (p_candidate->>'evidence_classification' <> 'homscard_confirmed_rejection'
             OR p_candidate->>'provider_error_code' IS NULL
             OR p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
                'Documented HomsCard rejection; original message intentionally omitted.'
             OR p_candidate->>'assurance_note' <> 'HTTP response parsed; documented rejection code allow-listed; no financial action performed.'
             OR p_candidate->>'request_method' <> 'POST'
             OR p_candidate->>'request_path' <> '/order.php'))
     OR (p_candidate->>'provider_status'='unclassified'
        AND p_candidate->>'evidence_classification' <> 'homscard_unclassified_response')
     OR (p_candidate->>'provider_status' <> 'rejected'
        AND (p_candidate->>'provider_error_code' IS NOT NULL
             OR p_candidate->>'provider_error_message_redacted' IS NOT NULL)) THEN
    RAISE EXCEPTION 'Provider status and evidence classification do not match' USING ERRCODE='22023';
  END IF;

  v_order_id := (p_candidate->>'order_id')::uuid;
  v_supplier_id := (p_candidate->>'supplier_id')::uuid;
  v_attempt_id := (p_candidate->>'supplier_attempt_id')::uuid;
  v_supplier_uuid := (p_candidate->>'provider_order_uuid')::uuid;

  IF (p_candidate->>'provider_amount') IS NOT NULL THEN
    v_provider_amount := (p_candidate->>'provider_amount')::numeric;
    IF v_provider_amount < 0 OR v_provider_amount > 999999999999.99999999
       OR v_provider_amount <> pg_catalog.trunc(v_provider_amount,8) THEN
      RAISE EXCEPTION 'Provider amount is outside the exact storage range' USING ERRCODE='22023';
    END IF;
  END IF;
  IF (p_candidate->>'provider_quantity') IS NOT NULL THEN
    v_provider_quantity := (p_candidate->>'provider_quantity')::integer;
    IF v_provider_quantity <= 0 THEN
      RAISE EXCEPTION 'Provider quantity must be positive' USING ERRCODE='22023';
    END IF;
  END IF;

  -- Independent final binding: exact attempt ID + order + supplier + supplier UUID.
  SELECT pg_catalog.count(*)::integer INTO v_matches
  FROM private.baran_supplier_order_attempts a
  WHERE a.id = v_attempt_id
    AND a.order_id = v_order_id
    AND a.supplier_id = v_supplier_id
    AND a.supplier_order_uuid = v_supplier_uuid;

  IF v_matches <> 1 THEN
    RAISE EXCEPTION 'No unique exact supplier attempt matches this evidence' USING ERRCODE='23503';
  END IF;

  INSERT INTO private.baran_owner_supplier_evidence (
    order_id,supplier_id,supplier_attempt_id,supplier,
    provider_order_reference,provider_event_id,provider_status,
    provider_amount,provider_currency,provider_quantity,provider_created_at,
    response_sha256,evidence_classification,assurance_note,received_at,
    request_method,request_path,response_http_status,response_content_type,
    credential_key_fingerprint,request_body_sha256,request_auth_scheme,
    request_hmac_key_fingerprint,response_signature_status,
    provider_order_uuid,provider_error_code,provider_error_message_redacted
  ) VALUES (
    v_order_id,v_supplier_id,v_attempt_id,'homscard',
    p_candidate->>'provider_order_reference',p_candidate->>'provider_event_id',
    p_candidate->>'provider_status',v_provider_amount,p_candidate->>'provider_currency',
    v_provider_quantity,(p_candidate->>'provider_created_at')::timestamptz,
    v_response_hash,p_candidate->>'evidence_classification',p_candidate->>'assurance_note',
    (p_candidate->>'received_at')::timestamptz,
    p_candidate->>'request_method',p_candidate->>'request_path',
    (p_candidate->>'response_http_status')::integer,p_candidate->>'response_content_type',
    p_candidate->>'credential_key_fingerprint',v_request_hash,
    p_candidate->>'request_auth_scheme',p_candidate->>'request_hmac_key_fingerprint',
    p_candidate->>'response_signature_status',v_supplier_uuid,
    p_candidate->>'provider_error_code',p_candidate->>'provider_error_message_redacted'
  )
  ON CONFLICT (supplier_attempt_id,response_sha256) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN CASE WHEN v_inserted=1 THEN 'inserted' ELSE 'duplicate' END;
END
$ingest_fn$;

RESET ROLE;
REVOKE CREATE ON SCHEMA private FROM baran_homscard_evidence_ingest_exec;
REVOKE baran_homscard_evidence_ingest_exec FROM postgres;

-- The SECURITY DEFINER implementation remains in the non-exposed private schema.
-- PostgREST sees only this SECURITY INVOKER wrapper in public.
GRANT USAGE ON SCHEMA private TO service_role;
REVOKE ALL ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  TO service_role;

CREATE FUNCTION public.baran_homscard_evidence_ingest(p_candidate jsonb)
RETURNS text
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $wrapper$
  SELECT private.baran_homscard_evidence_ingest_internal(p_candidate)
$wrapper$;

REVOKE ALL ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  TO service_role;)
     OR p_candidate->>'provider_event_id' IS NOT NULL
     OR (p_candidate->>'provider_currency' IS NOT NULL
         AND p_candidate->>'provider_currency' IS DISTINCT FROM 'USD')
     OR (p_candidate->>'provider_error_code' IS NOT NULL
         AND p_candidate->>'provider_error_code' NOT IN ('100','103','109','110','112','113','114'))
     OR (p_candidate->>'provider_error_message_redacted' IS NOT NULL
         AND p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
             'Documented HomsCard rejection; original message intentionally omitted.') THEN
    RAISE EXCEPTION 'Evidence metadata is invalid or not safely redacted' USING ERRCODE='22023';
  END IF;

  IF p_candidate->>'response_http_status' IS NULL
     OR (p_candidate->>'response_http_status') !~ '^[1-5][0-9][0-9]$'
     OR pg_catalog.length(p_candidate->>'response_http_status') <> 3 THEN
    RAISE EXCEPTION 'HTTP status is invalid' USING ERRCODE='22023';
  END IF;

  v_response_hash_text := p_candidate->>'response_sha256';
  IF v_response_hash_text IS NULL
     OR pg_catalog.left(v_response_hash_text,2) <> pg_catalog.chr(92)||'x'
     OR pg_catalog.substr(v_response_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Response digest must be exactly 32 bytes' USING ERRCODE='22023';
  END IF;
  v_response_hash := pg_catalog.decode(pg_catalog.substr(v_response_hash_text,3),'hex');

  v_request_hash_text := p_candidate->>'request_body_sha256';
  IF v_request_hash_text IS NOT NULL THEN
    IF pg_catalog.left(v_request_hash_text,2) <> pg_catalog.chr(92)||'x'
       OR pg_catalog.substr(v_request_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'Request digest must be exactly 32 bytes' USING ERRCODE='22023';
    END IF;
    v_request_hash := pg_catalog.decode(pg_catalog.substr(v_request_hash_text,3),'hex');
  END IF;

  IF (p_candidate->>'provider_status'='cancelled'
        AND (p_candidate->>'evidence_classification' <> 'homscard_cancelled_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a cancelled status; this is evidence only, not an automatic refund command.'))
     OR (p_candidate->>'provider_status'='pending'
        AND (p_candidate->>'evidence_classification' <> 'homscard_pending_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a pending status; no success or refund is inferred.'))
     OR (p_candidate->>'provider_status'='rejected'
        AND (p_candidate->>'evidence_classification' <> 'homscard_confirmed_rejection'
             OR p_candidate->>'provider_error_code' IS NULL
             OR p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
                'Documented HomsCard rejection; original message intentionally omitted.'
             OR p_candidate->>'assurance_note' <> 'HTTP response parsed; documented rejection code allow-listed; no financial action performed.'
             OR p_candidate->>'request_method' <> 'POST'
             OR p_candidate->>'request_path' <> '/order.php'))
     OR (p_candidate->>'provider_status'='unclassified'
        AND p_candidate->>'evidence_classification' <> 'homscard_unclassified_response')
     OR (p_candidate->>'provider_status' <> 'rejected'
        AND (p_candidate->>'provider_error_code' IS NOT NULL
             OR p_candidate->>'provider_error_message_redacted' IS NOT NULL)) THEN
    RAISE EXCEPTION 'Provider status and evidence classification do not match' USING ERRCODE='22023';
  END IF;

  v_order_id := (p_candidate->>'order_id')::uuid;
  v_supplier_id := (p_candidate->>'supplier_id')::uuid;
  v_attempt_id := (p_candidate->>'supplier_attempt_id')::uuid;
  v_supplier_uuid := (p_candidate->>'provider_order_uuid')::uuid;

  IF (p_candidate->>'provider_amount') IS NOT NULL THEN
    v_provider_amount := (p_candidate->>'provider_amount')::numeric;
    IF v_provider_amount < 0 OR v_provider_amount > 999999999999.99999999
       OR v_provider_amount <> pg_catalog.trunc(v_provider_amount,8) THEN
      RAISE EXCEPTION 'Provider amount is outside the exact storage range' USING ERRCODE='22023';
    END IF;
  END IF;
  IF (p_candidate->>'provider_quantity') IS NOT NULL THEN
    v_provider_quantity := (p_candidate->>'provider_quantity')::integer;
    IF v_provider_quantity <= 0 THEN
      RAISE EXCEPTION 'Provider quantity must be positive' USING ERRCODE='22023';
    END IF;
  END IF;

  -- Independent final binding: exact attempt ID + order + supplier + supplier UUID.
  SELECT pg_catalog.count(*)::integer INTO v_matches
  FROM private.baran_supplier_order_attempts a
  WHERE a.id = v_attempt_id
    AND a.order_id = v_order_id
    AND a.supplier_id = v_supplier_id
    AND a.supplier_order_uuid = v_supplier_uuid;

  IF v_matches <> 1 THEN
    RAISE EXCEPTION 'No unique exact supplier attempt matches this evidence' USING ERRCODE='23503';
  END IF;

  INSERT INTO private.baran_owner_supplier_evidence (
    order_id,supplier_id,supplier_attempt_id,supplier,
    provider_order_reference,provider_event_id,provider_status,
    provider_amount,provider_currency,provider_quantity,provider_created_at,
    response_sha256,evidence_classification,assurance_note,received_at,
    request_method,request_path,response_http_status,response_content_type,
    credential_key_fingerprint,request_body_sha256,request_auth_scheme,
    request_hmac_key_fingerprint,response_signature_status,
    provider_order_uuid,provider_error_code,provider_error_message_redacted
  ) VALUES (
    v_order_id,v_supplier_id,v_attempt_id,'homscard',
    p_candidate->>'provider_order_reference',p_candidate->>'provider_event_id',
    p_candidate->>'provider_status',v_provider_amount,p_candidate->>'provider_currency',
    v_provider_quantity,(p_candidate->>'provider_created_at')::timestamptz,
    v_response_hash,p_candidate->>'evidence_classification',p_candidate->>'assurance_note',
    (p_candidate->>'received_at')::timestamptz,
    p_candidate->>'request_method',p_candidate->>'request_path',
    (p_candidate->>'response_http_status')::integer,p_candidate->>'response_content_type',
    p_candidate->>'credential_key_fingerprint',v_request_hash,
    p_candidate->>'request_auth_scheme',p_candidate->>'request_hmac_key_fingerprint',
    p_candidate->>'response_signature_status',v_supplier_uuid,
    p_candidate->>'provider_error_code',p_candidate->>'provider_error_message_redacted'
  )
  ON CONFLICT (supplier_attempt_id,response_sha256) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN CASE WHEN v_inserted=1 THEN 'inserted' ELSE 'duplicate' END;
END
$ingest_fn$;

RESET ROLE;
REVOKE CREATE ON SCHEMA private FROM baran_homscard_evidence_ingest_exec;
REVOKE baran_homscard_evidence_ingest_exec FROM postgres;

-- The SECURITY DEFINER implementation remains in the non-exposed private schema.
-- PostgREST sees only this SECURITY INVOKER wrapper in public.
GRANT USAGE ON SCHEMA private TO service_role;
REVOKE ALL ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  TO service_role;

CREATE FUNCTION public.baran_homscard_evidence_ingest(p_candidate jsonb)
RETURNS text
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $wrapper$
  SELECT private.baran_homscard_evidence_ingest_internal(p_candidate)
$wrapper$;

REVOKE ALL ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  TO service_role;)
     OR p_candidate->>'provider_event_id' IS NOT NULL
     OR (p_candidate->>'provider_currency' IS NOT NULL
         AND p_candidate->>'provider_currency' IS DISTINCT FROM 'USD')
     OR (p_candidate->>'provider_error_code' IS NOT NULL
         AND p_candidate->>'provider_error_code' NOT IN ('100','103','109','110','112','113','114'))
     OR (p_candidate->>'provider_error_message_redacted' IS NOT NULL
         AND p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
             'Documented HomsCard rejection; original message intentionally omitted.') THEN
    RAISE EXCEPTION 'Evidence metadata is invalid or not safely redacted' USING ERRCODE='22023';
  END IF;

  IF p_candidate->>'response_http_status' IS NULL
     OR (p_candidate->>'response_http_status') !~ '^[1-5][0-9][0-9]$'
     OR pg_catalog.length(p_candidate->>'response_http_status') <> 3 THEN
    RAISE EXCEPTION 'HTTP status is invalid' USING ERRCODE='22023';
  END IF;

  v_response_hash_text := p_candidate->>'response_sha256';
  IF v_response_hash_text IS NULL
     OR pg_catalog.left(v_response_hash_text,2) <> pg_catalog.chr(92)||'x'
     OR pg_catalog.substr(v_response_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Response digest must be exactly 32 bytes' USING ERRCODE='22023';
  END IF;
  v_response_hash := pg_catalog.decode(pg_catalog.substr(v_response_hash_text,3),'hex');

  v_request_hash_text := p_candidate->>'request_body_sha256';
  IF v_request_hash_text IS NOT NULL THEN
    IF pg_catalog.left(v_request_hash_text,2) <> pg_catalog.chr(92)||'x'
       OR pg_catalog.substr(v_request_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'Request digest must be exactly 32 bytes' USING ERRCODE='22023';
    END IF;
    v_request_hash := pg_catalog.decode(pg_catalog.substr(v_request_hash_text,3),'hex');
  END IF;

  IF (p_candidate->>'provider_status'='cancelled'
        AND (p_candidate->>'evidence_classification' <> 'homscard_cancelled_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a cancelled status; this is evidence only, not an automatic refund command.'))
     OR (p_candidate->>'provider_status'='pending'
        AND (p_candidate->>'evidence_classification' <> 'homscard_pending_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a pending status; no success or refund is inferred.'))
     OR (p_candidate->>'provider_status'='rejected'
        AND (p_candidate->>'evidence_classification' <> 'homscard_confirmed_rejection'
             OR p_candidate->>'provider_error_code' IS NULL
             OR p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
                'Documented HomsCard rejection; original message intentionally omitted.'
             OR p_candidate->>'assurance_note' <> 'HTTP response parsed; documented rejection code allow-listed; no financial action performed.'
             OR p_candidate->>'request_method' <> 'POST'
             OR p_candidate->>'request_path' <> '/order.php'))
     OR (p_candidate->>'provider_status'='unclassified'
        AND p_candidate->>'evidence_classification' <> 'homscard_unclassified_response')
     OR (p_candidate->>'provider_status' <> 'rejected'
        AND (p_candidate->>'provider_error_code' IS NOT NULL
             OR p_candidate->>'provider_error_message_redacted' IS NOT NULL)) THEN
    RAISE EXCEPTION 'Provider status and evidence classification do not match' USING ERRCODE='22023';
  END IF;

  v_order_id := (p_candidate->>'order_id')::uuid;
  v_supplier_id := (p_candidate->>'supplier_id')::uuid;
  v_attempt_id := (p_candidate->>'supplier_attempt_id')::uuid;
  v_supplier_uuid := (p_candidate->>'provider_order_uuid')::uuid;

  IF (p_candidate->>'provider_amount') IS NOT NULL THEN
    v_provider_amount := (p_candidate->>'provider_amount')::numeric;
    IF v_provider_amount < 0 OR v_provider_amount > 999999999999.99999999
       OR v_provider_amount <> pg_catalog.trunc(v_provider_amount,8) THEN
      RAISE EXCEPTION 'Provider amount is outside the exact storage range' USING ERRCODE='22023';
    END IF;
  END IF;
  IF (p_candidate->>'provider_quantity') IS NOT NULL THEN
    v_provider_quantity := (p_candidate->>'provider_quantity')::integer;
    IF v_provider_quantity <= 0 THEN
      RAISE EXCEPTION 'Provider quantity must be positive' USING ERRCODE='22023';
    END IF;
  END IF;

  -- Independent final binding: exact attempt ID + order + supplier + supplier UUID.
  SELECT pg_catalog.count(*)::integer INTO v_matches
  FROM private.baran_supplier_order_attempts a
  WHERE a.id = v_attempt_id
    AND a.order_id = v_order_id
    AND a.supplier_id = v_supplier_id
    AND a.supplier_order_uuid = v_supplier_uuid;

  IF v_matches <> 1 THEN
    RAISE EXCEPTION 'No unique exact supplier attempt matches this evidence' USING ERRCODE='23503';
  END IF;

  INSERT INTO private.baran_owner_supplier_evidence (
    order_id,supplier_id,supplier_attempt_id,supplier,
    provider_order_reference,provider_event_id,provider_status,
    provider_amount,provider_currency,provider_quantity,provider_created_at,
    response_sha256,evidence_classification,assurance_note,received_at,
    request_method,request_path,response_http_status,response_content_type,
    credential_key_fingerprint,request_body_sha256,request_auth_scheme,
    request_hmac_key_fingerprint,response_signature_status,
    provider_order_uuid,provider_error_code,provider_error_message_redacted
  ) VALUES (
    v_order_id,v_supplier_id,v_attempt_id,'homscard',
    p_candidate->>'provider_order_reference',p_candidate->>'provider_event_id',
    p_candidate->>'provider_status',v_provider_amount,p_candidate->>'provider_currency',
    v_provider_quantity,(p_candidate->>'provider_created_at')::timestamptz,
    v_response_hash,p_candidate->>'evidence_classification',p_candidate->>'assurance_note',
    (p_candidate->>'received_at')::timestamptz,
    p_candidate->>'request_method',p_candidate->>'request_path',
    (p_candidate->>'response_http_status')::integer,p_candidate->>'response_content_type',
    p_candidate->>'credential_key_fingerprint',v_request_hash,
    p_candidate->>'request_auth_scheme',p_candidate->>'request_hmac_key_fingerprint',
    p_candidate->>'response_signature_status',v_supplier_uuid,
    p_candidate->>'provider_error_code',p_candidate->>'provider_error_message_redacted'
  )
  ON CONFLICT (supplier_attempt_id,response_sha256) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN CASE WHEN v_inserted=1 THEN 'inserted' ELSE 'duplicate' END;
END
$ingest_fn$;

RESET ROLE;
REVOKE CREATE ON SCHEMA private FROM baran_homscard_evidence_ingest_exec;
REVOKE baran_homscard_evidence_ingest_exec FROM postgres;

-- The SECURITY DEFINER implementation remains in the non-exposed private schema.
-- PostgREST sees only this SECURITY INVOKER wrapper in public.
GRANT USAGE ON SCHEMA private TO service_role;
REVOKE ALL ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  TO service_role;

CREATE FUNCTION public.baran_homscard_evidence_ingest(p_candidate jsonb)
RETURNS text
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $wrapper$
  SELECT private.baran_homscard_evidence_ingest_internal(p_candidate)
$wrapper$;

REVOKE ALL ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  TO service_role;)
     OR p_candidate->>'provider_event_id' IS NOT NULL
     OR (p_candidate->>'provider_currency' IS NOT NULL
         AND p_candidate->>'provider_currency' IS DISTINCT FROM 'USD')
     OR (p_candidate->>'provider_error_code' IS NOT NULL
         AND p_candidate->>'provider_error_code' NOT IN ('100','103','109','110','112','113','114'))
     OR (p_candidate->>'provider_error_message_redacted' IS NOT NULL
         AND p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
             'Documented HomsCard rejection; original message intentionally omitted.') THEN
    RAISE EXCEPTION 'Evidence metadata is invalid or not safely redacted' USING ERRCODE='22023';
  END IF;

  IF p_candidate->>'response_http_status' IS NULL
     OR (p_candidate->>'response_http_status') !~ '^[1-5][0-9][0-9]$'
     OR pg_catalog.length(p_candidate->>'response_http_status') <> 3 THEN
    RAISE EXCEPTION 'HTTP status is invalid' USING ERRCODE='22023';
  END IF;

  v_response_hash_text := p_candidate->>'response_sha256';
  IF v_response_hash_text IS NULL
     OR pg_catalog.left(v_response_hash_text,2) <> pg_catalog.chr(92)||'x'
     OR pg_catalog.substr(v_response_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Response digest must be exactly 32 bytes' USING ERRCODE='22023';
  END IF;
  v_response_hash := pg_catalog.decode(pg_catalog.substr(v_response_hash_text,3),'hex');

  v_request_hash_text := p_candidate->>'request_body_sha256';
  IF v_request_hash_text IS NOT NULL THEN
    IF pg_catalog.left(v_request_hash_text,2) <> pg_catalog.chr(92)||'x'
       OR pg_catalog.substr(v_request_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'Request digest must be exactly 32 bytes' USING ERRCODE='22023';
    END IF;
    v_request_hash := pg_catalog.decode(pg_catalog.substr(v_request_hash_text,3),'hex');
  END IF;

  IF (p_candidate->>'provider_status'='cancelled'
        AND (p_candidate->>'evidence_classification' <> 'homscard_cancelled_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a cancelled status; this is evidence only, not an automatic refund command.'))
     OR (p_candidate->>'provider_status'='pending'
        AND (p_candidate->>'evidence_classification' <> 'homscard_pending_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a pending status; no success or refund is inferred.'))
     OR (p_candidate->>'provider_status'='rejected'
        AND (p_candidate->>'evidence_classification' <> 'homscard_confirmed_rejection'
             OR p_candidate->>'provider_error_code' IS NULL
             OR p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
                'Documented HomsCard rejection; original message intentionally omitted.'
             OR p_candidate->>'assurance_note' <> 'HTTP response parsed; documented rejection code allow-listed; no financial action performed.'
             OR p_candidate->>'request_method' <> 'POST'
             OR p_candidate->>'request_path' <> '/order.php'))
     OR (p_candidate->>'provider_status'='unclassified'
        AND p_candidate->>'evidence_classification' <> 'homscard_unclassified_response')
     OR (p_candidate->>'provider_status' <> 'rejected'
        AND (p_candidate->>'provider_error_code' IS NOT NULL
             OR p_candidate->>'provider_error_message_redacted' IS NOT NULL)) THEN
    RAISE EXCEPTION 'Provider status and evidence classification do not match' USING ERRCODE='22023';
  END IF;

  v_order_id := (p_candidate->>'order_id')::uuid;
  v_supplier_id := (p_candidate->>'supplier_id')::uuid;
  v_attempt_id := (p_candidate->>'supplier_attempt_id')::uuid;
  v_supplier_uuid := (p_candidate->>'provider_order_uuid')::uuid;

  IF (p_candidate->>'provider_amount') IS NOT NULL THEN
    v_provider_amount := (p_candidate->>'provider_amount')::numeric;
    IF v_provider_amount < 0 OR v_provider_amount > 999999999999.99999999
       OR v_provider_amount <> pg_catalog.trunc(v_provider_amount,8) THEN
      RAISE EXCEPTION 'Provider amount is outside the exact storage range' USING ERRCODE='22023';
    END IF;
  END IF;
  IF (p_candidate->>'provider_quantity') IS NOT NULL THEN
    v_provider_quantity := (p_candidate->>'provider_quantity')::integer;
    IF v_provider_quantity <= 0 THEN
      RAISE EXCEPTION 'Provider quantity must be positive' USING ERRCODE='22023';
    END IF;
  END IF;

  -- Independent final binding: exact attempt ID + order + supplier + supplier UUID.
  SELECT pg_catalog.count(*)::integer INTO v_matches
  FROM private.baran_supplier_order_attempts a
  WHERE a.id = v_attempt_id
    AND a.order_id = v_order_id
    AND a.supplier_id = v_supplier_id
    AND a.supplier_order_uuid = v_supplier_uuid;

  IF v_matches <> 1 THEN
    RAISE EXCEPTION 'No unique exact supplier attempt matches this evidence' USING ERRCODE='23503';
  END IF;

  INSERT INTO private.baran_owner_supplier_evidence (
    order_id,supplier_id,supplier_attempt_id,supplier,
    provider_order_reference,provider_event_id,provider_status,
    provider_amount,provider_currency,provider_quantity,provider_created_at,
    response_sha256,evidence_classification,assurance_note,received_at,
    request_method,request_path,response_http_status,response_content_type,
    credential_key_fingerprint,request_body_sha256,request_auth_scheme,
    request_hmac_key_fingerprint,response_signature_status,
    provider_order_uuid,provider_error_code,provider_error_message_redacted
  ) VALUES (
    v_order_id,v_supplier_id,v_attempt_id,'homscard',
    p_candidate->>'provider_order_reference',p_candidate->>'provider_event_id',
    p_candidate->>'provider_status',v_provider_amount,p_candidate->>'provider_currency',
    v_provider_quantity,(p_candidate->>'provider_created_at')::timestamptz,
    v_response_hash,p_candidate->>'evidence_classification',p_candidate->>'assurance_note',
    (p_candidate->>'received_at')::timestamptz,
    p_candidate->>'request_method',p_candidate->>'request_path',
    (p_candidate->>'response_http_status')::integer,p_candidate->>'response_content_type',
    p_candidate->>'credential_key_fingerprint',v_request_hash,
    p_candidate->>'request_auth_scheme',p_candidate->>'request_hmac_key_fingerprint',
    p_candidate->>'response_signature_status',v_supplier_uuid,
    p_candidate->>'provider_error_code',p_candidate->>'provider_error_message_redacted'
  )
  ON CONFLICT (supplier_attempt_id,response_sha256) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN CASE WHEN v_inserted=1 THEN 'inserted' ELSE 'duplicate' END;
END
$ingest_fn$;

RESET ROLE;
REVOKE CREATE ON SCHEMA private FROM baran_homscard_evidence_ingest_exec;
REVOKE baran_homscard_evidence_ingest_exec FROM postgres;

-- The SECURITY DEFINER implementation remains in the non-exposed private schema.
-- PostgREST sees only this SECURITY INVOKER wrapper in public.
GRANT USAGE ON SCHEMA private TO service_role;
REVOKE ALL ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  TO service_role;

CREATE FUNCTION public.baran_homscard_evidence_ingest(p_candidate jsonb)
RETURNS text
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $wrapper$
  SELECT private.baran_homscard_evidence_ingest_internal(p_candidate)
$wrapper$;

REVOKE ALL ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  TO service_role;)
     OR p_candidate->>'provider_event_id' IS NOT NULL
     OR (p_candidate->>'provider_currency' IS NOT NULL
         AND p_candidate->>'provider_currency' IS DISTINCT FROM 'USD')
     OR (p_candidate->>'provider_error_code' IS NOT NULL
         AND p_candidate->>'provider_error_code' NOT IN ('100','103','109','110','112','113','114'))
     OR (p_candidate->>'provider_error_message_redacted' IS NOT NULL
         AND p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
             'Documented HomsCard rejection; original message intentionally omitted.') THEN
    RAISE EXCEPTION 'Evidence metadata is invalid or not safely redacted' USING ERRCODE='22023';
  END IF;

  IF p_candidate->>'response_http_status' IS NULL
     OR (p_candidate->>'response_http_status') !~ '^[1-5][0-9][0-9]$'
     OR pg_catalog.length(p_candidate->>'response_http_status') <> 3 THEN
    RAISE EXCEPTION 'HTTP status is invalid' USING ERRCODE='22023';
  END IF;

  v_response_hash_text := p_candidate->>'response_sha256';
  IF v_response_hash_text IS NULL
     OR pg_catalog.left(v_response_hash_text,2) <> pg_catalog.chr(92)||'x'
     OR pg_catalog.substr(v_response_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Response digest must be exactly 32 bytes' USING ERRCODE='22023';
  END IF;
  v_response_hash := pg_catalog.decode(pg_catalog.substr(v_response_hash_text,3),'hex');

  v_request_hash_text := p_candidate->>'request_body_sha256';
  IF v_request_hash_text IS NOT NULL THEN
    IF pg_catalog.left(v_request_hash_text,2) <> pg_catalog.chr(92)||'x'
       OR pg_catalog.substr(v_request_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'Request digest must be exactly 32 bytes' USING ERRCODE='22023';
    END IF;
    v_request_hash := pg_catalog.decode(pg_catalog.substr(v_request_hash_text,3),'hex');
  END IF;

  IF (p_candidate->>'provider_status'='cancelled'
        AND (p_candidate->>'evidence_classification' <> 'homscard_cancelled_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a cancelled status; this is evidence only, not an automatic refund command.'))
     OR (p_candidate->>'provider_status'='pending'
        AND (p_candidate->>'evidence_classification' <> 'homscard_pending_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a pending status; no success or refund is inferred.'))
     OR (p_candidate->>'provider_status'='rejected'
        AND (p_candidate->>'evidence_classification' <> 'homscard_confirmed_rejection'
             OR p_candidate->>'provider_error_code' IS NULL
             OR p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
                'Documented HomsCard rejection; original message intentionally omitted.'
             OR p_candidate->>'assurance_note' <> 'HTTP response parsed; documented rejection code allow-listed; no financial action performed.'
             OR p_candidate->>'request_method' <> 'POST'
             OR p_candidate->>'request_path' <> '/order.php'))
     OR (p_candidate->>'provider_status'='unclassified'
        AND p_candidate->>'evidence_classification' <> 'homscard_unclassified_response')
     OR (p_candidate->>'provider_status' <> 'rejected'
        AND (p_candidate->>'provider_error_code' IS NOT NULL
             OR p_candidate->>'provider_error_message_redacted' IS NOT NULL)) THEN
    RAISE EXCEPTION 'Provider status and evidence classification do not match' USING ERRCODE='22023';
  END IF;

  v_order_id := (p_candidate->>'order_id')::uuid;
  v_supplier_id := (p_candidate->>'supplier_id')::uuid;
  v_attempt_id := (p_candidate->>'supplier_attempt_id')::uuid;
  v_supplier_uuid := (p_candidate->>'provider_order_uuid')::uuid;

  IF (p_candidate->>'provider_amount') IS NOT NULL THEN
    v_provider_amount := (p_candidate->>'provider_amount')::numeric;
    IF v_provider_amount < 0 OR v_provider_amount > 999999999999.99999999
       OR v_provider_amount <> pg_catalog.trunc(v_provider_amount,8) THEN
      RAISE EXCEPTION 'Provider amount is outside the exact storage range' USING ERRCODE='22023';
    END IF;
  END IF;
  IF (p_candidate->>'provider_quantity') IS NOT NULL THEN
    v_provider_quantity := (p_candidate->>'provider_quantity')::integer;
    IF v_provider_quantity <= 0 THEN
      RAISE EXCEPTION 'Provider quantity must be positive' USING ERRCODE='22023';
    END IF;
  END IF;

  -- Independent final binding: exact attempt ID + order + supplier + supplier UUID.
  SELECT pg_catalog.count(*)::integer INTO v_matches
  FROM private.baran_supplier_order_attempts a
  WHERE a.id = v_attempt_id
    AND a.order_id = v_order_id
    AND a.supplier_id = v_supplier_id
    AND a.supplier_order_uuid = v_supplier_uuid;

  IF v_matches <> 1 THEN
    RAISE EXCEPTION 'No unique exact supplier attempt matches this evidence' USING ERRCODE='23503';
  END IF;

  INSERT INTO private.baran_owner_supplier_evidence (
    order_id,supplier_id,supplier_attempt_id,supplier,
    provider_order_reference,provider_event_id,provider_status,
    provider_amount,provider_currency,provider_quantity,provider_created_at,
    response_sha256,evidence_classification,assurance_note,received_at,
    request_method,request_path,response_http_status,response_content_type,
    credential_key_fingerprint,request_body_sha256,request_auth_scheme,
    request_hmac_key_fingerprint,response_signature_status,
    provider_order_uuid,provider_error_code,provider_error_message_redacted
  ) VALUES (
    v_order_id,v_supplier_id,v_attempt_id,'homscard',
    p_candidate->>'provider_order_reference',p_candidate->>'provider_event_id',
    p_candidate->>'provider_status',v_provider_amount,p_candidate->>'provider_currency',
    v_provider_quantity,(p_candidate->>'provider_created_at')::timestamptz,
    v_response_hash,p_candidate->>'evidence_classification',p_candidate->>'assurance_note',
    (p_candidate->>'received_at')::timestamptz,
    p_candidate->>'request_method',p_candidate->>'request_path',
    (p_candidate->>'response_http_status')::integer,p_candidate->>'response_content_type',
    p_candidate->>'credential_key_fingerprint',v_request_hash,
    p_candidate->>'request_auth_scheme',p_candidate->>'request_hmac_key_fingerprint',
    p_candidate->>'response_signature_status',v_supplier_uuid,
    p_candidate->>'provider_error_code',p_candidate->>'provider_error_message_redacted'
  )
  ON CONFLICT (supplier_attempt_id,response_sha256) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN CASE WHEN v_inserted=1 THEN 'inserted' ELSE 'duplicate' END;
END
$ingest_fn$;

RESET ROLE;
REVOKE CREATE ON SCHEMA private FROM baran_homscard_evidence_ingest_exec;
REVOKE baran_homscard_evidence_ingest_exec FROM postgres;

-- The SECURITY DEFINER implementation remains in the non-exposed private schema.
-- PostgREST sees only this SECURITY INVOKER wrapper in public.
GRANT USAGE ON SCHEMA private TO service_role;
REVOKE ALL ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  TO service_role;

CREATE FUNCTION public.baran_homscard_evidence_ingest(p_candidate jsonb)
RETURNS text
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $wrapper$
  SELECT private.baran_homscard_evidence_ingest_internal(p_candidate)
$wrapper$;

REVOKE ALL ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  TO service_role;)
     OR p_candidate->>'provider_event_id' IS NOT NULL
     OR (p_candidate->>'provider_currency' IS NOT NULL
         AND p_candidate->>'provider_currency' IS DISTINCT FROM 'USD')
     OR (p_candidate->>'provider_error_code' IS NOT NULL
         AND p_candidate->>'provider_error_code' NOT IN ('100','103','109','110','112','113','114'))
     OR (p_candidate->>'provider_error_message_redacted' IS NOT NULL
         AND p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
             'Documented HomsCard rejection; original message intentionally omitted.') THEN
    RAISE EXCEPTION 'Evidence metadata is invalid or not safely redacted' USING ERRCODE='22023';
  END IF;

  IF p_candidate->>'response_http_status' IS NULL
     OR (p_candidate->>'response_http_status') !~ '^[1-5][0-9][0-9]$'
     OR pg_catalog.length(p_candidate->>'response_http_status') <> 3 THEN
    RAISE EXCEPTION 'HTTP status is invalid' USING ERRCODE='22023';
  END IF;

  v_response_hash_text := p_candidate->>'response_sha256';
  IF v_response_hash_text IS NULL
     OR pg_catalog.left(v_response_hash_text,2) <> pg_catalog.chr(92)||'x'
     OR pg_catalog.substr(v_response_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Response digest must be exactly 32 bytes' USING ERRCODE='22023';
  END IF;
  v_response_hash := pg_catalog.decode(pg_catalog.substr(v_response_hash_text,3),'hex');

  v_request_hash_text := p_candidate->>'request_body_sha256';
  IF v_request_hash_text IS NOT NULL THEN
    IF pg_catalog.left(v_request_hash_text,2) <> pg_catalog.chr(92)||'x'
       OR pg_catalog.substr(v_request_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'Request digest must be exactly 32 bytes' USING ERRCODE='22023';
    END IF;
    v_request_hash := pg_catalog.decode(pg_catalog.substr(v_request_hash_text,3),'hex');
  END IF;

  IF (p_candidate->>'provider_status'='cancelled'
        AND (p_candidate->>'evidence_classification' <> 'homscard_cancelled_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a cancelled status; this is evidence only, not an automatic refund command.'))
     OR (p_candidate->>'provider_status'='pending'
        AND (p_candidate->>'evidence_classification' <> 'homscard_pending_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a pending status; no success or refund is inferred.'))
     OR (p_candidate->>'provider_status'='rejected'
        AND (p_candidate->>'evidence_classification' <> 'homscard_confirmed_rejection'
             OR p_candidate->>'provider_error_code' IS NULL
             OR p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
                'Documented HomsCard rejection; original message intentionally omitted.'
             OR p_candidate->>'assurance_note' <> 'HTTP response parsed; documented rejection code allow-listed; no financial action performed.'
             OR p_candidate->>'request_method' <> 'POST'
             OR p_candidate->>'request_path' <> '/order.php'))
     OR (p_candidate->>'provider_status'='unclassified'
        AND p_candidate->>'evidence_classification' <> 'homscard_unclassified_response')
     OR (p_candidate->>'provider_status' <> 'rejected'
        AND (p_candidate->>'provider_error_code' IS NOT NULL
             OR p_candidate->>'provider_error_message_redacted' IS NOT NULL)) THEN
    RAISE EXCEPTION 'Provider status and evidence classification do not match' USING ERRCODE='22023';
  END IF;

  v_order_id := (p_candidate->>'order_id')::uuid;
  v_supplier_id := (p_candidate->>'supplier_id')::uuid;
  v_attempt_id := (p_candidate->>'supplier_attempt_id')::uuid;
  v_supplier_uuid := (p_candidate->>'provider_order_uuid')::uuid;

  IF (p_candidate->>'provider_amount') IS NOT NULL THEN
    v_provider_amount := (p_candidate->>'provider_amount')::numeric;
    IF v_provider_amount < 0 OR v_provider_amount > 999999999999.99999999
       OR v_provider_amount <> pg_catalog.trunc(v_provider_amount,8) THEN
      RAISE EXCEPTION 'Provider amount is outside the exact storage range' USING ERRCODE='22023';
    END IF;
  END IF;
  IF (p_candidate->>'provider_quantity') IS NOT NULL THEN
    v_provider_quantity := (p_candidate->>'provider_quantity')::integer;
    IF v_provider_quantity <= 0 THEN
      RAISE EXCEPTION 'Provider quantity must be positive' USING ERRCODE='22023';
    END IF;
  END IF;

  -- Independent final binding: exact attempt ID + order + supplier + supplier UUID.
  SELECT pg_catalog.count(*)::integer INTO v_matches
  FROM private.baran_supplier_order_attempts a
  WHERE a.id = v_attempt_id
    AND a.order_id = v_order_id
    AND a.supplier_id = v_supplier_id
    AND a.supplier_order_uuid = v_supplier_uuid;

  IF v_matches <> 1 THEN
    RAISE EXCEPTION 'No unique exact supplier attempt matches this evidence' USING ERRCODE='23503';
  END IF;

  INSERT INTO private.baran_owner_supplier_evidence (
    order_id,supplier_id,supplier_attempt_id,supplier,
    provider_order_reference,provider_event_id,provider_status,
    provider_amount,provider_currency,provider_quantity,provider_created_at,
    response_sha256,evidence_classification,assurance_note,received_at,
    request_method,request_path,response_http_status,response_content_type,
    credential_key_fingerprint,request_body_sha256,request_auth_scheme,
    request_hmac_key_fingerprint,response_signature_status,
    provider_order_uuid,provider_error_code,provider_error_message_redacted
  ) VALUES (
    v_order_id,v_supplier_id,v_attempt_id,'homscard',
    p_candidate->>'provider_order_reference',p_candidate->>'provider_event_id',
    p_candidate->>'provider_status',v_provider_amount,p_candidate->>'provider_currency',
    v_provider_quantity,(p_candidate->>'provider_created_at')::timestamptz,
    v_response_hash,p_candidate->>'evidence_classification',p_candidate->>'assurance_note',
    (p_candidate->>'received_at')::timestamptz,
    p_candidate->>'request_method',p_candidate->>'request_path',
    (p_candidate->>'response_http_status')::integer,p_candidate->>'response_content_type',
    p_candidate->>'credential_key_fingerprint',v_request_hash,
    p_candidate->>'request_auth_scheme',p_candidate->>'request_hmac_key_fingerprint',
    p_candidate->>'response_signature_status',v_supplier_uuid,
    p_candidate->>'provider_error_code',p_candidate->>'provider_error_message_redacted'
  )
  ON CONFLICT (supplier_attempt_id,response_sha256) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN CASE WHEN v_inserted=1 THEN 'inserted' ELSE 'duplicate' END;
END
$ingest_fn$;

RESET ROLE;
REVOKE CREATE ON SCHEMA private FROM baran_homscard_evidence_ingest_exec;
REVOKE baran_homscard_evidence_ingest_exec FROM postgres;

-- The SECURITY DEFINER implementation remains in the non-exposed private schema.
-- PostgREST sees only this SECURITY INVOKER wrapper in public.
GRANT USAGE ON SCHEMA private TO service_role;
REVOKE ALL ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  TO service_role;

CREATE FUNCTION public.baran_homscard_evidence_ingest(p_candidate jsonb)
RETURNS text
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $wrapper$
  SELECT private.baran_homscard_evidence_ingest_internal(p_candidate)
$wrapper$;

REVOKE ALL ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  TO service_role;)
     OR p_candidate->>'provider_event_id' IS NOT NULL
     OR (p_candidate->>'provider_currency' IS NOT NULL
         AND p_candidate->>'provider_currency' IS DISTINCT FROM 'USD')
     OR (p_candidate->>'provider_error_code' IS NOT NULL
         AND p_candidate->>'provider_error_code' NOT IN ('100','103','109','110','112','113','114'))
     OR (p_candidate->>'provider_error_message_redacted' IS NOT NULL
         AND p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
             'Documented HomsCard rejection; original message intentionally omitted.') THEN
    RAISE EXCEPTION 'Evidence metadata is invalid or not safely redacted' USING ERRCODE='22023';
  END IF;

  IF p_candidate->>'response_http_status' IS NULL
     OR (p_candidate->>'response_http_status') !~ '^[1-5][0-9][0-9]$'
     OR pg_catalog.length(p_candidate->>'response_http_status') <> 3 THEN
    RAISE EXCEPTION 'HTTP status is invalid' USING ERRCODE='22023';
  END IF;

  v_response_hash_text := p_candidate->>'response_sha256';
  IF v_response_hash_text IS NULL
     OR pg_catalog.left(v_response_hash_text,2) <> pg_catalog.chr(92)||'x'
     OR pg_catalog.substr(v_response_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Response digest must be exactly 32 bytes' USING ERRCODE='22023';
  END IF;
  v_response_hash := pg_catalog.decode(pg_catalog.substr(v_response_hash_text,3),'hex');

  v_request_hash_text := p_candidate->>'request_body_sha256';
  IF v_request_hash_text IS NOT NULL THEN
    IF pg_catalog.left(v_request_hash_text,2) <> pg_catalog.chr(92)||'x'
       OR pg_catalog.substr(v_request_hash_text,3) !~ '^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'Request digest must be exactly 32 bytes' USING ERRCODE='22023';
    END IF;
    v_request_hash := pg_catalog.decode(pg_catalog.substr(v_request_hash_text,3),'hex');
  END IF;

  IF (p_candidate->>'provider_status'='cancelled'
        AND (p_candidate->>'evidence_classification' <> 'homscard_cancelled_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a cancelled status; this is evidence only, not an automatic refund command.'))
     OR (p_candidate->>'provider_status'='pending'
        AND (p_candidate->>'evidence_classification' <> 'homscard_pending_response'
             OR p_candidate->>'assurance_note' <> 'Exact supplier UUID matched a pending status; no success or refund is inferred.'))
     OR (p_candidate->>'provider_status'='rejected'
        AND (p_candidate->>'evidence_classification' <> 'homscard_confirmed_rejection'
             OR p_candidate->>'provider_error_code' IS NULL
             OR p_candidate->>'provider_error_message_redacted' IS DISTINCT FROM
                'Documented HomsCard rejection; original message intentionally omitted.'
             OR p_candidate->>'assurance_note' <> 'HTTP response parsed; documented rejection code allow-listed; no financial action performed.'
             OR p_candidate->>'request_method' <> 'POST'
             OR p_candidate->>'request_path' <> '/order.php'))
     OR (p_candidate->>'provider_status'='unclassified'
        AND p_candidate->>'evidence_classification' <> 'homscard_unclassified_response')
     OR (p_candidate->>'provider_status' <> 'rejected'
        AND (p_candidate->>'provider_error_code' IS NOT NULL
             OR p_candidate->>'provider_error_message_redacted' IS NOT NULL)) THEN
    RAISE EXCEPTION 'Provider status and evidence classification do not match' USING ERRCODE='22023';
  END IF;

  v_order_id := (p_candidate->>'order_id')::uuid;
  v_supplier_id := (p_candidate->>'supplier_id')::uuid;
  v_attempt_id := (p_candidate->>'supplier_attempt_id')::uuid;
  v_supplier_uuid := (p_candidate->>'provider_order_uuid')::uuid;

  IF (p_candidate->>'provider_amount') IS NOT NULL THEN
    v_provider_amount := (p_candidate->>'provider_amount')::numeric;
    IF v_provider_amount < 0 OR v_provider_amount > 999999999999.99999999
       OR v_provider_amount <> pg_catalog.trunc(v_provider_amount,8) THEN
      RAISE EXCEPTION 'Provider amount is outside the exact storage range' USING ERRCODE='22023';
    END IF;
  END IF;
  IF (p_candidate->>'provider_quantity') IS NOT NULL THEN
    v_provider_quantity := (p_candidate->>'provider_quantity')::integer;
    IF v_provider_quantity <= 0 THEN
      RAISE EXCEPTION 'Provider quantity must be positive' USING ERRCODE='22023';
    END IF;
  END IF;

  -- Independent final binding: exact attempt ID + order + supplier + supplier UUID.
  SELECT pg_catalog.count(*)::integer INTO v_matches
  FROM private.baran_supplier_order_attempts a
  WHERE a.id = v_attempt_id
    AND a.order_id = v_order_id
    AND a.supplier_id = v_supplier_id
    AND a.supplier_order_uuid = v_supplier_uuid;

  IF v_matches <> 1 THEN
    RAISE EXCEPTION 'No unique exact supplier attempt matches this evidence' USING ERRCODE='23503';
  END IF;

  INSERT INTO private.baran_owner_supplier_evidence (
    order_id,supplier_id,supplier_attempt_id,supplier,
    provider_order_reference,provider_event_id,provider_status,
    provider_amount,provider_currency,provider_quantity,provider_created_at,
    response_sha256,evidence_classification,assurance_note,received_at,
    request_method,request_path,response_http_status,response_content_type,
    credential_key_fingerprint,request_body_sha256,request_auth_scheme,
    request_hmac_key_fingerprint,response_signature_status,
    provider_order_uuid,provider_error_code,provider_error_message_redacted
  ) VALUES (
    v_order_id,v_supplier_id,v_attempt_id,'homscard',
    p_candidate->>'provider_order_reference',p_candidate->>'provider_event_id',
    p_candidate->>'provider_status',v_provider_amount,p_candidate->>'provider_currency',
    v_provider_quantity,(p_candidate->>'provider_created_at')::timestamptz,
    v_response_hash,p_candidate->>'evidence_classification',p_candidate->>'assurance_note',
    (p_candidate->>'received_at')::timestamptz,
    p_candidate->>'request_method',p_candidate->>'request_path',
    (p_candidate->>'response_http_status')::integer,p_candidate->>'response_content_type',
    p_candidate->>'credential_key_fingerprint',v_request_hash,
    p_candidate->>'request_auth_scheme',p_candidate->>'request_hmac_key_fingerprint',
    p_candidate->>'response_signature_status',v_supplier_uuid,
    p_candidate->>'provider_error_code',p_candidate->>'provider_error_message_redacted'
  )
  ON CONFLICT (supplier_attempt_id,response_sha256) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN CASE WHEN v_inserted=1 THEN 'inserted' ELSE 'duplicate' END;
END
$ingest_fn$;

RESET ROLE;
REVOKE CREATE ON SCHEMA private FROM baran_homscard_evidence_ingest_exec;
REVOKE baran_homscard_evidence_ingest_exec FROM postgres;

-- The SECURITY DEFINER implementation remains in the non-exposed private schema.
-- PostgREST sees only this SECURITY INVOKER wrapper in public.
GRANT USAGE ON SCHEMA private TO service_role;
REVOKE ALL ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.baran_homscard_evidence_ingest_internal(jsonb)
  TO service_role;

CREATE FUNCTION public.baran_homscard_evidence_ingest(p_candidate jsonb)
RETURNS text
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $wrapper$
  SELECT private.baran_homscard_evidence_ingest_internal(p_candidate)
$wrapper$;

REVOKE ALL ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.baran_homscard_evidence_ingest(jsonb)
  TO service_role;