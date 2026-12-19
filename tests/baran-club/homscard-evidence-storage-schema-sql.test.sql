-- Disposable PostgreSQL contract test for the non-deployable storage schema candidate.
-- Uses a minimal fixture shaped from the production supplier lifecycle tables.
-- No BARAN project, live order, wallet, finance record, or supplier endpoint is touched.
\set ON_ERROR_STOP on
BEGIN;

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END
$roles$;

CREATE SCHEMA private;
CREATE TABLE public.orders (id uuid PRIMARY KEY);
CREATE TABLE public.suppliers (id uuid PRIMARY KEY, name text NOT NULL);
CREATE TABLE private.baran_supplier_order_attempts (
  id uuid PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  supplier_id uuid NOT NULL REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  supplier_order_uuid uuid NOT NULL,
  attempt_number integer NOT NULL CHECK (attempt_number > 0),
  attempt_status text NOT NULL,
  idempotency_key text NOT NULL,
  response_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  started_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id,attempt_number)
);
ALTER TABLE private.baran_supplier_order_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.baran_supplier_order_attempts FORCE ROW LEVEL SECURITY;
CREATE POLICY baran_supplier_order_attempts_deny_clients
  ON private.baran_supplier_order_attempts FOR ALL TO anon,authenticated
  USING (false) WITH CHECK (false);

INSERT INTO public.orders VALUES ('11111111-1111-4111-8111-111111111111');
INSERT INTO public.suppliers VALUES ('22222222-2222-4222-8222-222222222222','HomsCard');
INSERT INTO private.baran_supplier_order_attempts
  (id,order_id,supplier_id,supplier_order_uuid,attempt_number,attempt_status,idempotency_key)
VALUES
  ('33333333-3333-4333-8333-333333333333',
   '11111111-1111-4111-8111-111111111111',
   '22222222-2222-4222-8222-222222222222',
   '44444444-4444-4444-8444-444444444444',1,'sent','fixture-idempotency');

\i /tmp/homscard-evidence-storage-schema-candidate.sql

INSERT INTO private.baran_owner_supplier_evidence (
  order_id,supplier_id,supplier_attempt_id,supplier,provider_status,
  response_sha256,evidence_classification,assurance_note,received_at,
  request_method,request_path,response_http_status,credential_key_fingerprint,
  request_auth_scheme,response_signature_status,provider_order_uuid
) VALUES (
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333',
  'homscard','cancelled',decode(repeat('a',64),'hex'),
  'homscard_cancelled_response',
  'Exact supplier UUID matched a cancelled status; evidence only.',
  now(),'GET','/check.php',200,'sha256:'||repeat('b',64),
  'unknown','not_documented','44444444-4444-4444-8444-444444444444'
);

DO $assertions$
DECLARE
  v_login boolean;
  v_bypass boolean;
