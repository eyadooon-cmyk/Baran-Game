-- Disposable PostgreSQL contract test only. Run via the HomsCard isolated GitHub workflow.
-- This fixture creates no real BARAN orders, wallets, finance rows, or supplier calls.
\set ON_ERROR_STOP on
BEGIN;

CREATE SCHEMA homscard_ingest_test;

CREATE TABLE homscard_ingest_test.orders (
  id uuid PRIMARY KEY
);

CREATE TABLE homscard_ingest_test.baran_supplier_order_attempts (
  id uuid PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES homscard_ingest_test.orders(id),
  supplier_id uuid NOT NULL,
  supplier_order_uuid uuid NOT NULL,
  UNIQUE (id,order_id,supplier_id)
);
ALTER TABLE homscard_ingest_test.baran_supplier_order_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE homscard_ingest_test.baran_supplier_order_attempts FORCE ROW LEVEL SECURITY;

CREATE TABLE homscard_ingest_test.baran_owner_supplier_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES homscard_ingest_test.orders(id) ON DELETE RESTRICT,
  supplier_id uuid NOT NULL,
  supplier_attempt_id uuid NOT NULL,
  supplier text NOT NULL CHECK (supplier ~ '^[a-z][a-z0-9_-]{1,39}$'),
  provider_order_reference text,
  provider_event_id text,
  provider_status text NOT NULL CHECK (provider_status IN ('cancelled','rejected','pending','unclassified')),
  provider_amount numeric(20,8) CHECK (provider_amount IS NULL OR provider_amount >= 0),
  provider_currency text CHECK (provider_currency IS NULL OR provider_currency ~ '^[A-Z]{3}$'),
  provider_quantity integer CHECK (provider_quantity IS NULL OR provider_quantity > 0),
  provider_created_at timestamptz,
  response_sha256 bytea NOT NULL CHECK (octet_length(response_sha256)=32),
  evidence_classification text NOT NULL CHECK (char_length(btrim(evidence_classification)) BETWEEN 1 AND 100),
  assurance_note text NOT NULL CHECK (char_length(btrim(assurance_note)) BETWEEN 1 AND 240),
  received_at timestamptz NOT NULL,
  ingested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  request_method text NOT NULL CHECK (request_method IN ('GET','POST')),
  request_path text NOT NULL CHECK (char_length(request_path) BETWEEN 1 AND 200 AND request_path LIKE '/%' AND position('?' in request_path)=0),
  response_http_status integer NOT NULL CHECK (response_http_status BETWEEN 100 AND 599),
  response_content_type text CHECK (response_content_type IS NULL OR char_length(response_content_type) BETWEEN 1 AND 120),
  credential_key_fingerprint text NOT NULL CHECK (credential_key_fingerprint ~ '^sha256:[0-9a-f]{64}$'),
  request_body_sha256 bytea CHECK (request_body_sha256 IS NULL OR octet_length(request_body_sha256)=32),
  request_auth_scheme text NOT NULL CHECK (request_auth_scheme IN ('hmac-sha256','bearer','basic','none','unknown')),
  request_hmac_key_fingerprint text CHECK (request_hmac_key_fingerprint IS NULL OR request_hmac_key_fingerprint ~ '^sha256:[0-9a-f]{64}$'),
  response_signature_status text NOT NULL CHECK (response_signature_status IN ('not_documented','absent','verified','invalid','not_checked')),
  provider_order_uuid uuid,
  provider_error_code text CHECK (provider_error_code IS NULL OR (char_length(provider_error_code) BETWEEN 1 AND 40 AND provider_error_code ~ '^[A-Za-z0-9_-]+$')),
  provider_error_message_redacted text CHECK (provider_error_message_redacted IS NULL OR char_length(provider_error_message_redacted) BETWEEN 1 AND 240),
  CONSTRAINT exact_attempt_fk FOREIGN KEY (supplier_attempt_id,order_id,supplier_id)
    REFERENCES homscard_ingest_test.baran_supplier_order_attempts(id,order_id,supplier_id) ON DELETE RESTRICT,
  UNIQUE (supplier_attempt_id,response_sha256)
);
ALTER TABLE homscard_ingest_test.baran_owner_supplier_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE homscard_ingest_test.baran_owner_supplier_evidence FORCE ROW LEVEL SECURITY;

