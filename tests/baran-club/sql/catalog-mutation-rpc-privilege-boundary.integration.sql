-- Isolated privilege-boundary rehearsal for the proposed catalog RPC.
-- This models Supabase JWT identity and grants; it is NOT the production RPC.
\set ON_ERROR_STOP on

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS cm_security;
CREATE TABLE cm_security.admin_users(user_id uuid PRIMARY KEY, is_admin boolean NOT NULL);
TRUNCATE cm_security.admin_users;
INSERT INTO cm_security.admin_users VALUES
 ('11111111-1111-4111-8111-111111111111',true),
 ('22222222-2222-4222-8222-222222222222',false);

CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE
AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
CREATE OR REPLACE FUNCTION cm_security.admin_is_user(p_user_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, cm_security
AS $$
  SELECT coalesce((SELECT is_admin FROM cm_security.admin_users WHERE user_id=p_user_id),false)
$$;

CREATE OR REPLACE FUNCTION cm_security.catalog_mutation_identity(p_request_id uuid,p_payload jsonb)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, auth, cm_security
AS $$
DECLARE actor uuid := auth.uid();
BEGIN
  IF actor IS NULL OR NOT cm_security.admin_is_user(actor) THEN
    RAISE EXCEPTION 'administrator access required' USING ERRCODE='42501';
  END IF;
  IF p_request_id IS NULL OR jsonb_typeof(p_payload)<>'object' THEN
    RAISE EXCEPTION 'invalid request';
  END IF;
  RETURN actor;
END $$;

GRANT USAGE ON SCHEMA auth, cm_security TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
REVOKE ALL ON FUNCTION cm_security.catalog_mutation_identity(uuid,jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION cm_security.catalog_mutation_identity(uuid,jsonb) TO authenticated;
REVOKE ALL ON TABLE cm_security.admin_users FROM PUBLIC, anon, authenticated, service_role;

DO $$
BEGIN
  IF has_function_privilege('anon','cm_security.catalog_mutation_identity(uuid,jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'anon unexpectedly has EXECUTE';
  END IF;
  IF has_function_privilege('service_role','cm_security.catalog_mutation_identity(uuid,jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'service_role unexpectedly has EXECUTE';
  END IF;
  IF NOT has_function_privilege('authenticated','cm_security.catalog_mutation_identity(uuid,jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'authenticated is missing checked-wrapper EXECUTE';
  END IF;
  IF has_table_privilege('authenticated','cm_security.admin_users','SELECT')
     OR has_table_privilege('authenticated','cm_security.admin_users','INSERT')
     OR has_table_privilege('anon','cm_security.admin_users','SELECT') THEN
    RAISE EXCEPTION 'client role unexpectedly has direct table access';
  END IF;
END $$;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
DO $$
BEGIN
  BEGIN
    PERFORM cm_security.catalog_mutation_identity(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','{"operation":"save_one"}'::jsonb);
    RAISE EXCEPTION 'ordinary authenticated user unexpectedly passed admin check';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END $$;

-- The only actor accepted by the function is the JWT subject, not a payload field.
SELECT set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
DO $$
DECLARE actor uuid;
BEGIN
  actor := cm_security.catalog_mutation_identity(
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','{"operation":"save_one","admin_id":"22222222-2222-4222-8222-222222222222"}'::jsonb);
  IF actor <> auth.uid() THEN RAISE EXCEPTION 'actor did not match JWT subject'; END IF;
  IF actor = '22222222-2222-4222-8222-222222222222'::uuid THEN
    RAISE EXCEPTION 'forged payload actor was trusted';
  END IF;
END $$;
RESET ROLE;

SELECT 'PASS: isolated JWT-derived identity, admin predicate, and least-privilege grants' AS result;


-- Combined JWT identity + production-shaped purchase-control event rehearsal.
-- Still disposable: this is not the deployed BARAN RPC or production schema.
CREATE TABLE cm_security.purchase_controls (
  scope text NOT NULL,
  scope_key text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  note text NOT NULL DEFAULT '',
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(scope,scope_key)
);
CREATE TABLE cm_security.purchase_control_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  scope text NOT NULL,
  scope_key text NOT NULL,
  old_enabled boolean,
  new_enabled boolean NOT NULL,
  reason text NOT NULL,
  actor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE cm_security.mutation_receipts (
  actor_id uuid NOT NULL,
  request_id uuid NOT NULL,
  payload jsonb NOT NULL,
  result jsonb NOT NULL,
  PRIMARY KEY(actor_id,request_id)
);
ALTER TABLE cm_security.purchase_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE cm_security.purchase_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE cm_security.mutation_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE cm_security.purchase_controls,cm_security.purchase_control_events,
  cm_security.mutation_receipts FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON cm_security.purchase_controls TO service_role;
GRANT SELECT,INSERT ON cm_security.purchase_control_events TO service_role;
GRANT SELECT,INSERT ON cm_security.mutation_receipts TO service_role;
GRANT USAGE,SELECT ON SEQUENCE cm_security.purchase_control_events_id_seq TO service_role;
INSERT INTO cm_security.purchase_controls(scope,scope_key,enabled) VALUES
 ('store','checkout',true),('supplier','homscard',true),('product','12345',false);

CREATE OR REPLACE FUNCTION cm_security.catalog_control_mutation(
  p_request_id uuid,p_payload jsonb,p_fail_after_event boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, auth, cm_security
AS $$
DECLARE
  actor uuid := auth.uid();
  v_scope text;
  v_key text;
  v_enabled boolean;
  v_reason text;
  old_value boolean;
  prior cm_security.mutation_receipts%ROWTYPE;
  outcome jsonb;
BEGIN
  IF actor IS NULL OR NOT EXISTS (
    SELECT 1 FROM cm_security.admin_users a WHERE a.user_id=actor AND a.is_admin
  ) THEN
    RAISE EXCEPTION 'administrator access required' USING ERRCODE='42501';
  END IF;
  IF p_request_id IS NULL OR jsonb_typeof(p_payload)<>'object' THEN
    RAISE EXCEPTION 'invalid request' USING ERRCODE='22023';
  END IF;
  -- Serialize retries for the same JWT actor/request key before receipt lookup.
  PERFORM pg_advisory_xact_lock(hashtextextended(actor::text || ':' || p_request_id::text,0));
  SELECT * INTO prior FROM cm_security.mutation_receipts
   WHERE actor_id=actor AND request_id=p_request_id;
  IF FOUND THEN
    IF prior.payload IS DISTINCT FROM p_payload THEN
      RAISE EXCEPTION 'request id payload conflict' USING ERRCODE='22023';
    END IF;
    RETURN prior.result;
  END IF;

  v_scope := p_payload->>'scope';
  v_key := lower(btrim(coalesce(p_payload->>'scope_key','')));
  v_enabled := (p_payload->>'enabled')::boolean;
  v_reason := btrim(coalesce(p_payload->>'reason',''));
  IF v_scope<>'product' OR v_key !~ '^[0-9]{1,10}$' OR v_enabled IS NULL
     OR length(v_reason)<5 OR length(v_reason)>500 THEN
    RAISE EXCEPTION 'invalid control mutation' USING ERRCODE='22023';
  END IF;

  INSERT INTO cm_security.purchase_controls(scope,scope_key,enabled,note)
  VALUES(v_scope,v_key,false,'created for admin-selected SKU')
  ON CONFLICT(scope,scope_key) DO NOTHING;
  SELECT enabled INTO old_value FROM cm_security.purchase_controls
   WHERE scope=v_scope AND scope_key=v_key FOR UPDATE;
  UPDATE cm_security.purchase_controls
     SET enabled=v_enabled,note=v_reason,updated_by=actor,updated_at=now()
   WHERE scope=v_scope AND scope_key=v_key;
  INSERT INTO cm_security.purchase_control_events(
    scope,scope_key,old_enabled,new_enabled,reason,actor_id
  ) VALUES(v_scope,v_key,old_value,v_enabled,v_reason,actor);
  IF p_fail_after_event THEN RAISE EXCEPTION 'injected failure after event'; END IF;

  outcome := jsonb_build_object('success',true,'scope',v_scope,'scope_key',v_key,'enabled',v_enabled);
  INSERT INTO cm_security.mutation_receipts(actor_id,request_id,payload,result)
  VALUES(actor,p_request_id,p_payload,outcome);
  RETURN outcome;
END $$;

REVOKE ALL ON FUNCTION cm_security.catalog_control_mutation(uuid,jsonb,boolean)
  FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION cm_security.catalog_control_mutation(uuid,jsonb,boolean)
  TO authenticated;

DO $$
BEGIN
  IF has_function_privilege('anon','cm_security.catalog_control_mutation(uuid,jsonb,boolean)','EXECUTE')
     OR has_function_privilege('service_role','cm_security.catalog_control_mutation(uuid,jsonb,boolean)','EXECUTE')
     OR NOT has_function_privilege('authenticated','cm_security.catalog_control_mutation(uuid,jsonb,boolean)','EXECUTE') THEN
    RAISE EXCEPTION 'catalog mutation RPC grants are not least-privilege';
  END IF;
  IF has_table_privilege('authenticated','cm_security.purchase_controls','SELECT')
     OR has_table_privilege('authenticated','cm_security.purchase_control_events','INSERT')
     OR has_table_privilege('service_role','cm_security.purchase_control_events','UPDATE')
     OR has_table_privilege('service_role','cm_security.purchase_control_events','DELETE') THEN
    RAISE EXCEPTION 'direct control/audit table privileges are too broad';
  END IF;
END $$;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','',false);
DO $$
BEGIN
  BEGIN
    PERFORM cm_security.catalog_control_mutation(
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      '{"scope":"product","scope_key":"12345","enabled":true,"reason":"test change"}'::jsonb);
    RAISE EXCEPTION 'missing JWT actor unexpectedly passed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
DO $$
BEGIN
  BEGIN
    PERFORM cm_security.catalog_control_mutation(
      'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      '{"scope":"product","scope_key":"12345","enabled":true,"reason":"test change"}'::jsonb);
    RAISE EXCEPTION 'non-admin unexpectedly passed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

SELECT set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
DO $$
BEGIN
  BEGIN
    PERFORM cm_security.catalog_control_mutation(
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      '{"scope":"product","scope_key":"12345","enabled":true,"reason":"approved test"}'::jsonb,
      true);
    RAISE EXCEPTION 'expected injected rollback';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM<>'injected failure after event' THEN RAISE; END IF;
  END;
END $$;
RESET ROLE;
DO $$
DECLARE
  req uuid := 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
BEGIN
  IF (SELECT enabled FROM cm_security.purchase_controls WHERE scope='product' AND scope_key='12345')
       IS DISTINCT FROM false
     OR EXISTS(SELECT 1 FROM cm_security.purchase_control_events WHERE scope_key='12345')
     OR EXISTS(SELECT 1 FROM cm_security.mutation_receipts WHERE request_id=req) THEN
    RAISE EXCEPTION 'control/event/receipt rollback was incomplete';
  END IF;
END $$;

SET ROLE authenticated;
DO $$
DECLARE
  req uuid := 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  payload jsonb := '{"scope":"product","scope_key":"12345","enabled":true,"reason":"approved test"}'::jsonb;
  result_one jsonb;
  result_two jsonb;
BEGIN
  result_one := cm_security.catalog_control_mutation(req,payload,false);
  result_two := cm_security.catalog_control_mutation(req,payload,false);
  IF result_one IS DISTINCT FROM result_two THEN RAISE EXCEPTION 'replay result changed'; END IF;
  BEGIN
    PERFORM cm_security.catalog_control_mutation(req,
      '{"scope":"product","scope_key":"12345","enabled":false,"reason":"different payload"}'::jsonb,false);
    RAISE EXCEPTION 'expected idempotency payload conflict';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'request id payload conflict' THEN RAISE; END IF;
  END;
END $$;
RESET ROLE;

DO $$
DECLARE
  req uuid := 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
BEGIN
  IF (SELECT count(*) FROM cm_security.purchase_control_events WHERE scope_key='12345')<>1
     OR (SELECT count(*) FROM cm_security.mutation_receipts WHERE request_id=req)<>1 THEN
    RAISE EXCEPTION 'replay duplicated event or receipt';
  END IF;
  IF (SELECT actor_id FROM cm_security.purchase_control_events WHERE scope_key='12345')
       <> '11111111-1111-4111-8111-111111111111'::uuid
     OR (SELECT updated_by FROM cm_security.purchase_controls WHERE scope_key='12345')
       <> '11111111-1111-4111-8111-111111111111'::uuid THEN
    RAISE EXCEPTION 'actor was not derived from JWT for control and audit';
  END IF;
  IF (SELECT old_enabled FROM cm_security.purchase_control_events WHERE scope_key='12345')
       IS DISTINCT FROM false
     OR (SELECT new_enabled FROM cm_security.purchase_control_events WHERE scope_key='12345')
       IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'event old/new state is incorrect';
  END IF;
END $$;

SELECT 'PASS: combined JWT-derived admin identity, production-shaped control event, rollback, and idempotency' AS result;
