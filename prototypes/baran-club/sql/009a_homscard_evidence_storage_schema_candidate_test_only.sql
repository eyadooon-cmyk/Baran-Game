-- NON-DEPLOYABLE CANDIDATE ONLY.
-- Intended as a standalone schema candidate after the actual supplier lifecycle
-- base schema is reconstructed; it must NOT be run after prototype 003, which
-- creates a different test-only version of this table.
-- This file is NOT a Supabase production migration. Do not apply to Baran-Game
-- or Baran-Restore-Test. It exists to make the missing storage schema explicit
-- and to provide a reviewable DDL candidate for a future, separately approved migration.

DO $preflight$
DECLARE
  v_missing text[] := ARRAY[]::text[];
BEGIN
  IF to_regclass('private.baran_supplier_order_attempts') IS NULL THEN
    v_missing := array_append(v_missing, 'private.baran_supplier_order_attempts');
  END IF;
  IF to_regclass('public.orders') IS NULL THEN
    v_missing := array_append(v_missing, 'public.orders');
  END IF;
  IF to_regclass('public.suppliers') IS NULL THEN
    v_missing := array_append(v_missing, 'public.suppliers');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid=to_regclass('private.baran_supplier_order_attempts')
      AND attname='supplier_order_uuid' AND NOT attisdropped
  ) THEN
    v_missing := array_append(v_missing, 'attempt column supplier_order_uuid');
  END IF;
  IF cardinality(v_missing) > 0 THEN
    RAISE EXCEPTION 'Evidence schema prerequisites missing: %', array_to_string(v_missing, ', ');
  END IF;
  IF to_regclass('private.baran_owner_supplier_evidence') IS NOT NULL THEN
    RAISE EXCEPTION 'Evidence table already exists; reconcile its exact schema before using this candidate';
  END IF;
END
$preflight$;

-- The composite unique index is required as the target of the exact attempt FK.
-- It is logically redundant with the attempt primary key, but PostgreSQL requires
-- a unique key over the complete referenced column tuple.
CREATE UNIQUE INDEX IF NOT EXISTS baran_supplier_attempt_identity_uidx
  ON private.baran_supplier_order_attempts(id, order_id, supplier_id);

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='baran_owner_evidence_exec') THEN
    CREATE ROLE baran_owner_evidence_exec NOLOGIN NOBYPASSRLS;
  ELSE
    ALTER ROLE baran_owner_evidence_exec NOLOGIN NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='baran_homscard_evidence_ingest_exec') THEN
    CREATE ROLE baran_homscard_evidence_ingest_exec NOLOGIN NOBYPASSRLS;
  ELSE
    ALTER ROLE baran_homscard_evidence_ingest_exec NOLOGIN NOBYPASSRLS;
  END IF;
END
$roles$;

GRANT USAGE ON SCHEMA private TO baran_owner_evidence_exec;
GRANT USAGE ON SCHEMA private TO baran_homscard_evidence_ingest_exec;

CREATE TABLE private.baran_owner_supplier_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL,
  supplier_id uuid NOT NULL,
  supplier_attempt_id uuid NOT NULL,
  supplier text NOT NULL CHECK (supplier='homscard'),
  provider_order_reference text CHECK (
    provider_order_reference IS NULL OR provider_order_reference ~* '^HC-[A-Za-z0-9-]{1,140}$'
  ),
  provider_event_id text,
  provider_status text NOT NULL CHECK (
    provider_status IN ('cancelled','rejected','pending','unclassified')
  ),
  provider_amount numeric(20,8) CHECK (
    provider_amount IS NULL OR provider_amount BETWEEN 0 AND 999999999999.99999999
  ),
  provider_currency text CHECK (
    provider_currency IS NULL OR provider_currency ~ '^[A-Z]{3}$'
  ),
  provider_quantity integer CHECK (provider_quantity IS NULL OR provider_quantity > 0),
  provider_created_at timestamptz,
  response_sha256 bytea NOT NULL CHECK (octet_length(response_sha256)=32),
  evidence_classification text NOT NULL CHECK (
    char_length(btrim(evidence_classification)) BETWEEN 1 AND 100
  ),
  assurance_note text NOT NULL CHECK (
    char_length(btrim(assurance_note)) BETWEEN 1 AND 240
  ),
  received_at timestamptz NOT NULL,
  ingested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  request_method text NOT NULL CHECK (request_method IN ('GET','POST')),
  request_path text NOT NULL CHECK (
    request_path IN ('/order.php','/check.php')
  ),
  response_http_status integer NOT NULL CHECK (response_http_status BETWEEN 100 AND 599),
  response_content_type text CHECK (
    response_content_type IS NULL OR char_length(response_content_type) BETWEEN 1 AND 120
  ),
  credential_key_fingerprint text NOT NULL CHECK (
    credential_key_fingerprint ~ '^sha256:[0-9a-f]{64}$'
  ),
  request_body_sha256 bytea CHECK (
    request_body_sha256 IS NULL OR octet_length(request_body_sha256)=32
  ),
  request_auth_scheme text NOT NULL CHECK (request_auth_scheme IN ('hmac-sha256','unknown')),
  request_hmac_key_fingerprint text CHECK (
    request_hmac_key_fingerprint IS NULL OR request_hmac_key_fingerprint ~ '^sha256:[0-9a-f]{64}$'
  ),
  response_signature_status text NOT NULL CHECK (
    response_signature_status='not_documented'
  ),
  provider_order_uuid uuid NOT NULL,
  provider_error_code text CHECK (
    provider_error_code IS NULL OR provider_error_code IN ('100','103','109','110','112','113','114')
  ),
  provider_error_message_redacted text CHECK (
    provider_error_message_redacted IS NULL OR
    provider_error_message_redacted =
      'Documented HomsCard rejection; original message intentionally omitted.'
  ),
  CONSTRAINT baran_owner_evidence_attempt_response_unique
    UNIQUE (supplier_attempt_id,response_sha256),
  CONSTRAINT baran_owner_evidence_order_fk
    FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE RESTRICT,
  CONSTRAINT baran_owner_evidence_supplier_fk
    FOREIGN KEY (supplier_id) REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  CONSTRAINT baran_owner_evidence_attempt_fk
    FOREIGN KEY (supplier_attempt_id,order_id,supplier_id)
    REFERENCES private.baran_supplier_order_attempts(id,order_id,supplier_id)
    ON DELETE RESTRICT,
  CONSTRAINT baran_owner_evidence_route_pair_check CHECK (
    (request_method='POST' AND request_path='/order.php')
    OR (request_method='GET' AND request_path='/check.php')
  ),
  CONSTRAINT baran_owner_evidence_error_redaction_check CHECK (
    (provider_status='rejected'
      AND provider_error_code IS NOT NULL
      AND provider_error_message_redacted =
        'Documented HomsCard rejection; original message intentionally omitted.')
    OR
    (provider_status<>'rejected'
      AND provider_error_code IS NULL
      AND provider_error_message_redacted IS NULL)
  )
);

