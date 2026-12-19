-- MANUAL TEST-ENVIRONMENT SMOKE ONLY.
-- Run only against Baran-Restore-Test as the trusted postgres migration/test role.
-- All synthetic operations and temporary DDL are rolled back at the end.
-- Current hardened contract: authenticated + exact owner JWT subject; service_role/anon denied.
BEGIN;

DO $preflight$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM auth.users
    WHERE id = '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid
  ) THEN
    RAISE EXCEPTION 'TEST ENVIRONMENT OWNER USER IS MISSING';
  END IF;
  IF (SELECT rolcanlogin OR rolbypassrls FROM pg_catalog.pg_roles WHERE rolname='baran_owner_evidence_exec') THEN
    RAISE EXCEPTION 'EXECUTOR ROLE MUST BE NOLOGIN NOBYPASSRLS';
  END IF;
  IF has_table_privilege('service_role','private.baran_owner_supplier_evidence','SELECT')
     OR has_table_privilege('authenticated','private.baran_owner_supplier_evidence','SELECT')
     OR NOT has_function_privilege('authenticated','public.baran_owner_evidence_read_gateway(uuid,text,uuid,uuid)','EXECUTE')
     OR has_function_privilege('service_role','public.baran_owner_evidence_read_gateway(uuid,text,uuid,uuid)','EXECUTE')
     OR has_function_privilege('anon','public.baran_owner_evidence_read_gateway(uuid,text,uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'APPLICATION ROLE ACL DOES NOT MATCH OWNER-JWT CONTRACT';
  END IF;
END
$preflight$;

-- Orphan evidence must be rejected by the order and exact supplier-attempt linkage FKs.
DO $foreign_key_test$
BEGIN
  BEGIN
    INSERT INTO private.baran_owner_supplier_evidence(
      order_id,supplier_id,supplier_attempt_id,supplier,provider_status,
      response_sha256,evidence_classification,assurance_note,received_at,
      request_method,request_path,response_http_status,credential_key_fingerprint,request_auth_scheme
    ) VALUES (
      'd1000000-0000-4000-8000-000000000001',
      'd3000000-0000-4000-8000-000000000001',
      'd4000000-0000-4000-8000-000000000001',
      'homscard','rejected',
      pg_catalog.decode(pg_catalog.repeat('a',64),'hex'),
      'provider_rejection_response',
      'Authenticated HTTPS response; provider signature not documented',
      pg_catalog.clock_timestamp(),
      'POST','/check.php',200,'sha256:'||pg_catalog.repeat('d',64),'hmac-sha256'
    );
    RAISE EXCEPTION 'TEST FAIL: orphan evidence insert succeeded';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
END
$foreign_key_test$;

-- Isolate the test-only rate window inside this rollback-only transaction.
DELETE FROM private.baran_owner_evidence_rate_state
WHERE actor_id='7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid;

-- Establish the same owner JWT claims that PostgREST supplies for a real owner session.
SELECT pg_catalog.set_config('request.jwt.claim.role','authenticated',true);
SELECT pg_catalog.set_config('request.jwt.claim.sub','7c6f69ed-7786-43ce-b340-78c4c1f9a4d7',true);
SELECT pg_catalog.set_config(
  'request.jwt.claims',
  '{"role":"authenticated","sub":"7c6f69ed-7786-43ce-b340-78c4c1f9a4d7"}',
  true
);
SET LOCAL ROLE authenticated;

DO $owner_gateway_tests$
DECLARE v jsonb;
BEGIN
  v := public.baran_owner_evidence_read_gateway(
    '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-ZERO-1',
    'd1000000-0000-4000-8000-000000000001','e2000000-0000-4000-8000-000000000001'
  );
  IF v->>'outcome' <> 'zero_rows' OR v->>'audit_persisted' <> 'true'
     OR pg_catalog.jsonb_array_length(v->'events') <> 0 THEN
    RAISE EXCEPTION 'TEST FAIL: owner zero-row read was not audited';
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
    '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-ZERO-2',
    'd1000000-0000-4000-8000-000000000001','e2000000-0000-4000-8000-000000000002'
  );
  IF v->>'outcome' <> 'zero_rows' THEN RAISE EXCEPTION 'TEST FAIL: second owner read failed'; END IF;

  v := public.baran_owner_evidence_read_gateway(
    '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-ZERO-3',
    'd1000000-0000-4000-8000-000000000001','e2000000-0000-4000-8000-000000000003'
  );
  IF v->>'outcome' <> 'zero_rows' THEN RAISE EXCEPTION 'TEST FAIL: third owner read failed'; END IF;

  v := public.baran_owner_evidence_read_gateway(
    '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-LIMIT',
    'd1000000-0000-4000-8000-000000000001','e2000000-0000-4000-8000-000000000004'
  );
  IF v->>'outcome' <> 'rate_limited' OR pg_catalog.jsonb_array_length(v->'events') <> 0 THEN
    RAISE EXCEPTION 'TEST FAIL: rate limit did not fail closed';
  END IF;
