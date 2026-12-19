-- Disposable PostgreSQL contract test only; no BARAN project or credentials.
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE SCHEMA private;
GRANT USAGE ON SCHEMA auth, private TO service_role;
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT '{"role":"service_role"}'::jsonb $$;
CREATE TABLE private.baran_supplier_order_attempts (
  id uuid, order_id uuid, supplier_id uuid, supplier_order_uuid uuid,
  response_summary jsonb
);
\i supabase/migration-recovery/candidates/20261219193000_homscard_readonly_attempt_identity.sql

DO $verify$
DECLARE
  v_rows integer;
  v_attempt uuid := '33333333-3333-4333-8333-333333333333';
  v_order uuid := '11111111-1111-4111-8111-111111111111';
  v_supplier uuid := '22222222-2222-4222-8222-222222222222';
  v_uuid uuid := '44444444-4444-4444-8444-444444444444';
  v_secdef boolean;
  v_config text[];
  v_function_oid oid := to_regprocedure('public.baran_resolve_homscard_attempt_identity(uuid,uuid,uuid)');
BEGIN
  SELECT count(*) INTO v_rows FROM public.baran_resolve_homscard_attempt_identity(v_order,v_supplier,v_uuid);
  IF v_rows <> 0 THEN RAISE EXCEPTION 'Expected zero matches before fixture insert'; END IF;

  INSERT INTO private.baran_supplier_order_attempts VALUES(v_attempt,v_order,v_supplier,v_uuid);
  SELECT count(*) INTO v_rows FROM public.baran_resolve_homscard_attempt_identity(v_order,v_supplier,v_uuid);
  IF v_rows <> 1 THEN RAISE EXCEPTION 'Expected exactly one match'; END IF;

  INSERT INTO private.baran_supplier_order_attempts VALUES(
    '55555555-5555-4555-8555-555555555555',v_order,v_supplier,v_uuid);
  SELECT count(*) INTO v_rows FROM public.baran_resolve_homscard_attempt_identity(v_order,v_supplier,v_uuid);
  IF v_rows <> 0 THEN RAISE EXCEPTION 'Multiple matches must return no identity'; END IF;

  SELECT p.prosecdef,p.proconfig INTO v_secdef,v_config
  FROM pg_proc p WHERE p.oid=v_function_oid;
  IF v_secdef IS DISTINCT FROM false OR NOT coalesce(v_config @> ARRAY['search_path=""']::text[],false) THEN
    RAISE EXCEPTION 'SECURITY INVOKER or pinned search_path contract missing';
  END IF;
  IF has_function_privilege('anon',v_function_oid,'EXECUTE') OR
     has_function_privilege('authenticated',v_function_oid,'EXECUTE') OR
     NOT has_function_privilege('service_role',v_function_oid,'EXECUTE') THEN
    RAISE EXCEPTION 'Function EXECUTE grants are not least-privilege';
  END IF;
  IF NOT has_column_privilege('service_role','private.baran_supplier_order_attempts','id','SELECT') OR
     NOT has_column_privilege('service_role','private.baran_supplier_order_attempts','order_id','SELECT') OR
     NOT has_column_privilege('service_role','private.baran_supplier_order_attempts','supplier_id','SELECT') OR
     NOT has_column_privilege('service_role','private.baran_supplier_order_attempts','supplier_order_uuid','SELECT') OR
     has_column_privilege('service_role','private.baran_supplier_order_attempts','response_summary','SELECT') THEN
    RAISE EXCEPTION 'Column-scoped SELECT grants are not least-privilege';
  END IF;
  RAISE NOTICE 'PASS: exact identity, invoker security, and least-privilege grants verified';
END;
$verify$;

-- Execute the resolver as the actual service_role, not only as the fixture owner.
INSERT INTO private.baran_supplier_order_attempts VALUES(
  '66666666-6666-4666-8666-666666666666',
  '77777777-7777-4777-8777-777777777777',
  '88888888-8888-4888-8888-888888888888',
  '99999999-9999-4999-8999-999999999999',
  '{"private":"must not be selectable"}'::jsonb
);
SET ROLE service_role;
DO $service_role_check$
DECLARE
  v_rows integer;
  v_attempt uuid;
BEGIN
  SELECT count(*), (array_agg(attempt_id))[1]
    INTO v_rows, v_attempt
  FROM public.baran_resolve_homscard_attempt_identity(
    '77777777-7777-4777-8777-777777777777',
    '88888888-8888-4888-8888-888888888888',
    '99999999-9999-4999-8999-999999999999'
  );
  IF v_rows <> 1 OR v_attempt <> '66666666-6666-4666-8666-666666666666' THEN
    RAISE EXCEPTION 'service_role could not resolve one exact attempt using its granted columns';
  END IF;
END;
$service_role_check$;
RESET ROLE;
