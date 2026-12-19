\\set ON_ERROR_STOP on
-- Disposable PostgreSQL integration test for the ACTUAL prototype migrations 003-008.
-- This does not connect to or modify either Supabase project.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE SCHEMA auth;
CREATE SCHEMA private;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE TABLE public.orders (id uuid PRIMARY KEY);
CREATE TABLE private.baran_supplier_order_attempts (
  id uuid PRIMARY KEY,
  order_id uuid NOT NULL,
  supplier_id uuid NOT NULL,
  UNIQUE (id, order_id, supplier_id)
);

\\ir ../../../prototypes/baran-club/sql/003_owner_evidence_read_gateway_test_only.sql
\\ir ../../../prototypes/baran-club/sql/004_owner_evidence_envelope_fields_test_only.sql
\\ir ../../../prototypes/baran-club/sql/005_owner_evidence_provider_details_test_only.sql
\\ir ../../../prototypes/baran-club/sql/006_owner_evidence_rate_clock_test_only.sql
\\ir ../../../prototypes/baran-club/sql/007_owner_evidence_order_attempt_linkage_test_only.sql
\\ir ../../../prototypes/baran-club/sql/008_owner_evidence_service_role_claim_compat_test_only.sql

INSERT INTO auth.users(id) VALUES
 ('7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'),
 ('11111111-1111-4111-8111-111111111111');
INSERT INTO public.orders(id)
VALUES ('d1000000-0000-4000-8000-000000000001');
INSERT INTO private.baran_supplier_order_attempts(id,order_id,supplier_id)
VALUES (
 'a1000000-0000-4000-8000-000000000001',
 'd1000000-0000-4000-8000-000000000001',
 'b1000000-0000-4000-8000-000000000001'
);
INSERT INTO private.baran_owner_supplier_evidence(
 order_id,supplier_id,supplier_attempt_id,supplier,provider_order_reference,
 provider_event_id,provider_status,provider_amount,provider_currency,
 provider_quantity,provider_created_at,response_sha256,evidence_classification,
 assurance_note,received_at,request_method,request_path,response_http_status,
 response_content_type,credential_key_fingerprint,request_body_sha256,
 request_auth_scheme,request_hmac_key_fingerprint,response_signature_status,
 provider_order_uuid,provider_error_code,provider_error_message_redacted
) VALUES (
 'd1000000-0000-4000-8000-000000000001',
 'b1000000-0000-4000-8000-000000000001',
 'a1000000-0000-4000-8000-000000000001',
 'homscard','HC-TEST-ORDER','HC-EVENT-1','cancelled',4.25,'USD',1,
 '2026-12-19T10:00:00Z',decode(repeat('a',64),'hex'),
 'provider_cancelled_order_return_signal',
 'Authenticated HTTPS response; provider signature not documented',
 '2026-12-19T10:00:01Z','POST','/v1/order/status',200,'application/json',
 'sha256:'||repeat('b',64),decode(repeat('c',64),'hex'),'hmac-sha256',
 'sha256:'||repeat('d',64),'not_documented',
 'c1000000-0000-4000-8000-000000000001','ORDER_CANCELLED',NULL
);

-- The hardened RPC must be owned by the restricted, non-login, non-BYPASSRLS role.
DO $assert$
DECLARE
  v_owner text;
  v_bypass boolean;
  v_login boolean;
BEGIN
  SELECT r.rolname,r.rolbypassrls,r.rolcanlogin
    INTO v_owner,v_bypass,v_login
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_roles r ON r.oid=p.proowner
  WHERE p.oid='public.baran_owner_evidence_read_gateway(uuid,text,uuid,uuid)'::regprocedure;
  IF v_owner <> 'baran_owner_evidence_exec' OR v_bypass OR v_login THEN
    RAISE EXCEPTION 'FAIL unsafe RPC owner role: owner %, bypass %, login %',v_owner,v_bypass,v_login;
  END IF;