END
$owner_gateway_tests$;
RESET ROLE;

-- A different authenticated subject cannot impersonate the owner, even with owner actor_id.
SELECT pg_catalog.set_config('request.jwt.claim.role','authenticated',true);
SELECT pg_catalog.set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
SELECT pg_catalog.set_config(
  'request.jwt.claims',
  '{"role":"authenticated","sub":"11111111-1111-4111-8111-111111111111"}',
  true
);
SET LOCAL ROLE authenticated;
DO $non_owner$
BEGIN
  BEGIN
    PERFORM public.baran_owner_evidence_read_gateway(
      '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-NON-OWNER',
      'd1000000-0000-4000-8000-000000000001','e2000000-0000-4000-8000-000000000005'
    );
    RAISE EXCEPTION 'TEST FAIL: non-owner authenticated user invoked RPC';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM 1 FROM private.baran_owner_supplier_evidence;
    RAISE EXCEPTION 'TEST FAIL: authenticated role read private evidence';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END
$non_owner$;
RESET ROLE;

-- Neither service_role nor anon may execute the RPC or directly read private evidence.
SET LOCAL ROLE service_role;
DO $service_role_denied$
BEGIN
  BEGIN
    PERFORM public.baran_owner_evidence_read_gateway(
      '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-SERVICE-ROLE',
      'd1000000-0000-4000-8000-000000000001','e2000000-0000-4000-8000-000000000006'
    );
    RAISE EXCEPTION 'TEST FAIL: service_role executed owner RPC';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM 1 FROM private.baran_owner_supplier_evidence;
    RAISE EXCEPTION 'TEST FAIL: service_role read private evidence';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END
$service_role_denied$;
RESET ROLE;

SET LOCAL ROLE anon;
DO $anon_denied$
BEGIN
  BEGIN
    PERFORM public.baran_owner_evidence_read_gateway(
      '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7','CASE-ANON',
      'd1000000-0000-4000-8000-000000000001','e2000000-0000-4000-8000-000000000007'
    );
    RAISE EXCEPTION 'TEST FAIL: anon executed owner RPC';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END
$anon_denied$;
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
    DELETE FROM private.baran_owner_evidence_access_audit
    WHERE request_id='e2000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'TEST FAIL: audit delete succeeded';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'TEST FAIL: audit delete succeeded' THEN RAISE; END IF;
  END;
END
$audit_tests$;

-- Inject an audit-storage failure. The failed RPC statement must roll back its rate update.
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

-- Restore owner claims and attempt one more call that fails at the audit insert.
SELECT pg_catalog.set_config('request.jwt.claim.role','authenticated',true);
SELECT pg_catalog.set_config('request.jwt.claim.sub','7c6f69ed-7786-43ce-b340-78c4c1f9a4d7',true);
SELECT pg_catalog.set_config(
  'request.jwt.claims',
  '{"role":"authenticated","sub":"7c6f69ed-7786-43ce-b340-78c4c1f9a4d7"}',
  true
);
SET LOCAL ROLE authenticated;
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
  IF NOT EXISTS (
    SELECT 1 FROM private.baran_owner_evidence_rate_state
    WHERE actor_id='7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid
      AND request_count=3
  ) THEN
    RAISE EXCEPTION 'TEST FAIL: audit failure did not roll back rate-state update';
  END IF;
END
$rollback_check$;

SELECT 'PASS hardened owner-JWT smoke; synthetic rows, rate state, and DDL roll back' AS result;
ROLLBACK;
