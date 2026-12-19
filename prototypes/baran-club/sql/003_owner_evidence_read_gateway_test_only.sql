-- TEST ENVIRONMENT ONLY: Baran-Restore-Test.
-- Prototype implementation for owner-only supplier-evidence reads.
-- Do not apply to the production Baran-Game project without separate approval.
DO $role$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'baran_owner_evidence_exec') THEN
    CREATE ROLE baran_owner_evidence_exec NOLOGIN NOBYPASSRLS;
  ELSE
    ALTER ROLE baran_owner_evidence_exec NOLOGIN NOBYPASSRLS;
  END IF;
END
$role$;
GRANT baran_owner_evidence_exec TO postgres;

GRANT USAGE ON SCHEMA private TO baran_owner_evidence_exec;
GRANT CREATE ON SCHEMA private TO baran_owner_evidence_exec;
GRANT CREATE ON SCHEMA public TO baran_owner_evidence_exec;

CREATE TABLE private.baran_owner_supplier_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL,
  supplier_id uuid NOT NULL,
  supplier_attempt_id uuid NOT NULL,
  supplier text NOT NULL CHECK (supplier ~ '^[a-z][a-z0-9_-]{1,39}$'),
  provider_order_reference text,
  provider_event_id text,
  provider_status text NOT NULL CHECK (provider_status IN ('cancelled','rejected','pending','unclassified')),
  provider_amount numeric(20,8) CHECK (provider_amount IS NULL OR provider_amount >= 0),
  provider_currency text CHECK (provider_currency IS NULL OR provider_currency ~ '^[A-Z]{3}$'),
  provider_quantity integer CHECK (provider_quantity IS NULL OR provider_quantity > 0),
  provider_created_at timestamptz,
  response_sha256 bytea NOT NULL CHECK (octet_length(response_sha256) = 32),
  evidence_classification text NOT NULL CHECK (char_length(btrim(evidence_classification)) BETWEEN 1 AND 100),
  assurance_note text NOT NULL CHECK (char_length(btrim(assurance_note)) BETWEEN 1 AND 240),
  received_at timestamptz NOT NULL,
  ingested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (supplier_attempt_id, response_sha256)
);

CREATE TABLE private.baran_owner_evidence_access_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL REFERENCES auth.users(id),
  request_id uuid NOT NULL,
  case_reference text NOT NULL CHECK (char_length(btrim(case_reference)) BETWEEN 3 AND 100),
  order_id uuid NOT NULL,
  result_kind text NOT NULL CHECK (result_kind IN ('success','zero_rows','rate_limited','failed')),
  event_count integer NOT NULL CHECK (event_count BETWEEN 0 AND 25),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (actor_id, request_id)
);

