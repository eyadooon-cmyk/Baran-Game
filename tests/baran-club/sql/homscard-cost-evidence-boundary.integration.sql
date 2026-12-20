-- Disposable model for trusted HomsCard cost evidence.
-- This does NOT alter production catalog sync, mappings, or order records.
\set ON_ERROR_STOP on
BEGIN;

CREATE SCHEMA cost_evidence_test;
CREATE TABLE cost_evidence_test.sync_runs(
  id uuid PRIMARY KEY,
  status text NOT NULL CHECK(status IN ('running','success','failed')),
  catalog_digest text NOT NULL,
  started_at timestamptz NOT NULL,
  completed_at timestamptz,
  change_events_saved boolean NOT NULL DEFAULT false
);
CREATE TABLE cost_evidence_test.sync_stage_attestations(
  run_id uuid NOT NULL REFERENCES cost_evidence_test.sync_runs(id),
  stage text NOT NULL CHECK(stage IN (
    'supplier_catalog_validated','cache_upsert_complete','absent_reconciliation_complete',
    'mapping_cost_evaluation_complete','change_events_persisted'
  )),
  succeeded boolean NOT NULL,
  catalog_digest text NOT NULL,
  row_count integer NOT NULL CHECK(row_count>=0),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(run_id,stage)
);

CREATE FUNCTION cost_evidence_test.record_stage(
  p_run uuid,p_stage text,p_succeeded boolean,p_digest text,p_row_count integer
) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_run cost_evidence_test.sync_runs%ROWTYPE;
BEGIN
  SELECT * INTO v_run FROM cost_evidence_test.sync_runs WHERE id=p_run FOR UPDATE;
  IF NOT FOUND OR v_run.status<>'running' THEN RAISE EXCEPTION 'sync run is not running'; END IF;
  IF p_digest IS DISTINCT FROM v_run.catalog_digest OR p_row_count IS NULL OR p_row_count<0 THEN
    RAISE EXCEPTION 'invalid stage attestation';
  END IF;
  INSERT INTO cost_evidence_test.sync_stage_attestations(run_id,stage,succeeded,catalog_digest,row_count)
  VALUES(p_run,p_stage,p_succeeded,p_digest,p_row_count);
END $$;

