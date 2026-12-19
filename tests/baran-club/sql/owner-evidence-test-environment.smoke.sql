-- MANUAL TEST-ENVIRONMENT SMOKE ONLY.
-- Run only against Baran-Restore-Test as the trusted postgres migration/test role.
-- Every synthetic row and DDL test below is rolled back at the end.
BEGIN;

DO $preflight$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM auth.users
    WHERE id = '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid
  ) THEN
    RAISE EXCEPTION 'TEST ENVIRONMENT OWNER USER IS MISSING';
  END IF;
  IF (SELECT rolcanlogin OR rolbypassrls FROM pg_roles WHERE rolname='baran_owner_evidence_exec') THEN
    RAISE EXCEPTION 'EXECUTOR ROLE MUST BE NOLOGIN NOBYPASSRLS';
  END IF;
  IF has_table_privilege('service_role','private.baran_owner_supplier_evidence','SELECT')
     OR has_table_privilege('authenticated','private.baran_owner_supplier_evidence','SELECT')
     OR has_function_privilege('authenticated','public.baran_owner_evidence_read_gateway(uuid,text,uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'APPLICATION ROLE HAS EXCESS EVIDENCE PRIVILEGES';
  END IF;
END
$preflight$;

-- Insert disposable parent rows with user triggers disabled so no order notifications,
-- loyalty hooks, or financial side effects run. The whole script rolls back.
ALTER TABLE public.orders DISABLE TRIGGER USER;
INSERT INTO public.orders(id,user_id,product_code,quantity,status)
VALUES (
  'd1000000-0000-4000-8000-000000000001',
  '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7',
  'TEST_OWNER_EVIDENCE_FIXTURE',
  1,
  'failed'
);
ALTER TABLE public.orders ENABLE TRIGGER USER;

INSERT INTO private.baran_supplier_order_attempts(
  id,order_id,supplier_id,attempt_number,idempotency_key,attempt_status,
  supplier_reference,http_status,error_code,error_message,request_fingerprint,
  response_summary,started_at,completed_at,created_at
) VALUES (
  'd4000000-0000-4000-8000-000000000001',
  'd1000000-0000-4000-8000-000000000001',
  'd3000000-0000-4000-8000-000000000001',
  1,
  'TEST-OWNER-EVIDENCE-ATTEMPT-01',
  'failed',
  'HC-TEST-ORDER-01',
  200,
  '114',
  'Provider rejected request; amount not present in response',
  'sha256:'||pg_catalog.repeat('b',64),
  '{}'::jsonb,
  '2026-12-19T10:00:00Z',
  '2026-12-19T10:00:02Z',
  '2026-12-19T10:00:00Z'
);

INSERT INTO private.baran_owner_supplier_evidence(
  id,order_id,supplier_id,supplier_attempt_id,supplier,
  provider_order_reference,provider_order_uuid,provider_event_id,
  provider_error_code,provider_error_message_redacted,
  provider_status,provider_amount,provider_currency,provider_quantity,provider_created_at,
  response_sha256,evidence_classification,assurance_note,received_at,ingested_at,
  request_method,request_path,response_http_status,response_content_type,credential_key_fingerprint,
  request_body_sha256,request_auth_scheme,request_hmac_key_fingerprint,response_signature_status
) VALUES (
  'd2000000-0000-4000-8000-000000000001',
  'd1000000-0000-4000-8000-000000000001',
  'd3000000-0000-4000-8000-000000000001',
  'd4000000-0000-4000-8000-000000000001',
  'homscard',
  'HC-TEST-ORDER-01','d5000000-0000-4000-8000-000000000001','HC-EVENT-01',
  '114','Provider rejected request; amount not present in response',
  'rejected',NULL,NULL,1,NULL,
  pg_catalog.decode(pg_catalog.repeat('a',64),'hex'),
  'provider_rejection_response',
  'Authenticated HTTPS response; provider signature not documented',
  '2026-12-19T10:00:01Z','2026-12-19T10:00:02Z',
  'POST','/check.php',200,'application/json',
  'sha256:'||pg_catalog.repeat('d',64),
  pg_catalog.decode(pg_catalog.repeat('b',64),'hex'),
  'hmac-sha256','sha256:'||pg_catalog.repeat('c',64),'not_documented'
);

SET LOCAL ROLE service_role;
SELECT pg_catalog.set_config('request.jwt.claim.role','service_role',true);

DO $gateway_tests$
DECLARE v jsonb;
BEGIN
  v := public.baran_owner_evidence_read_gateway(
    '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-SUCCESS',
    'd1000000-0000-4000-8000-000000000001','e2000000-0000-4000-8000-000000000001'
  );
  IF v->>'outcome' <> 'success' OR v->>'audit_persisted' <> 'true'
     OR pg_catalog.jsonb_array_length(v->'events') <> 1
     OR v->'events'->0->>'provider_error_code' <> '114'
     OR v->'events'->0->>'provider_amount' IS NOT NULL
     OR v->'events'->0->>'provider_currency' IS NOT NULL
     OR v->'events'->0->>'request_path' <> '/check.php'
     OR v->'events'->0->>'response_signature_status' <> 'not_documented'
     OR (v->'events'->0) ? 'raw_response'
     OR (v->'events'->0) ? 'player_id'
     OR (v->'events'->0) ? 'api_token' THEN
    RAISE EXCEPTION 'TEST FAIL: owner evidence allowlist failed';
  END IF;

  BEGIN
    PERFORM public.baran_owner_evidence_read_gateway(
      '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-DUPLICATE',
      'd1000000-0000-4000-8000-000000000001','e2000000-0000-4000-8000-000000000001'
    );
    RAISE EXCEPTION 'TEST FAIL: duplicate request ID accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;

  v := public.baran_owner_evidence_read_gateway(
    '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-ZERO',
    'd1000000-0000-4000-8000-000000000099','e2000000-0000-4000-8000-000000000002'
  );
  IF v->>'outcome' <> 'zero_rows' OR pg_catalog.jsonb_array_length(v->'events') <> 0 THEN
    RAISE EXCEPTION 'TEST FAIL: zero-row audit failed';
  END IF;

  v := public.baran_owner_evidence_read_gateway(
    '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-THIRD',
    'd1000000-0000-4000-8000-000000000001','e2000000-0000-4000-8000-000000000003'
  );
  IF v->>'outcome' <> 'success' THEN RAISE EXCEPTION 'TEST FAIL: third allowed read failed'; END IF;

  v := public.baran_owner_evidence_read_gateway(
    '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-LIMIT',
    'd1000000-0000-4000-8000-000000000001','e2000000-0000-4000-8000-000000000004'
  );
  IF v->>'outcome' <> 'rate_limited' OR pg_catalog.jsonb_array_length(v->'events') <> 0 THEN
    RAISE EXCEPTION 'TEST FAIL: rate limit did not fail closed';
  END IF;

  BEGIN
    PERFORM public.baran_owner_evidence_read_gateway(
      'a1b2c3d4-e5f6-4789-8abc-1234567890ab','CASE-NON-OWNER',
      'd1000000-0000-4000-8000-000000000001','e2000000-0000-4000-8000-000000000005'
    );
    RAISE EXCEPTION 'TEST FAIL: non-owner actor accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;

  PERFORM pg_catalog.set_config('request.jwt.claim.role','authenticated',true);
  BEGIN
    PERFORM public.baran_owner_evidence_read_gateway(
      '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-WRONG-ROLE',
      'd1000000-0000-4000-8000-000000000001','e2000000-0000-4000-8000-000000000006'
    );
    RAISE EXCEPTION 'TEST FAIL: wrong JWT role accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    PERFORM 1 FROM private.baran_owner_supplier_evidence;
    RAISE EXCEPTION 'TEST FAIL: service_role direct evidence access succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END
$gateway_tests$;

RESET ROLE;

DO $audit_tests$
BEGIN
  IF (SELECT count(*) FROM private.baran_owner_evidence_access_audit) <> 4 THEN
    RAISE EXCEPTION 'TEST FAIL: expected 4 audited owner reads';
  END IF;
  IF EXISTS (
    SELECT 1 FROM private.baran_owner_evidence_access_audit
    WHERE purpose <> 'supplier_recovery_review'
  ) THEN
    RAISE EXCEPTION 'TEST FAIL: fixed audit purpose missing';
  END IF;

  BEGIN
    UPDATE private.baran_owner_supplier_evidence SET provider_status='pending'
    WHERE id='d2000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'TEST FAIL: evidence update succeeded';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'TEST FAIL: evidence update succeeded' THEN RAISE; END IF;
  END;

  BEGIN
    DELETE FROM private.baran_owner_evidence_access_audit
    WHERE request_id='e2000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'TEST FAIL: audit delete succeeded';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'TEST FAIL: audit delete succeeded' THEN RAISE; END IF;
  END;
END
$audit_tests$;

SET LOCAL ROLE authenticated;
SELECT pg_catalog.set_config('request.jwt.claim.role','authenticated',true);
DO $auth_acl$
BEGIN
  BEGIN
    PERFORM public.baran_owner_evidence_read_gateway(
      '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-AUTHENTICATED',
      'd1000000-0000-4000-8000-000000000001','e2000000-0000-4000-8000-000000000007'
    );
    RAISE EXCEPTION 'TEST FAIL: authenticated role invoked owner RPC';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM 1 FROM private.baran_owner_supplier_evidence;
    RAISE EXCEPTION 'TEST FAIL: authenticated role read private evidence';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END
$auth_acl$;

RESET ROLE;

CREATE FUNCTION private.baran_owner_evidence_test_audit_failure()
RETURNS trigger LANGUAGE plpgsql SET search_path=''
AS $test$
BEGIN
  IF NEW.request_id = 'e3000000-0000-4000-8000-000000000002'::uuid THEN
    RAISE EXCEPTION 'synthetic audit storage failure';
  END IF;
  RETURN NEW;
END
$test$;
CREATE TRIGGER baran_owner_evidence_test_audit_failure
BEFORE INSERT ON private.baran_owner_evidence_access_audit
FOR EACH ROW EXECUTE FUNCTION private.baran_owner_evidence_test_audit_failure();

DELETE FROM private.baran_owner_evidence_rate_state
WHERE actor_id='7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid;

SET LOCAL ROLE service_role;
SELECT pg_catalog.set_config('request.jwt.claim.role','service_role',true);
DO $audit_failure$
BEGIN
  BEGIN
    PERFORM public.baran_owner_evidence_read_gateway(
      '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-AUDIT-FAIL',
      'd1000000-0000-4000-8000-000000000001','e3000000-0000-4000-8000-000000000002'
    );
    RAISE EXCEPTION 'TEST FAIL: audit failure returned evidence';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'TEST FAIL: audit failure returned evidence' THEN RAISE; END IF;
    IF SQLERRM <> 'synthetic audit storage failure' THEN RAISE; END IF;
  END;
END
$audit_failure$;
RESET ROLE;

DO $rollback_check$
BEGIN
  IF EXISTS (
    SELECT 1 FROM private.baran_owner_evidence_access_audit
    WHERE request_id='e3000000-0000-4000-8000-000000000002'
  ) THEN
    RAISE EXCEPTION 'TEST FAIL: audit failure left an audit row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM private.baran_owner_evidence_rate_state
    WHERE actor_id='7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid
  ) THEN
    RAISE EXCEPTION 'TEST FAIL: audit failure left rate state';
  END IF;
END
$rollback_check$;

SELECT 'PASS Baran-Restore-Test owner evidence gateway smoke; all synthetic data rolls back' AS result;
ROLLBACK;