CREATE TABLE private.baran_owner_evidence_rate_state (
  actor_id uuid PRIMARY KEY REFERENCES auth.users(id),
  window_started_at timestamptz NOT NULL,
  request_count integer NOT NULL CHECK (request_count BETWEEN 0 AND 3),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE private.baran_owner_supplier_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.baran_owner_supplier_evidence FORCE ROW LEVEL SECURITY;
ALTER TABLE private.baran_owner_evidence_access_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.baran_owner_evidence_access_audit FORCE ROW LEVEL SECURITY;
ALTER TABLE private.baran_owner_evidence_rate_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.baran_owner_evidence_rate_state FORCE ROW LEVEL SECURITY;

CREATE POLICY baran_owner_evidence_executor_read
  ON private.baran_owner_supplier_evidence
  FOR SELECT TO baran_owner_evidence_exec USING (true);
CREATE POLICY baran_owner_evidence_executor_audit_insert
  ON private.baran_owner_evidence_access_audit
  FOR INSERT TO baran_owner_evidence_exec WITH CHECK (true);
CREATE POLICY baran_owner_evidence_executor_rate_state
  ON private.baran_owner_evidence_rate_state
  FOR ALL TO baran_owner_evidence_exec USING (true) WITH CHECK (true);

GRANT SELECT ON private.baran_owner_supplier_evidence TO baran_owner_evidence_exec;
GRANT INSERT ON private.baran_owner_evidence_access_audit TO baran_owner_evidence_exec;
GRANT SELECT, INSERT, UPDATE ON private.baran_owner_evidence_rate_state TO baran_owner_evidence_exec;

CREATE FUNCTION private.baran_owner_evidence_reject_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $trigger$
BEGIN
  RAISE EXCEPTION 'BARAN supplier evidence and access audit are append-only';
END
$trigger$;

CREATE TRIGGER baran_owner_supplier_evidence_append_only
  BEFORE UPDATE OR DELETE ON private.baran_owner_supplier_evidence
  FOR EACH ROW EXECUTE FUNCTION private.baran_owner_evidence_reject_mutation();
CREATE TRIGGER baran_owner_evidence_access_audit_append_only
  BEFORE UPDATE OR DELETE ON private.baran_owner_evidence_access_audit
  FOR EACH ROW EXECUTE FUNCTION private.baran_owner_evidence_reject_mutation();

CREATE FUNCTION public.baran_owner_evidence_read_gateway(
  p_actor_id uuid,
  p_case_reference text,
  p_order_id uuid,
  p_request_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $gateway$
DECLARE
  v_owner CONSTANT uuid := '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid;
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_window_started_at timestamptz;
  v_request_count integer;
  v_outcome text;
  v_event_count integer := 0;
  v_events jsonb := '[]'::jsonb;
BEGIN
  IF pg_catalog.current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Trusted server role required' USING ERRCODE = '42501';
  END IF;

  IF p_actor_id IS DISTINCT FROM v_owner
     OR p_order_id IS NULL
     OR p_request_id IS NULL
     OR pg_catalog.char_length(pg_catalog.btrim(p_case_reference)) NOT BETWEEN 3 AND 100 THEN
    RAISE EXCEPTION 'Verified owner and bounded order scope required' USING ERRCODE = '22023';
  END IF;

  INSERT INTO private.baran_owner_evidence_rate_state(actor_id, window_started_at, request_count, updated_at)
  VALUES (v_owner, v_now, 0, v_now)
  ON CONFLICT (actor_id) DO NOTHING;

  SELECT window_started_at, request_count
    INTO v_window_started_at, v_request_count
  FROM private.baran_owner_evidence_rate_state
  WHERE actor_id = v_owner
  FOR UPDATE;

  IF v_now >= v_window_started_at + INTERVAL '60 seconds' THEN
    v_window_started_at := v_now;
    v_request_count := 0;
  END IF;

  -- Test-only policy: at most 3 successful read attempts per rolling 60-second window.
  -- This threshold is not approved for production.
  IF v_request_count >= 3 THEN
    v_outcome := 'rate_limited';
  ELSE
    v_request_count := v_request_count + 1;
    v_outcome := 'failed';
    UPDATE private.baran_owner_evidence_rate_state
       SET window_started_at = v_window_started_at,
           request_count = v_request_count,
           updated_at = v_now
     WHERE actor_id = v_owner;

    BEGIN
      SELECT
        pg_catalog.count(*)::integer,
        COALESCE(
          pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'event_reference', e.id::text,
              'order_reference', e.order_id::text,
              'supplier', e.supplier,
              'attempt_reference', e.supplier_attempt_id::text,
              'provider_order_reference', e.provider_order_reference,
              'provider_event_id', e.provider_event_id,
              'provider_status', e.provider_status,
              'provider_amount', CASE WHEN e.provider_amount IS NULL THEN NULL ELSE e.provider_amount::text END,
              'provider_currency', e.provider_currency,
              'evidence_fingerprint', 'sha256:' || pg_catalog.encode(e.response_sha256, 'hex'),
              'received_at', e.received_at,
              'recorded_at', e.ingested_at,
              'evidence_classification', e.evidence_classification,
              'assurance_note', e.assurance_note
            ) ORDER BY e.ingested_at DESC, e.id DESC
          ),
          '[]'::jsonb
        )
      INTO v_event_count, v_events
      FROM (
        SELECT *
        FROM private.baran_owner_supplier_evidence
        WHERE order_id = p_order_id
        ORDER BY ingested_at DESC, id DESC
        LIMIT 25
      ) e;

      v_outcome := CASE WHEN v_event_count = 0 THEN 'zero_rows' ELSE 'success' END;
    EXCEPTION WHEN OTHERS THEN
      v_event_count := 0;
      v_events := '[]'::jsonb;
      v_outcome := 'failed';
    END;
  END IF;

  INSERT INTO private.baran_owner_evidence_access_audit
    (actor_id, request_id, case_reference, order_id, result_kind, event_count)
  VALUES
    (v_owner, p_request_id, pg_catalog.btrim(p_case_reference), p_order_id, v_outcome, v_event_count);

  RETURN pg_catalog.jsonb_build_object(
    'outcome', v_outcome,
    'events', v_events,
    'audit_persisted', true
  );
END
$gateway$;

ALTER FUNCTION private.baran_owner_evidence_reject_mutation() OWNER TO baran_owner_evidence_exec;
ALTER FUNCTION public.baran_owner_evidence_read_gateway(uuid,text,uuid,uuid) OWNER TO baran_owner_evidence_exec;

REVOKE CREATE ON SCHEMA private FROM baran_owner_evidence_exec;
REVOKE CREATE ON SCHEMA public FROM baran_owner_evidence_exec;

REVOKE ALL ON private.baran_owner_supplier_evidence FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON private.baran_owner_evidence_access_audit FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON private.baran_owner_evidence_rate_state FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION private.baran_owner_evidence_reject_mutation() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_owner_evidence_read_gateway(uuid,text,uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.baran_owner_evidence_read_gateway(uuid,text,uuid,uuid) TO service_role;

REVOKE baran_owner_evidence_exec FROM postgres;