CREATE FUNCTION homscard_ingest_test.reject_evidence_mutation()
RETURNS trigger LANGUAGE plpgsql SET search_path=''
AS $trigger$
BEGIN
  RAISE EXCEPTION 'evidence is append-only';
END
$trigger$;
CREATE TRIGGER evidence_append_only
BEFORE UPDATE OR DELETE ON homscard_ingest_test.baran_owner_supplier_evidence
FOR EACH ROW EXECUTE FUNCTION homscard_ingest_test.reject_evidence_mutation();

\ir /tmp/homscard-evidence-ingest-rpc.sql

DO $fixtures$
BEGIN
  INSERT INTO homscard_ingest_test.orders(id)
  VALUES ('11111111-1111-4111-8111-111111111111');
  INSERT INTO homscard_ingest_test.baran_supplier_order_attempts(id,order_id,supplier_id,supplier_order_uuid)
  VALUES (
    '33333333-3333-4333-8333-333333333333',
    '11111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-8222-222222222222',
    '44444444-4444-4444-8444-444444444444'
  );
END
$fixtures$;

DO $acl$
DECLARE v_owner text; v_login boolean; v_bypass boolean; v_definer boolean; v_wrapper_definer boolean;
BEGIN
  SELECT pg_catalog.pg_get_userbyid(p.proowner), r.rolcanlogin, r.rolbypassrls, p.prosecdef
  INTO v_owner,v_login,v_bypass,v_definer
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_roles r ON r.oid=p.proowner
  WHERE p.oid='homscard_ingest_test.baran_homscard_evidence_ingest_internal(jsonb)'::regprocedure;
  IF v_owner <> 'baran_homscard_evidence_ingest_exec' OR v_login OR v_bypass OR NOT v_definer THEN
    RAISE EXCEPTION 'private ingest implementation must use dedicated NOLOGIN NOBYPASSRLS definer';
  END IF;
  SELECT p.prosecdef INTO v_wrapper_definer
  FROM pg_catalog.pg_proc p
  WHERE p.oid='public.baran_homscard_evidence_ingest(jsonb)'::regprocedure;
  IF v_wrapper_definer THEN
    RAISE EXCEPTION 'public PostgREST wrapper must remain SECURITY INVOKER';
  END IF;
  IF pg_catalog.pg_has_role('service_role','baran_homscard_evidence_ingest_exec','MEMBER') THEN
    RAISE EXCEPTION 'service_role must not be a member of the ingest executor role';
  END IF;
  IF NOT has_column_privilege('baran_homscard_evidence_ingest_exec','homscard_ingest_test.baran_owner_supplier_evidence','supplier_attempt_id','SELECT')
     OR NOT has_column_privilege('baran_homscard_evidence_ingest_exec','homscard_ingest_test.baran_owner_supplier_evidence','response_sha256','SELECT')
     OR has_column_privilege('baran_homscard_evidence_ingest_exec','homscard_ingest_test.baran_owner_supplier_evidence','provider_status','SELECT')
     OR NOT has_column_privilege('baran_homscard_evidence_ingest_exec','homscard_ingest_test.baran_owner_supplier_evidence','order_id','INSERT')
     OR has_column_privilege('baran_homscard_evidence_ingest_exec','homscard_ingest_test.baran_owner_supplier_evidence','id','INSERT')
     OR has_column_privilege('baran_homscard_evidence_ingest_exec','homscard_ingest_test.baran_owner_supplier_evidence','provider_status','UPDATE') THEN
    RAISE EXCEPTION 'executor table privileges exceed the minimal insert/conflict-key contract';
  END IF;
  IF NOT has_function_privilege('service_role','homscard_ingest_test.baran_homscard_evidence_ingest_internal(jsonb)','EXECUTE')
     OR NOT has_schema_privilege('service_role','private','USAGE')
     OR NOT has_function_privilege('service_role','public.baran_homscard_evidence_ingest(jsonb)','EXECUTE')
     OR has_function_privilege('anon','public.baran_homscard_evidence_ingest(jsonb)','EXECUTE')
     OR has_function_privilege('authenticated','public.baran_homscard_evidence_ingest(jsonb)','EXECUTE')
     OR has_table_privilege('service_role','homscard_ingest_test.baran_owner_supplier_evidence','SELECT')
     OR has_table_privilege('service_role','homscard_ingest_test.baran_owner_supplier_evidence','INSERT')
     OR has_table_privilege('service_role','homscard_ingest_test.baran_supplier_order_attempts','SELECT') THEN
    RAISE EXCEPTION 'application ACL is broader than the intended boundary';
  END IF;
