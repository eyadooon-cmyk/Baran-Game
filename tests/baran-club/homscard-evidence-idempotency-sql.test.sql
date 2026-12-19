-- Disposable PostgreSQL contract test only; never run against Supabase.
-- Verifies exact evidence FK constraints, append-only behavior, and
-- idempotent INSERT ... ON CONFLICT DO NOTHING semantics.

CREATE SCHEMA evidence_test;

CREATE TABLE evidence_test.orders (
  id uuid PRIMARY KEY
);
CREATE TABLE evidence_test.suppliers (
  id uuid PRIMARY KEY
);
CREATE TABLE evidence_test.baran_supplier_order_attempts (
  id uuid PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES evidence_test.orders(id),
  supplier_id uuid NOT NULL REFERENCES evidence_test.suppliers(id),
  UNIQUE (id, order_id, supplier_id)
);

CREATE TABLE evidence_test.baran_owner_supplier_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES evidence_test.orders(id),
  supplier_id uuid NOT NULL,
  supplier_attempt_id uuid NOT NULL,
  supplier text NOT NULL CHECK (supplier ~ '^[a-z][a-z0-9_-]{1,39}$'),
  provider_order_reference text,
  provider_event_id text,
  provider_status text NOT NULL CHECK (provider_status IN ('cancelled','rejected','pending','unclassified')),
  provider_amount numeric CHECK (provider_amount IS NULL OR provider_amount >= 0),
  provider_currency text CHECK (provider_currency IS NULL OR provider_currency ~ '^[A-Z]{3}$'),
  provider_quantity integer CHECK (provider_quantity IS NULL OR provider_quantity > 0),
  provider_created_at timestamptz,
  response_sha256 bytea NOT NULL CHECK (octet_length(response_sha256) = 32),
  evidence_classification text NOT NULL CHECK (length(evidence_classification) BETWEEN 1 AND 100),
  assurance_note text NOT NULL CHECK (length(assurance_note) BETWEEN 1 AND 240),
  received_at timestamptz NOT NULL,
  request_method text NOT NULL CHECK (request_method IN ('GET','POST')),
  request_path text NOT NULL CHECK (
    length(request_path) <= 200 AND left(request_path,1)='/' AND position('?' in request_path)=0
  ),
  response_http_status integer NOT NULL CHECK (response_http_status BETWEEN 100 AND 599),
  response_content_type text,
  credential_key_fingerprint text NOT NULL CHECK (credential_key_fingerprint ~ '^sha256:[a-f0-9]{64}$'),
  request_body_sha256 bytea CHECK (request_body_sha256 IS NULL OR octet_length(request_body_sha256)=32),
  request_auth_scheme text NOT NULL CHECK (request_auth_scheme IN ('hmac-sha256','bearer','basic','none','unknown')),
  request_hmac_key_fingerprint text CHECK (
    request_hmac_key_fingerprint IS NULL OR request_hmac_key_fingerprint ~ '^sha256:[a-f0-9]{64}$'
  ),
  response_signature_status text NOT NULL DEFAULT 'not_documented' CHECK (
    response_signature_status IN ('not_documented','absent','verified','invalid','not_checked')
  ),
  provider_order_uuid uuid,
  provider_error_code text CHECK (provider_error_code IS NULL OR provider_error_code ~ '^[A-Za-z0-9_-]{1,40}$'),
  provider_error_message_redacted text,
  ingested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT evidence_attempt_fk FOREIGN KEY (supplier_attempt_id, order_id, supplier_id)
    REFERENCES evidence_test.baran_supplier_order_attempts(id, order_id, supplier_id) ON DELETE RESTRICT,
  CONSTRAINT evidence_attempt_response_unique UNIQUE (supplier_attempt_id, response_sha256)
);

CREATE FUNCTION evidence_test.reject_evidence_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  RAISE EXCEPTION 'owner supplier evidence is append-only';
END;
$function$;

CREATE TRIGGER evidence_append_only
BEFORE UPDATE OR DELETE ON evidence_test.baran_owner_supplier_evidence
FOR EACH ROW EXECUTE FUNCTION evidence_test.reject_evidence_mutation();

INSERT INTO evidence_test.orders(id) VALUES
  ('10000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000009');
INSERT INTO evidence_test.suppliers(id) VALUES
  ('20000000-0000-4000-8000-000000000002');
INSERT INTO evidence_test.baran_supplier_order_attempts(id,order_id,supplier_id) VALUES
  ('30000000-0000-4000-8000-000000000003',
   '10000000-0000-4000-8000-000000000001',
   '20000000-0000-4000-8000-000000000002');