ALTER TABLE private.baran_owner_supplier_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.baran_owner_supplier_evidence FORCE ROW LEVEL SECURITY;

CREATE POLICY baran_owner_evidence_executor_read
  ON private.baran_owner_supplier_evidence
  FOR SELECT TO baran_owner_evidence_exec USING (true);

GRANT SELECT ON private.baran_owner_supplier_evidence TO baran_owner_evidence_exec;
GRANT INSERT (
  order_id,supplier_id,supplier_attempt_id,supplier,
  provider_order_reference,provider_event_id,provider_status,
  provider_amount,provider_currency,provider_quantity,provider_created_at,
  response_sha256,evidence_classification,assurance_note,received_at,
  request_method,request_path,response_http_status,response_content_type,
  credential_key_fingerprint,request_body_sha256,request_auth_scheme,
  request_hmac_key_fingerprint,response_signature_status,
  provider_order_uuid,provider_error_code,provider_error_message_redacted
) ON private.baran_owner_supplier_evidence TO baran_homscard_evidence_ingest_exec;
GRANT SELECT (supplier_attempt_id,response_sha256)
  ON private.baran_owner_supplier_evidence TO baran_homscard_evidence_ingest_exec;
GRANT SELECT (id,order_id,supplier_id,supplier_order_uuid)
  ON private.baran_supplier_order_attempts TO baran_homscard_evidence_ingest_exec;

REVOKE ALL ON private.baran_owner_supplier_evidence
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.baran_supplier_evidence_reject_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $reject$
BEGIN
  RAISE EXCEPTION 'BARAN supplier evidence is append-only';
END
$reject$;
REVOKE ALL ON FUNCTION private.baran_supplier_evidence_reject_mutation() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER baran_owner_supplier_evidence_append_only
  BEFORE UPDATE OR DELETE ON private.baran_owner_supplier_evidence
  FOR EACH ROW EXECUTE FUNCTION private.baran_supplier_evidence_reject_mutation();

CREATE OR REPLACE FUNCTION private.baran_evidence_require_homscard_supplier()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $supplier_check$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.suppliers s
    WHERE s.id=NEW.supplier_id
      AND pg_catalog.lower(pg_catalog.btrim(s.name))='homscard'
  ) THEN
    RAISE EXCEPTION 'Evidence supplier identity is not HomsCard';
  END IF;
  RETURN NEW;
END
$supplier_check$;
REVOKE ALL ON FUNCTION private.baran_evidence_require_homscard_supplier()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER baran_owner_evidence_homscard_supplier_only
  BEFORE INSERT ON private.baran_owner_supplier_evidence
  FOR EACH ROW EXECUTE FUNCTION private.baran_evidence_require_homscard_supplier();

CREATE INDEX baran_owner_supplier_evidence_order_received_idx
  ON private.baran_owner_supplier_evidence(order_id,received_at DESC,id DESC);

-- The narrow ingest policies are intentionally added only by candidate 010,
-- avoiding duplicate policy creation when the schema and RPC candidates are composed.
-- service_role receives no direct table privileges; the only write surface is the RPC.