END
$acl$;

SELECT pg_catalog.set_config('request.jwt.claim.role','service_role',true);
SET LOCAL ROLE service_role;

DO $ingest$
DECLARE
  v_candidate jsonb;
  v_result text;
  v_failed boolean;
BEGIN
  v_candidate := pg_catalog.jsonb_build_object(
    'order_id','11111111-1111-4111-8111-111111111111',
    'supplier_id','22222222-2222-4222-8222-222222222222',
    'supplier_attempt_id','33333333-3333-4333-8333-333333333333',
    'supplier','homscard',
    'provider_order_reference',NULL,
    'provider_event_id',NULL,
    'provider_status','cancelled',
    'provider_amount',NULL,
    'provider_currency',NULL,
    'provider_quantity',NULL,
    'provider_created_at',NULL,
    'response_sha256',pg_catalog.chr(92)||'x'||pg_catalog.repeat('a',64),
    'evidence_classification','homscard_cancelled_response',
    'assurance_note','Exact supplier UUID matched a cancelled status; this is evidence only, not an automatic refund command.',
    'received_at','2026-12-19T18:00:00Z',
    'request_method','GET',
    'request_path','/check.php',
    'response_http_status',200,
    'response_content_type','application/json',
    'credential_key_fingerprint','sha256:'||pg_catalog.repeat('b',64),
    'request_body_sha256',NULL,
    'request_auth_scheme','unknown',
    'request_hmac_key_fingerprint',NULL,
    'response_signature_status','not_documented',
    'provider_order_uuid','44444444-4444-4444-8444-444444444444',
    'provider_error_code',NULL,
    'provider_error_message_redacted',NULL
  );

  v_result := public.baran_homscard_evidence_ingest(v_candidate);
  IF v_result <> 'inserted' THEN RAISE EXCEPTION 'first write should insert'; END IF;

  v_result := public.baran_homscard_evidence_ingest(v_candidate);
  IF v_result <> 'duplicate' THEN RAISE EXCEPTION 'same attempt+digest replay must be a no-op'; END IF;

  v_candidate := pg_catalog.jsonb_set(v_candidate,'{provider_order_reference}',pg_catalog.to_jsonb('hc-lowercase-01'::text));
  v_candidate := pg_catalog.jsonb_set(v_candidate,'{response_sha256}',pg_catalog.to_jsonb(pg_catalog.chr(92)||'x'||pg_catalog.repeat('c',64)));
  v_result := public.baran_homscard_evidence_ingest(v_candidate);
  IF v_result <> 'inserted' THEN RAISE EXCEPTION 'case-insensitive HC reference accepted by adapter must be accepted by RPC'; END IF;

  v_candidate := pg_catalog.jsonb_set(v_candidate,'{response_sha256}',pg_catalog.to_jsonb(pg_catalog.chr(92)||'x'||pg_catalog.repeat('d',64)));
  v_result := public.baran_homscard_evidence_ingest(v_candidate);
  IF v_result <> 'inserted' THEN RAISE EXCEPTION 'different response digest should append another event'; END IF;

  v_failed := false;
  BEGIN
    PERFORM public.baran_homscard_evidence_ingest(v_candidate || '{"unapproved_raw_payload":"must reject"}'::jsonb);
  EXCEPTION WHEN OTHERS THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'unknown candidate keys must be rejected'; END IF;

  v_failed := false;
  BEGIN
    PERFORM public.baran_homscard_evidence_ingest(pg_catalog.jsonb_set(v_candidate,'{request_path}',pg_catalog.to_jsonb('/check.php?uuid=secret'::text)));
  EXCEPTION WHEN OTHERS THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'query-string request paths must be rejected'; END IF;

  v_failed := false;
  BEGIN
    PERFORM public.baran_homscard_evidence_ingest(pg_catalog.jsonb_set(v_candidate,'{supplier_attempt_id}',pg_catalog.to_jsonb('99999999-9999-4999-8999-999999999999'::text)));
  EXCEPTION WHEN OTHERS THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'wrong attempt identity must be rejected'; END IF;

  v_failed := false;
  BEGIN
    PERFORM public.baran_homscard_evidence_ingest(pg_catalog.jsonb_set(v_candidate,'{request_method}',pg_catalog.to_jsonb('POST'::text)));
  EXCEPTION WHEN OTHERS THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'method/path mismatch must be rejected'; END IF;

  v_failed := false;
  BEGIN
    PERFORM public.baran_homscard_evidence_ingest(pg_catalog.jsonb_set(v_candidate,'{provider_error_message_redacted}',pg_catalog.to_jsonb('raw provider message with possible secrets'::text)));
  EXCEPTION WHEN OTHERS THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'unreviewed free-form provider message must be rejected'; END IF;

  -- Direct table access is not available even to the server role.
  v_failed := false;
  BEGIN
    PERFORM 1 FROM homscard_ingest_test.baran_owner_supplier_evidence;
  EXCEPTION WHEN insufficient_privilege THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'service_role direct SELECT must be denied'; END IF;

  v_failed := false;
  BEGIN
    INSERT INTO homscard_ingest_test.baran_owner_supplier_evidence DEFAULT VALUES;
  EXCEPTION WHEN insufficient_privilege THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'service_role direct INSERT must be denied'; END IF;

  v_failed := false;
  BEGIN
    PERFORM 1 FROM homscard_ingest_test.baran_supplier_order_attempts;
  EXCEPTION WHEN insufficient_privilege THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'service_role direct attempt SELECT must be denied'; END IF;

  PERFORM pg_catalog.set_config('request.jwt.claim.role','authenticated',true);
  v_failed := false;
  BEGIN
    PERFORM public.baran_homscard_evidence_ingest(v_candidate);
  EXCEPTION WHEN insufficient_privilege THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'non-service JWT claim must be rejected'; END IF;
  PERFORM pg_catalog.set_config('request.jwt.claim.role','service_role',true);
END
$ingest$;

RESET ROLE;

DO $assertions$
BEGIN
  IF (SELECT count(*) FROM homscard_ingest_test.baran_owner_supplier_evidence) <> 3 THEN
    RAISE EXCEPTION 'expected three append-only events after one replay and two new digests';
  END IF;
  BEGIN
    UPDATE homscard_ingest_test.baran_owner_supplier_evidence SET provider_status='pending';
    RAISE EXCEPTION 'update unexpectedly succeeded';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM='update unexpectedly succeeded' THEN RAISE; END IF;
  END;
  BEGIN
    DELETE FROM homscard_ingest_test.baran_owner_supplier_evidence;
    RAISE EXCEPTION 'delete unexpectedly succeeded';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM='delete unexpectedly succeeded' THEN RAISE; END IF;
  END;
END
$assertions$;

SELECT 'PASS isolated HomsCard ingest RPC ACL, exact identity, allowlist, idempotency, append-only' AS result;
ROLLBACK;