END
$assert$;

-- Owner JWT: authenticated role + exact owner subject must return only the allowlisted evidence
-- and persist the access audit in the same RPC transaction.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.role','authenticated',false);
SELECT set_config('request.jwt.claim.sub','7c6f69ed-7786-43ce-b340-78c4c1f9a4d7',false);
SELECT set_config(
 'request.jwt.claims',
 '{"role":"authenticated","sub":"7c6f69ed-7786-43ce-b340-78c4c1f9a4d7"}',
 false
);
DO $assert$
DECLARE
  v_result jsonb;
BEGIN
  v_result := public.baran_owner_evidence_read_gateway(
    '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7',
    'CASE-REAL-MIGRATION-OWNER',
    'd1000000-0000-4000-8000-000000000001',
    'e1000000-0000-4000-8000-000000000001'
  );
  IF v_result->>'outcome' <> 'success'
     OR v_result->>'audit_persisted' <> 'true'
     OR jsonb_array_length(v_result->'events') <> 1
     OR v_result->'events'->0 ? 'provider_error_message_redacted' = false
     OR v_result->'events'->0->>'provider_error_message_redacted' IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL owner read did not return expected safe projection: %',v_result;
  END IF;
END
$assert$;

-- A non-owner authenticated user cannot use the RPC even when supplying the fixed owner actor ID.
SELECT set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
SELECT set_config(
 'request.jwt.claims',
 '{"role":"authenticated","sub":"11111111-1111-4111-8111-111111111111"}',
 false
);
DO $assert$
BEGIN
  BEGIN
    PERFORM public.baran_owner_evidence_read_gateway(
      '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7',
      'CASE-NON-OWNER',
      'd1000000-0000-4000-8000-000000000001',
      'e1000000-0000-4000-8000-000000000002'
    );
    RAISE EXCEPTION 'FAIL non-owner authenticated user invoked RPC';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$assert$;
RESET ROLE;

-- service_role and anon must not have EXECUTE, even though the earlier prototype migration granted it.
SET ROLE service_role;
DO $assert$
BEGIN
  BEGIN
    PERFORM public.baran_owner_evidence_read_gateway(
      '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7',
      'CASE-SERVICE-ROLE',
      'd1000000-0000-4000-8000-000000000001',
      'e1000000-0000-4000-8000-000000000003'
    );
    RAISE EXCEPTION 'FAIL service_role unexpectedly executed owner RPC';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$assert$;
RESET ROLE;

SET ROLE anon;
DO $assert$
BEGIN
  BEGIN
    PERFORM public.baran_owner_evidence_read_gateway(
      '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7',
      'CASE-ANON',
      'd1000000-0000-4000-8000-000000000001',
      'e1000000-0000-4000-8000-000000000004'
    );
    RAISE EXCEPTION 'FAIL anon unexpectedly executed owner RPC';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$assert$;
RESET ROLE;

-- Direct table reads stay private; only the narrow authenticated owner RPC is executable.
SET ROLE authenticated;
DO $assert$
BEGIN
  BEGIN
    PERFORM 1 FROM private.baran_owner_supplier_evidence;
    RAISE EXCEPTION 'FAIL authenticated role directly read private evidence';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$assert$;
RESET ROLE;

DO $assert$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM private.baran_owner_evidence_access_audit;
  IF n <> 1 THEN
    RAISE EXCEPTION 'FAIL expected exactly one committed owner audit row, got %',n;
  END IF;
  IF EXISTS (
    SELECT 1 FROM private.baran_owner_evidence_access_audit
    WHERE actor_id <> '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'
       OR result_kind <> 'success'
       OR event_count <> 1
  ) THEN
    RAISE EXCEPTION 'FAIL unexpected audit content';
  END IF;
END
$assert$;

SELECT 'PASS actual BARAN CLUB migrations 003-008 owner-RPC security integration' AS result;