BEGIN
  IF to_regclass('private.baran_owner_supplier_evidence') IS NULL THEN
    RAISE EXCEPTION 'candidate evidence table was not created';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='private.baran_owner_supplier_evidence'::regclass
      AND conname='baran_owner_evidence_attempt_fk'
  ) THEN RAISE EXCEPTION 'exact attempt composite FK missing'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='private.baran_owner_supplier_evidence'::regclass
      AND conname='baran_owner_evidence_attempt_response_unique'
  ) THEN RAISE EXCEPTION 'attempt+digest idempotency constraint missing'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_class
    WHERE oid='private.baran_owner_supplier_evidence'::regclass AND relrowsecurity AND relforcerowsecurity
  ) THEN RAISE EXCEPTION 'RLS is not enabled and forced'; END IF;
  SELECT rolcanlogin,rolbypassrls INTO v_login,v_bypass
  FROM pg_roles WHERE rolname='baran_homscard_evidence_ingest_exec';
  IF v_login OR v_bypass THEN RAISE EXCEPTION 'ingest executor must be NOLOGIN NOBYPASSRLS'; END IF;
  IF NOT has_table_privilege('baran_owner_evidence_exec','private.baran_owner_supplier_evidence','SELECT') THEN
    RAISE EXCEPTION 'owner read executor missing SELECT'; END IF;
  IF has_table_privilege('service_role','private.baran_owner_supplier_evidence','SELECT')
     OR has_table_privilege('service_role','private.baran_owner_supplier_evidence','INSERT')
     OR has_table_privilege('service_role','private.baran_supplier_order_attempts','SELECT') THEN
    RAISE EXCEPTION 'service_role received direct table privileges'; END IF;
  IF NOT has_column_privilege('baran_homscard_evidence_ingest_exec','private.baran_owner_supplier_evidence','order_id','INSERT')
     OR has_column_privilege('baran_homscard_evidence_ingest_exec','private.baran_owner_supplier_evidence','provider_status','SELECT')
     OR has_column_privilege('baran_homscard_evidence_ingest_exec','private.baran_owner_supplier_evidence','provider_status','UPDATE')
     OR NOT has_column_privilege('baran_homscard_evidence_ingest_exec','private.baran_supplier_order_attempts','supplier_order_uuid','SELECT') THEN
    RAISE EXCEPTION 'ingest executor column privileges are not minimal'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='private' AND tablename='baran_owner_supplier_evidence'
      AND policyname='baran_owner_evidence_executor_read' AND cmd='SELECT'
  ) THEN RAISE EXCEPTION 'owner-read RLS policy missing'; END IF;
END
$assertions$;

DO $supplier_guard$
BEGIN
  INSERT INTO public.suppliers VALUES ('55555555-5555-4555-8555-555555555555','OtherSupplier');
  INSERT INTO private.baran_supplier_order_attempts
    (id,order_id,supplier_id,supplier_order_uuid,attempt_number,attempt_status,idempotency_key)
  VALUES
    ('66666666-6666-4666-8666-666666666666',
     '11111111-1111-4111-8111-111111111111',
     '55555555-5555-4555-8555-555555555555',
     '77777777-7777-4777-8777-777777777777',2,'sent','fixture-idempotency-2');
  BEGIN
    INSERT INTO private.baran_owner_supplier_evidence (
      order_id,supplier_id,supplier_attempt_id,supplier,provider_status,
      response_sha256,evidence_classification,assurance_note,received_at,
      request_method,request_path,response_http_status,credential_key_fingerprint,
      request_auth_scheme,response_signature_status,provider_order_uuid
    ) VALUES (
      '11111111-1111-4111-8111-111111111111',
      '55555555-5555-4555-8555-555555555555',
      '66666666-6666-4666-8666-666666666666',
      'homscard','cancelled',decode(repeat('e',64),'hex'),
      'homscard_cancelled_response','Exact supplier UUID matched a cancelled status; evidence only.',
      now(),'GET','/check.php',200,'sha256:'||repeat('f',64),
      'unknown','not_documented','77777777-7777-4777-8777-777777777777'
    );
    RAISE EXCEPTION 'non-HomsCard supplier identity unexpectedly accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM='non-HomsCard supplier identity unexpectedly accepted' THEN RAISE; END IF;
    IF SQLERRM<>'Evidence supplier identity is not HomsCard' THEN RAISE; END IF;
  END;
END
$supplier_guard$;

DO $append_only$
BEGIN
  BEGIN
    UPDATE private.baran_owner_supplier_evidence SET assurance_note='tamper';
    RAISE EXCEPTION 'update unexpectedly succeeded';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM='update unexpectedly succeeded' THEN RAISE; END IF;
  END;
  BEGIN
    DELETE FROM private.baran_owner_supplier_evidence;
    RAISE EXCEPTION 'delete unexpectedly succeeded';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM='delete unexpectedly succeeded' THEN RAISE; END IF;
  END;
END
$append_only$;

SELECT 'PASS HomsCard evidence storage schema, exact FKs, RLS, minimal grants, append-only' AS result;
ROLLBACK;
