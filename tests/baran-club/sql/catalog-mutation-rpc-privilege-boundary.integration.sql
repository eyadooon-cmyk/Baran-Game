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
