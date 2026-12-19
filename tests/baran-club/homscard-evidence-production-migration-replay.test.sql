-- Integration contract test against the complete repository migration chain.
-- Run only against the disposable Supabase local database created by CI.
-- This test creates and rolls back synthetic rows; it never touches hosted BARAN.
\set ON_ERROR_STOP on
BEGIN;

-- Disable application triggers only while creating minimal FK-valid fixture rows.
-- Constraint definitions remain present; the transaction is rolled back below.
SET LOCAL session_replication_role = replica;

INSERT INTO auth.users (id, email)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'homscard-migration-replay@example.invalid')
ON CONFLICT (id) DO NOTHING;

DO $supplier$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.suppliers
    WHERE pg_catalog.lower(pg_catalog.btrim(name)) = 'homscard'
  ) THEN
    INSERT INTO public.suppliers (id, name, is_active)
    VALUES ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'HomsCard', true);
  END IF;
END
$supplier$;

INSERT INTO public.orders (id, user_id, product_code)
VALUES (
  'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'MIGRATION_REPLAY_EVIDENCE_FIXTURE'
)
ON CONFLICT (id) DO NOTHING;

SELECT id AS homscard_supplier_id
FROM public.suppliers
WHERE pg_catalog.lower(pg_catalog.btrim(name)) = 'homscard'
ORDER BY created_at, id
LIMIT 1
\gset

INSERT INTO private.baran_supplier_order_attempts (
  id, order_id, supplier_id, attempt_number, idempotency_key,
  attempt_status, supplier_order_uuid
) VALUES (
  'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  :'homscard_supplier_id'::uuid,
  1,
  'migration-replay-evidence-fixture',
  'sent',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
)
ON CONFLICT (id) DO NOTHING;

SET LOCAL session_replication_role = origin;

-- Exercise the real public RPC as service_role, with the same JWT role claim
-- that PostgREST supplies. The internal SECURITY DEFINER function must run
-- under its dedicated NOLOGIN/NOBYPASSRLS executor and obey forced RLS.
CREATE TEMP TABLE _homscard_ingest_results (result text);
GRANT INSERT ON _homscard_ingest_results TO service_role;

SET LOCAL ROLE service_role;
SET LOCAL request.jwt.claim.role = 'service_role';

INSERT INTO pg_temp._homscard_ingest_results
SELECT public.baran_homscard_evidence_ingest(jsonb_build_object(
  'order_id', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  'supplier_id', :'homscard_supplier_id'::uuid,
  'supplier_attempt_id', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  'supplier', 'homscard',
  'provider_order_reference', NULL,
  'provider_event_id', NULL,
  'provider_status', 'cancelled',
  'provider_amount', NULL,
  'provider_currency', NULL,
  'provider_quantity', NULL,
  'provider_created_at', NULL,
  'response_sha256', pg_catalog.chr(92) || 'x' || pg_catalog.repeat('a', 64),
  'evidence_classification', 'homscard_cancelled_response',
  'assurance_note', 'Exact supplier UUID matched a cancelled status; this is evidence only, not an automatic refund command.',
  'received_at', pg_catalog.now(),
  'request_method', 'GET',
  'request_path', '/check.php',
  'response_http_status', 200,
  'response_content_type', 'application/json',
  'credential_key_fingerprint', 'sha256:' || pg_catalog.repeat('b', 64),
  'request_body_sha256', NULL,
  'request_auth_scheme', 'unknown',
  'request_hmac_key_fingerprint', NULL,
  'response_signature_status', 'not_documented',
  'provider_order_uuid', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  'provider_error_code', NULL,
  'provider_error_message_redacted', NULL
));

INSERT INTO pg_temp._homscard_ingest_results
SELECT public.baran_homscard_evidence_ingest(jsonb_build_object(
  'order_id', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  'supplier_id', :'homscard_supplier_id'::uuid,
  'supplier_attempt_id', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  'supplier', 'homscard',
  'provider_order_reference', NULL,
  'provider_event_id', NULL,
  'provider_status', 'cancelled',
  'provider_amount', NULL,
  'provider_currency', NULL,
  'provider_quantity', NULL,
  'provider_created_at', NULL,
  'response_sha256', pg_catalog.chr(92) || 'x' || pg_catalog.repeat('a', 64),
  'evidence_classification', 'homscard_cancelled_response',
  'assurance_note', 'Exact supplier UUID matched a cancelled status; this is evidence only, not an automatic refund command.',
  'received_at', pg_catalog.now(),
  'request_method', 'GET',
  'request_path', '/check.php',
  'response_http_status', 200,
  'response_content_type', 'application/json',
  'credential_key_fingerprint', 'sha256:' || pg_catalog.repeat('b', 64),
  'request_body_sha256', NULL,
  'request_auth_scheme', 'unknown',
  'request_hmac_key_fingerprint', NULL,
  'response_signature_status', 'not_documented',
  'provider_order_uuid', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  'provider_error_code', NULL,
  'provider_error_message_redacted', NULL
));

RESET ROLE;

DO $assertions$
DECLARE
  v_count integer;
  v_internal_owner text;
  v_results text[];
BEGIN
  SELECT array_agg(result ORDER BY ctid) INTO v_results
  FROM pg_temp._homscard_ingest_results;
  IF v_results IS DISTINCT FROM ARRAY['inserted','duplicate']::text[] THEN
    RAISE EXCEPTION 'unexpected ingest/replay results: %', v_results;
  END IF;

  SELECT count(*) INTO v_count
  FROM private.baran_owner_supplier_evidence
  WHERE supplier_attempt_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
    AND response_sha256 = decode(repeat('a', 64), 'hex');
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'expected one evidence row after duplicate replay, got %', v_count;
  END IF;

  -- The live BARAN migration history already grants service_role access to the
  -- supplier-attempt table. This candidate must not grant direct access to the
  -- newly created evidence table; the existing attempt-table grants are checked
  -- for before/after equality by the workflow.
  IF has_table_privilege('service_role', 'private.baran_owner_supplier_evidence', 'SELECT')
     OR has_table_privilege('service_role', 'private.baran_owner_supplier_evidence', 'INSERT') THEN
    RAISE EXCEPTION 'service_role has direct evidence-table access outside the RPC boundary';
  END IF;

  IF NOT has_function_privilege(
    'service_role', 'public.baran_homscard_evidence_ingest(jsonb)', 'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'service_role cannot execute the public ingestion RPC';
  END IF;

  SELECT pg_catalog.pg_get_userbyid(p.proowner) INTO v_internal_owner
  FROM pg_catalog.pg_proc p
  WHERE p.oid = 'private.baran_homscard_evidence_ingest_internal(jsonb)'::regprocedure;
  IF v_internal_owner <> 'baran_homscard_evidence_ingest_exec' THEN
    RAISE EXCEPTION 'internal RPC has unexpected owner: %', v_internal_owner;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles
    WHERE rolname = 'baran_homscard_evidence_ingest_exec'
      AND NOT rolcanlogin AND NOT rolbypassrls
  ) THEN
    RAISE EXCEPTION 'ingestion executor must be NOLOGIN and NOBYPASSRLS';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    WHERE c.oid = 'private.baran_owner_supplier_evidence'::regclass
      AND c.relrowsecurity AND c.relforcerowsecurity
  ) THEN
    RAISE EXCEPTION 'evidence table must have forced RLS';
  END IF;
END
$assertions$;

SELECT 'PASS full migration replay + actual-schema evidence RPC + idempotency + privilege boundary'
  AS result;
ROLLBACK;