-- First exact candidate.
INSERT INTO evidence_test.baran_owner_supplier_evidence (
  order_id, supplier_id, supplier_attempt_id, supplier, provider_status,
  response_sha256, evidence_classification, assurance_note, received_at,
  request_method, request_path, response_http_status, credential_key_fingerprint,
  request_auth_scheme, request_hmac_key_fingerprint, provider_order_uuid
) VALUES (
  '10000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000002',
  '30000000-0000-4000-8000-000000000003',
  'homscard', 'cancelled', decode(repeat('a',64),'hex'),
  'homscard_cancelled_response', 'Original immutable evidence note.',
  '2026-12-19T18:00:00Z', 'GET', '/check.php', 200,
  'sha256:' || repeat('b',64), 'hmac-sha256', 'sha256:' || repeat('c',64),
  '40000000-0000-4000-8000-000000000004'
)
ON CONFLICT (supplier_attempt_id, response_sha256) DO NOTHING;

-- Replay of the same evidence key must be ignored, not update the append-only row.
INSERT INTO evidence_test.baran_owner_supplier_evidence (
  order_id, supplier_id, supplier_attempt_id, supplier, provider_status,
  response_sha256, evidence_classification, assurance_note, received_at,
  request_method, request_path, response_http_status, credential_key_fingerprint,
  request_auth_scheme, request_hmac_key_fingerprint, provider_order_uuid
) VALUES (
  '10000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000002',
  '30000000-0000-4000-8000-000000000003',
  'homscard', 'cancelled', decode(repeat('a',64),'hex'),
  'homscard_cancelled_response', 'This replay must not overwrite the original note.',
  '2026-12-19T18:01:00Z', 'GET', '/check.php', 200,
  'sha256:' || repeat('b',64), 'hmac-sha256', 'sha256:' || repeat('c',64),
  '40000000-0000-4000-8000-000000000004'
)
ON CONFLICT (supplier_attempt_id, response_sha256) DO NOTHING;

DO $assert$
DECLARE
  v_count integer;
  v_note text;
BEGIN
  SELECT count(*), min(assurance_note)
    INTO v_count, v_note
  FROM evidence_test.baran_owner_supplier_evidence;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'same attempt+digest replay created duplicate evidence rows: %', v_count;
  END IF;
  IF v_note <> 'Original immutable evidence note.' THEN
    RAISE EXCEPTION 'duplicate replay changed the original append-only row';
  END IF;
END;
$assert$;

-- A different exact response digest for the same attempt is a distinct event.
INSERT INTO evidence_test.baran_owner_supplier_evidence (
  order_id, supplier_id, supplier_attempt_id, supplier, provider_status,
  response_sha256, evidence_classification, assurance_note, received_at,
  request_method, request_path, response_http_status, credential_key_fingerprint,
  request_auth_scheme, provider_order_uuid
) VALUES (
  '10000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000002',
  '30000000-0000-4000-8000-000000000003',
  'homscard', 'pending', decode(repeat('d',64),'hex'),
  'homscard_pending_response', 'Second distinct response digest.',
  '2026-12-19T18:02:00Z', 'GET', '/check.php', 200,
  'sha256:' || repeat('b',64), 'unknown',
  '40000000-0000-4000-8000-000000000004'
);

DO $assert$
BEGIN
  IF (SELECT count(*) FROM evidence_test.baran_owner_supplier_evidence) <> 2 THEN
    RAISE EXCEPTION 'different response digest was not retained as separate evidence';
  END IF;
END;
$assert$;

-- An attempt cannot be attached to a different order even when both orders exist.
DO $assert$
BEGIN
  BEGIN
    INSERT INTO evidence_test.baran_owner_supplier_evidence (
      order_id, supplier_id, supplier_attempt_id, supplier, provider_status,
      response_sha256, evidence_classification, assurance_note, received_at,
      request_method, request_path, response_http_status, credential_key_fingerprint,
      request_auth_scheme
    ) VALUES (
      '10000000-0000-4000-8000-000000000009',
      '20000000-0000-4000-8000-000000000002',
      '30000000-0000-4000-8000-000000000003',
      'homscard', 'pending', decode(repeat('e',64),'hex'),
      'homscard_pending_response', 'Mismatched parent must fail.',
      '2026-12-19T18:03:00Z', 'GET', '/check.php', 200,
      'sha256:' || repeat('b',64), 'unknown'
    );
    RAISE EXCEPTION 'expected composite attempt foreign key to reject mismatched order';
  EXCEPTION WHEN foreign_key_violation THEN
    NULL;
  END;
END;
$assert$;

-- Append-only trigger must reject UPDATE and DELETE.
DO $assert$
BEGIN
  BEGIN
    UPDATE evidence_test.baran_owner_supplier_evidence
      SET assurance_note='tampered'
      WHERE response_sha256=decode(repeat('a',64),'hex');
    RAISE EXCEPTION 'expected append-only trigger to reject UPDATE';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM='expected append-only trigger to reject UPDATE' THEN RAISE; END IF;
  END;
  BEGIN
    DELETE FROM evidence_test.baran_owner_supplier_evidence
      WHERE response_sha256=decode(repeat('a',64),'hex');
    RAISE EXCEPTION 'expected append-only trigger to reject DELETE';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM='expected append-only trigger to reject DELETE' THEN RAISE; END IF;
  END;
END;
$assert$;

SELECT 'HOMSCARD_EVIDENCE_IDEMPOTENCY_SQL_TEST_OK' AS result;