CREATE TABLE cost_evidence_test.mapping_costs(
  mapping_id uuid PRIMARY KEY,
  supplier_id text NOT NULL,
  product_id text NOT NULL,
  sku text NOT NULL,
  unit_cost numeric NOT NULL,
  currency text NOT NULL,
  updated_at timestamptz NOT NULL
);
CREATE TABLE cost_evidence_test.pending_cost_evidence(
  run_id uuid NOT NULL REFERENCES cost_evidence_test.sync_runs(id),
  mapping_id uuid NOT NULL,
  supplier_id text NOT NULL,
  product_id text NOT NULL,
  sku text NOT NULL,
  unit_cost numeric NOT NULL,
  currency text NOT NULL,
  available boolean NOT NULL,
  catalog_digest text NOT NULL,
  observed_at timestamptz NOT NULL,
  PRIMARY KEY(run_id,mapping_id)
);
CREATE TABLE cost_evidence_test.verified_cost_evidence(
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_id uuid NOT NULL REFERENCES cost_evidence_test.sync_runs(id),
  mapping_id uuid NOT NULL,
  supplier_id text NOT NULL,
  product_id text NOT NULL,
  sku text NOT NULL,
  unit_cost numeric NOT NULL CHECK(unit_cost>0),
  currency text NOT NULL CHECK(currency='USD'),
  catalog_digest text NOT NULL,
  completed_at timestamptz NOT NULL,
  verified_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(run_id,mapping_id)
);
CREATE TABLE cost_evidence_test.order_cost_snapshots(
  order_id uuid PRIMARY KEY,
  mapping_id uuid NOT NULL,
  evidence_id bigint NOT NULL,
  supplier_unit_cost numeric NOT NULL,
  currency text NOT NULL,
  captured_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION cost_evidence_test.reject_evidence_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'verified evidence is append-only'; END $$;
CREATE TRIGGER verified_evidence_append_only
BEFORE UPDATE OR DELETE ON cost_evidence_test.verified_cost_evidence
FOR EACH ROW EXECUTE FUNCTION cost_evidence_test.reject_evidence_mutation();
CREATE TRIGGER sync_stage_attestations_append_only
BEFORE UPDATE OR DELETE ON cost_evidence_test.sync_stage_attestations
FOR EACH ROW EXECUTE FUNCTION cost_evidence_test.reject_evidence_mutation();
CREATE TRIGGER order_cost_snapshot_append_only
BEFORE UPDATE OR DELETE ON cost_evidence_test.order_cost_snapshots
FOR EACH ROW EXECUTE FUNCTION cost_evidence_test.reject_evidence_mutation();

CREATE FUNCTION cost_evidence_test.stage_cost(
  p_run uuid,p_mapping uuid,p_supplier text,p_product text,p_sku text,
  p_cost numeric,p_currency text,p_available boolean,p_digest text
) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_run cost_evidence_test.sync_runs%ROWTYPE;
BEGIN
  SELECT * INTO v_run FROM cost_evidence_test.sync_runs WHERE id=p_run FOR UPDATE;
  IF NOT FOUND OR v_run.status<>'running' THEN RAISE EXCEPTION 'sync run is not running'; END IF;
  IF p_supplier<>'homscard' OR p_sku !~ '^[0-9]{1,10}$'
     OR p_cost IS NULL OR p_cost<=0 OR p_cost::text IN ('NaN','Infinity','-Infinity') OR p_currency<>'USD'
     OR p_available IS DISTINCT FROM true OR p_digest<>v_run.catalog_digest THEN
    RAISE EXCEPTION 'untrusted supplier cost input';
  END IF;
  INSERT INTO cost_evidence_test.mapping_costs
    VALUES(p_mapping,p_supplier,p_product,p_sku,p_cost,p_currency,now())
  ON CONFLICT(mapping_id) DO UPDATE SET
    supplier_id=excluded.supplier_id,product_id=excluded.product_id,sku=excluded.sku,
    unit_cost=excluded.unit_cost,currency=excluded.currency,updated_at=excluded.updated_at;
  INSERT INTO cost_evidence_test.pending_cost_evidence
    VALUES(p_run,p_mapping,p_supplier,p_product,p_sku,p_cost,p_currency,p_available,p_digest,now());
END $$;

CREATE FUNCTION cost_evidence_test.finish_run(p_run uuid,p_success boolean,p_events_saved boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_run cost_evidence_test.sync_runs%ROWTYPE;
  v_completed_at timestamptz;
BEGIN
  SELECT * INTO v_run FROM cost_evidence_test.sync_runs WHERE id=p_run FOR UPDATE;
  IF NOT FOUND OR v_run.status<>'running' THEN RAISE EXCEPTION 'sync run is not running'; END IF;
  IF p_success
     AND p_events_saved
     AND (SELECT count(*) FROM cost_evidence_test.sync_stage_attestations
          WHERE run_id=p_run AND succeeded
            AND catalog_digest=v_run.catalog_digest)=5
     AND NOT EXISTS (
       SELECT 1 FROM (VALUES
         ('supplier_catalog_validated'),('cache_upsert_complete'),
         ('absent_reconciliation_complete'),('mapping_cost_evaluation_complete'),
         ('change_events_persisted')
       ) required(stage)
       WHERE NOT EXISTS (
         SELECT 1 FROM cost_evidence_test.sync_stage_attestations a
         WHERE a.run_id=p_run AND a.stage=required.stage
           AND a.succeeded AND a.catalog_digest=v_run.catalog_digest
       )
     ) THEN
    v_completed_at := clock_timestamp();
    INSERT INTO cost_evidence_test.verified_cost_evidence(
      run_id,mapping_id,supplier_id,product_id,sku,unit_cost,currency,catalog_digest,completed_at
    )
    SELECT p.run_id,p.mapping_id,p.supplier_id,p.product_id,p.sku,p.unit_cost,p.currency,
           p.catalog_digest,v_completed_at
    FROM cost_evidence_test.pending_cost_evidence p
    WHERE p.run_id=p_run;
    UPDATE cost_evidence_test.sync_runs
      SET status='success',completed_at=v_completed_at,change_events_saved=true WHERE id=p_run;
  ELSE
    UPDATE cost_evidence_test.sync_runs
      SET status='failed',completed_at=clock_timestamp(),change_events_saved=false WHERE id=p_run;
  END IF;
END $$;

CREATE FUNCTION cost_evidence_test.is_eligible(
  p_mapping uuid,p_supplier text,p_product text,p_sku text,p_max_age interval
) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(
   SELECT 1
   FROM cost_evidence_test.verified_cost_evidence e
   JOIN cost_evidence_test.sync_runs r ON r.id=e.run_id AND r.status='success'
   JOIN cost_evidence_test.mapping_costs m ON m.mapping_id=e.mapping_id
   WHERE e.mapping_id=p_mapping AND e.supplier_id=p_supplier
     AND e.product_id=p_product AND e.sku=p_sku
     AND m.supplier_id=e.supplier_id AND m.product_id=e.product_id
     AND m.sku=e.sku AND m.unit_cost=e.unit_cost AND m.currency=e.currency
     AND e.currency='USD' AND e.unit_cost>0
     AND e.completed_at=r.completed_at
     AND e.verified_at >= now()-p_max_age
     AND e.catalog_digest=r.catalog_digest
 )
$$;

DO $$
DECLARE
  failed_run uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  event_failure_run uuid := 'abababab-3333-4bab-8bab-abababababab';
  incomplete_run uuid := 'acacacac-3333-4cac-8cac-acacacacacac';
  failed_stage_run uuid := 'adadadad-3333-4dad-8dad-adadadadadad';
  good_run uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  stale_run uuid := 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  invalid_run uuid := 'abababab-abab-4bab-8bab-abababababab';
  mapping uuid := 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  mapping_second uuid := 'dededede-dede-4ede-8ede-dededededede';
  snapshot_order uuid := 'abababab-1212-4bab-8bab-abababababab';
  snapshot_cost numeric;
  before_count integer;
BEGIN
  INSERT INTO cost_evidence_test.sync_runs VALUES
    (failed_run,'running','digest-fail',now(),NULL),
    (event_failure_run,'running','digest-event-fail',now(),NULL),
    (incomplete_run,'running','digest-incomplete',now(),NULL),
    (failed_stage_run,'running','digest-stage-fail',now(),NULL),
    (good_run,'running','digest-good',now(),NULL),
    (invalid_run,'running','digest-invalid',now(),NULL),
    (stale_run,'success','digest-stale',now()-interval '10 days',now()-interval '10 days');

  -- Reproduce the dangerous ordering: mapping cost changes, then later sync work fails.
  PERFORM cost_evidence_test.stage_cost(failed_run,mapping,'homscard','product-1','1290',1.25,'USD',true,'digest-fail');
  PERFORM cost_evidence_test.stage_cost(failed_run,mapping_second,'homscard','product-2','1288',2.50,'USD',true,'digest-fail');
  IF cost_evidence_test.is_eligible(mapping,'homscard','product-1','1290',interval '24 hours') THEN
    RAISE EXCEPTION 'running sync evidence was promoted before completion';
  END IF;
  PERFORM cost_evidence_test.finish_run(failed_run,false);
  IF (SELECT count(*) FROM cost_evidence_test.verified_cost_evidence WHERE run_id=failed_run)<>0
     OR (SELECT status FROM cost_evidence_test.sync_runs WHERE id=failed_run)<>'failed' THEN
    RAISE EXCEPTION 'failed run created trusted evidence';
  END IF;
  IF cost_evidence_test.is_eligible(mapping,'homscard','product-1','1290',interval '24 hours')
     OR cost_evidence_test.is_eligible(mapping_second,'homscard','product-2','1288',interval '24 hours') THEN
    RAISE EXCEPTION 'failed run cost was promoted';
  END IF;
  IF (SELECT count(*) FROM cost_evidence_test.mapping_costs WHERE mapping_id IN (mapping,mapping_second))<>2 THEN
    RAISE EXCEPTION 'partial-run mapping updates were not represented';
  END IF;

  -- Event persistence failure is fatal even if other stages and the worker success flag pass.
  PERFORM cost_evidence_test.stage_cost(event_failure_run,mapping,'homscard','product-1','1290',1.28,'USD',true,'digest-event-fail');
  PERFORM cost_evidence_test.record_stage(event_failure_run,'supplier_catalog_validated',true,'digest-event-fail',729);
  PERFORM cost_evidence_test.record_stage(event_failure_run,'cache_upsert_complete',true,'digest-event-fail',729);
  PERFORM cost_evidence_test.record_stage(event_failure_run,'absent_reconciliation_complete',true,'digest-event-fail',0);
  PERFORM cost_evidence_test.record_stage(event_failure_run,'mapping_cost_evaluation_complete',true,'digest-event-fail',58);
  PERFORM cost_evidence_test.record_stage(event_failure_run,'change_events_persisted',false,'digest-event-fail',3);
  PERFORM cost_evidence_test.finish_run(event_failure_run,true,true);
  IF (SELECT status FROM cost_evidence_test.sync_runs WHERE id=event_failure_run)<>'failed'
     OR (SELECT change_events_saved FROM cost_evidence_test.sync_runs WHERE id=event_failure_run) IS DISTINCT FROM false
     OR (SELECT count(*) FROM cost_evidence_test.verified_cost_evidence WHERE run_id=event_failure_run)<>0
     OR cost_evidence_test.is_eligible(mapping,'homscard','product-1','1290',interval '24 hours') THEN
    RAISE EXCEPTION 'change-event write failure was accepted as completed trusted evidence';
  END IF;

  -- A fully completed run creates evidence. Zero changes are a valid, explicit event-stage success.
  PERFORM cost_evidence_test.stage_cost(good_run,mapping,'homscard','product-1','1290',1.30,'USD',true,'digest-good');
  PERFORM cost_evidence_test.record_stage(good_run,'supplier_catalog_validated',true,'digest-good',729);
  PERFORM cost_evidence_test.record_stage(good_run,'cache_upsert_complete',true,'digest-good',729);
  PERFORM cost_evidence_test.record_stage(good_run,'absent_reconciliation_complete',true,'digest-good',0);
  PERFORM cost_evidence_test.record_stage(good_run,'mapping_cost_evaluation_complete',true,'digest-good',58);
  PERFORM cost_evidence_test.record_stage(good_run,'change_events_persisted',true,'digest-good',0);
  PERFORM cost_evidence_test.finish_run(good_run,true,true);
  IF NOT cost_evidence_test.is_eligible(mapping,'homscard','product-1','1290',interval '24 hours') THEN
    RAISE EXCEPTION 'completed fresh evidence was not accepted';
  END IF;
  -- Stage attestations are immutable audit evidence after recording.
  BEGIN
    UPDATE cost_evidence_test.sync_stage_attestations
      SET succeeded=false WHERE run_id=good_run AND stage='change_events_persisted';
    RAISE EXCEPTION 'stage attestation update was allowed';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM='stage attestation update was allowed' THEN RAISE; END IF;
  END;
  BEGIN
    DELETE FROM cost_evidence_test.sync_stage_attestations
      WHERE run_id=good_run AND stage='change_events_persisted';
    RAISE EXCEPTION 'stage attestation delete was allowed';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM='stage attestation delete was allowed' THEN RAISE; END IF;
  END;
  IF (SELECT count(*) FROM cost_evidence_test.sync_stage_attestations WHERE run_id=good_run)<>5 THEN
    RAISE EXCEPTION 'stage attestation audit history changed';
  END IF;
  INSERT INTO cost_evidence_test.order_cost_snapshots(order_id,mapping_id,evidence_id,supplier_unit_cost,currency)
  SELECT snapshot_order,e.mapping_id,e.id,e.unit_cost,e.currency
  FROM cost_evidence_test.verified_cost_evidence e
  WHERE e.run_id=good_run AND e.mapping_id=mapping
    AND cost_evidence_test.is_eligible(mapping,'homscard','product-1','1290',interval '24 hours');
  IF NOT FOUND THEN RAISE EXCEPTION 'verified cost was not captured in immutable order snapshot'; END IF;
  SELECT supplier_unit_cost INTO snapshot_cost FROM cost_evidence_test.order_cost_snapshots WHERE order_id=snapshot_order;
  BEGIN
    UPDATE cost_evidence_test.order_cost_snapshots SET supplier_unit_cost=99 WHERE order_id=snapshot_order;
    RAISE EXCEPTION 'historical order cost snapshot was mutable';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM='historical order cost snapshot was mutable' THEN RAISE; END IF;
  END;
  SELECT count(*) INTO before_count FROM cost_evidence_test.verified_cost_evidence;
  BEGIN
    PERFORM cost_evidence_test.stage_cost(good_run,mapping,'homscard','product-1','1290',1.31,'USD',true,'digest-good');
    RAISE EXCEPTION 'completed run accepted a second staged cost';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM='completed run accepted a second staged cost' THEN RAISE; END IF;
  END;
  IF (SELECT count(*) FROM cost_evidence_test.verified_cost_evidence)<>before_count THEN
    RAISE EXCEPTION 'duplicate stage changed verified evidence';
  END IF;

  -- Evidence is bound to the exact supplier/product/SKU and cannot authorize a different mapping.
  IF cost_evidence_test.is_eligible(mapping,'homscard','other-product','1290',interval '24 hours')
     OR cost_evidence_test.is_eligible(mapping,'homscard','product-1','1288',interval '24 hours')
     OR cost_evidence_test.is_eligible(mapping,'other-supplier','product-1','1290',interval '24 hours') THEN
    RAISE EXCEPTION 'evidence authorized a mismatched mapping';
  END IF;

  -- Stale evidence is rejected even when its run completed successfully.
  INSERT INTO cost_evidence_test.mapping_costs VALUES(
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','homscard','product-2','1288',2.00,'USD',now()-interval '10 days'
  );
  INSERT INTO cost_evidence_test.verified_cost_evidence(
    run_id,mapping_id,supplier_id,product_id,sku,unit_cost,currency,catalog_digest,completed_at,verified_at
  ) VALUES (
    stale_run,'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','homscard','product-2','1288',2.00,'USD',
    'digest-stale',now()-interval '10 days',now()-interval '10 days'
  );
  IF cost_evidence_test.is_eligible(
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','homscard','product-2','1288',interval '24 hours'
  ) THEN RAISE EXCEPTION 'stale evidence was accepted'; END IF;

  -- A subsequent cost change invalidates the old evidence for current eligibility,
  -- while the immutable historical evidence remains available for audit.
  UPDATE cost_evidence_test.mapping_costs SET unit_cost=1.40 WHERE mapping_id=mapping;
  IF (SELECT supplier_unit_cost FROM cost_evidence_test.order_cost_snapshots WHERE order_id=snapshot_order) IS DISTINCT FROM snapshot_cost
     OR snapshot_cost<>1.30 THEN
    RAISE EXCEPTION 'later catalog cost change rewrote historical order cost snapshot';
  END IF;
  IF cost_evidence_test.is_eligible(mapping,'homscard','product-1','1290',interval '24 hours') THEN
    RAISE EXCEPTION 'old evidence authorized a changed current mapping cost';
  END IF;
  IF (SELECT count(*) FROM cost_evidence_test.verified_cost_evidence WHERE run_id=good_run)<>1 THEN
    RAISE EXCEPTION 'historical evidence was overwritten';
  END IF;

  -- Missing required stage attestation prevents promotion.
  PERFORM cost_evidence_test.stage_cost(incomplete_run,mapping,'homscard','product-1','1290',1.29,'USD',true,'digest-incomplete');
  PERFORM cost_evidence_test.record_stage(incomplete_run,'supplier_catalog_validated',true,'digest-incomplete',729);
  PERFORM cost_evidence_test.record_stage(incomplete_run,'cache_upsert_complete',true,'digest-incomplete',729);
  PERFORM cost_evidence_test.record_stage(incomplete_run,'absent_reconciliation_complete',true,'digest-incomplete',0);
  PERFORM cost_evidence_test.record_stage(incomplete_run,'mapping_cost_evaluation_complete',true,'digest-incomplete',58);
  PERFORM cost_evidence_test.finish_run(incomplete_run,true,true);
  IF (SELECT status FROM cost_evidence_test.sync_runs WHERE id=incomplete_run)<>'failed'
     OR (SELECT count(*) FROM cost_evidence_test.verified_cost_evidence WHERE run_id=incomplete_run)<>0 THEN
    RAISE EXCEPTION 'missing event-stage attestation was accepted';
  END IF;

  -- A failed cache stage prevents evidence even when the remaining stages are recorded as successful.
  PERFORM cost_evidence_test.stage_cost(failed_stage_run,mapping,'homscard','product-1','1290',1.27,'USD',true,'digest-stage-fail');
  PERFORM cost_evidence_test.record_stage(failed_stage_run,'supplier_catalog_validated',true,'digest-stage-fail',729);
  PERFORM cost_evidence_test.record_stage(failed_stage_run,'cache_upsert_complete',false,'digest-stage-fail',300);
  PERFORM cost_evidence_test.record_stage(failed_stage_run,'absent_reconciliation_complete',true,'digest-stage-fail',0);
  PERFORM cost_evidence_test.record_stage(failed_stage_run,'mapping_cost_evaluation_complete',true,'digest-stage-fail',58);
  PERFORM cost_evidence_test.record_stage(failed_stage_run,'change_events_persisted',true,'digest-stage-fail',0);
  PERFORM cost_evidence_test.finish_run(failed_stage_run,true,true);
  IF (SELECT status FROM cost_evidence_test.sync_runs WHERE id=failed_stage_run)<>'failed'
     OR (SELECT count(*) FROM cost_evidence_test.verified_cost_evidence WHERE run_id=failed_stage_run)<>0 THEN
    RAISE EXCEPTION 'failed cache stage was accepted as trusted evidence';
  END IF;

  -- Invalid cost, unsupported currency, unavailable SKU, and digest mismatch all fail closed.
  BEGIN
    PERFORM cost_evidence_test.stage_cost(
      invalid_run,'ffffffff-ffff-4fff-8fff-ffffffffffff','homscard','product-3','777',0,'USD',true,'digest-good');
    RAISE EXCEPTION 'zero cost accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM='zero cost accepted' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM cost_evidence_test.stage_cost(
      invalid_run,'ffffffff-ffff-4fff-8fff-ffffffffffff','homscard','product-3','777','NaN'::numeric,'USD',true,'digest-invalid');
    RAISE EXCEPTION 'non-finite cost accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM='non-finite cost accepted' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM cost_evidence_test.stage_cost(
      invalid_run,'ffffffff-ffff-4fff-8fff-ffffffffffff','homscard','product-3','777',1,'EUR',true,'digest-good');
    RAISE EXCEPTION 'unsupported currency accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM='unsupported currency accepted' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM cost_evidence_test.stage_cost(
      invalid_run,'ffffffff-ffff-4fff-8fff-ffffffffffff','homscard','product-3','777',1,'USD',false,'digest-good');
    RAISE EXCEPTION 'unavailable SKU accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM='unavailable SKU accepted' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM cost_evidence_test.stage_cost(
      invalid_run,'ffffffff-ffff-4fff-8fff-ffffffffffff','homscard','product-3','777',1,'USD',true,'wrong-digest');
    RAISE EXCEPTION 'digest mismatch accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM='digest mismatch accepted' THEN RAISE; END IF;
  END;
END $$;

ROLLBACK;
