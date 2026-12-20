-- Disposable atomic-promotion model for the HomsCard catalog sync.
-- This is NOT the production worker, Supabase schema, or a deployed RPC.
-- All writes are confined to the homscard_atomic_test schema and are dropped at the end.
\set ON_ERROR_STOP on
BEGIN;

CREATE SCHEMA homscard_atomic_test;
SET LOCAL search_path=homscard_atomic_test,pg_catalog;

CREATE TABLE runs(
  id uuid PRIMARY KEY,
  digest text NOT NULL,
  expected_chunks integer NOT NULL CHECK(expected_chunks>0),
  status text NOT NULL CHECK(status IN ('running','success','failed')),
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  supplier_enabled boolean NOT NULL DEFAULT true,
  stale boolean NOT NULL DEFAULT false,
  mapping_version integer NOT NULL DEFAULT 1
);
CREATE TABLE chunks(
  run_id uuid NOT NULL REFERENCES runs(id),
  chunk_no integer NOT NULL CHECK(chunk_no>0),
  digest text NOT NULL,
  rows jsonb NOT NULL CHECK(jsonb_typeof(rows)='array'),
  PRIMARY KEY(run_id,chunk_no)
);
CREATE TABLE stages(
  run_id uuid NOT NULL REFERENCES runs(id),
  stage text NOT NULL CHECK(stage IN (
    'supplier_catalog_validated','cache_upsert_complete',
    'absent_reconciliation_complete','mapping_cost_evaluation_complete',
    'change_events_persisted'
  )),
  digest text NOT NULL,
  succeeded boolean NOT NULL,
  row_count integer NOT NULL CHECK(row_count>=0),
  PRIMARY KEY(run_id,stage)
);
CREATE TABLE staged_mappings(
  run_id uuid NOT NULL REFERENCES runs(id),
  mapping_id text NOT NULL,
  supplier_sku text NOT NULL,
  cost numeric NOT NULL CHECK(cost>0),
  currency text NOT NULL CHECK(currency='USD'),
  preferred_count integer NOT NULL CHECK(preferred_count>=0),
  identity_version integer NOT NULL,
  available boolean NOT NULL,
  PRIMARY KEY(run_id,mapping_id)
);
CREATE TABLE live_cache(
  supplier_sku text PRIMARY KEY,
  payload jsonb NOT NULL,
  digest text NOT NULL,
  is_present boolean NOT NULL
);
CREATE TABLE live_mappings(
  mapping_id text PRIMARY KEY,
  supplier_sku text NOT NULL,
  cost numeric NOT NULL,
  currency text NOT NULL,
  identity_version integer NOT NULL
);
CREATE TABLE change_events(
  event_key text PRIMARY KEY,
  run_id uuid NOT NULL,
  supplier_sku text NOT NULL,
  event_payload jsonb NOT NULL
);
CREATE TABLE cost_evidence(
  run_id uuid NOT NULL,
  mapping_id text NOT NULL,
  supplier_sku text NOT NULL,
  cost numeric NOT NULL,
  currency text NOT NULL,
  digest text NOT NULL,
  PRIMARY KEY(run_id,mapping_id)
);
CREATE TABLE receipts(
  run_id uuid PRIMARY KEY,
  digest text NOT NULL,
  result jsonb NOT NULL,
  committed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- Sentinels prove this catalog process does not reach order or money surfaces.
CREATE TABLE protected_orders(id text PRIMARY KEY,status text NOT NULL,total numeric NOT NULL);
CREATE TABLE protected_fulfillment(order_id text PRIMARY KEY,provider_ref text NOT NULL,cost numeric NOT NULL);
CREATE TABLE protected_wallets(user_id text PRIMARY KEY,balance numeric NOT NULL);
CREATE TABLE protected_payment_intents(id text PRIMARY KEY,status text NOT NULL,amount numeric NOT NULL);
CREATE TABLE protected_supplier_attempts(id text PRIMARY KEY,status text NOT NULL);
CREATE TABLE protected_dispatch_logs(id text PRIMARY KEY,event text NOT NULL);
INSERT INTO protected_orders VALUES('order-1','completed',100);
INSERT INTO protected_fulfillment VALUES('order-1','HC-OLD-1',60);
INSERT INTO protected_wallets VALUES('customer-1',25);
INSERT INTO protected_payment_intents VALUES('pi-1','paid',100);
INSERT INTO protected_supplier_attempts VALUES('attempt-1','succeeded');
INSERT INTO protected_dispatch_logs VALUES('dispatch-1','delivered');

CREATE FUNCTION record_stage(p_run uuid,p_stage text,p_digest text,p_ok boolean,p_count integer)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE v runs%ROWTYPE;
BEGIN
  SELECT * INTO v FROM runs WHERE id=p_run FOR UPDATE;
  IF NOT FOUND OR v.status<>'running' THEN RAISE EXCEPTION 'run not running'; END IF;
  IF p_digest IS DISTINCT FROM v.digest OR p_count IS NULL OR p_count<0 THEN
    RAISE EXCEPTION 'stage digest/count mismatch';
  END IF;
  INSERT INTO stages VALUES(p_run,p_stage,p_digest,p_ok,p_count);
END;
$$;

CREATE FUNCTION promote(p_run uuid,p_fail text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v runs%ROWTYPE;
  v_prior receipts%ROWTYPE;
  v_chunk_count integer;
  v_result jsonb;
  v_bad boolean;
BEGIN
  SELECT * INTO v FROM runs WHERE id=p_run FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown run'; END IF;
  SELECT * INTO v_prior FROM receipts WHERE run_id=p_run;
  IF FOUND THEN
    IF v_prior.digest IS DISTINCT FROM v.digest THEN RAISE EXCEPTION 'idempotency payload conflict'; END IF;
    RETURN v_prior.result;
  END IF;
  IF v.status<>'running' OR v.stale OR NOT v.supplier_enabled THEN
    RAISE EXCEPTION 'run is stale, closed, or supplier disabled';
  END IF;
  SELECT count(*) INTO v_chunk_count FROM chunks WHERE run_id=p_run;
  IF v_chunk_count<>v.expected_chunks OR EXISTS(
    SELECT 1 FROM chunks WHERE run_id=p_run AND digest<>v.digest
  ) THEN RAISE EXCEPTION 'chunk set incomplete or digest mismatch'; END IF;
  IF (SELECT count(*) FROM stages WHERE run_id=p_run AND succeeded AND digest=v.digest)<>5
     OR EXISTS(
       SELECT 1 FROM (VALUES
         ('supplier_catalog_validated'),('cache_upsert_complete'),
         ('absent_reconciliation_complete'),('mapping_cost_evaluation_complete'),
         ('change_events_persisted')
       ) req(stage)
       WHERE NOT EXISTS(
         SELECT 1 FROM stages s WHERE s.run_id=p_run AND s.stage=req.stage
           AND s.succeeded AND s.digest=v.digest
       )
     ) THEN RAISE EXCEPTION 'required stage attestations incomplete'; END IF;
  IF EXISTS(
    SELECT 1 FROM staged_mappings
    WHERE run_id=p_run AND (NOT available OR preferred_count<>1 OR identity_version<>v.mapping_version)
  ) THEN RAISE EXCEPTION 'mapping identity, preferred mapping, or availability invalid'; END IF;
  IF EXISTS(
    SELECT supplier_sku FROM staged_mappings WHERE run_id=p_run
    GROUP BY supplier_sku HAVING count(*)>1
  ) THEN RAISE EXCEPTION 'ambiguous supplier SKU'; END IF;

  -- Each write below belongs to this function transaction. Injected exceptions
  -- must roll back every earlier write in this promotion.
  INSERT INTO live_cache(supplier_sku,payload,digest,is_present)
  SELECT x->>'sku',x,v.digest,true
  FROM chunks c CROSS JOIN LATERAL jsonb_array_elements(c.rows) x
  WHERE c.run_id=p_run
  ON CONFLICT(supplier_sku) DO UPDATE SET
    payload=excluded.payload,digest=excluded.digest,is_present=true;
  IF p_fail='cache' THEN RAISE EXCEPTION 'injected cache failure'; END IF;

  UPDATE live_cache SET is_present=false
  WHERE is_present AND supplier_sku NOT IN (
    SELECT x->>'sku' FROM chunks c CROSS JOIN LATERAL jsonb_array_elements(c.rows) x
    WHERE c.run_id=p_run
  );
  IF p_fail='absent' THEN RAISE EXCEPTION 'injected absent reconciliation failure'; END IF;

  INSERT INTO live_mappings(mapping_id,supplier_sku,cost,currency,identity_version)
  SELECT mapping_id,supplier_sku,cost,currency,identity_version
  FROM staged_mappings WHERE run_id=p_run
  ON CONFLICT(mapping_id) DO UPDATE SET
    supplier_sku=excluded.supplier_sku,cost=excluded.cost,
    currency=excluded.currency,identity_version=excluded.identity_version;
  IF p_fail='mapping' THEN RAISE EXCEPTION 'injected mapping cost failure'; END IF;

  INSERT INTO change_events(event_key,run_id,supplier_sku,event_payload)
  SELECT p_run::text||':'||(x->>'sku'),p_run,x->>'sku',x
  FROM chunks c CROSS JOIN LATERAL jsonb_array_elements(c.rows) x
  WHERE c.run_id=p_run AND coalesce(x->>'changed','false')='true'
  ON CONFLICT(event_key) DO NOTHING;
  IF p_fail='events' THEN RAISE EXCEPTION 'injected event persistence failure'; END IF;

  INSERT INTO cost_evidence(run_id,mapping_id,supplier_sku,cost,currency,digest)
  SELECT run_id,mapping_id,supplier_sku,cost,currency,v.digest
  FROM staged_mappings WHERE run_id=p_run;
  IF p_fail='evidence' THEN RAISE EXCEPTION 'injected evidence failure'; END IF;

  v_result:=jsonb_build_object(
    'run_id',p_run,'digest',v.digest,'cache_rows',v_chunk_count,
    'mapping_rows',(SELECT count(*) FROM staged_mappings WHERE run_id=p_run),
    'change_events',(SELECT count(*) FROM change_events WHERE run_id=p_run)
  );
  INSERT INTO receipts(run_id,digest,result) VALUES(p_run,v.digest,v_result);
  IF p_fail='receipt' THEN RAISE EXCEPTION 'injected receipt failure'; END IF;
  UPDATE runs SET status='success' WHERE id=p_run;
  RETURN v_result;
END;
$$;

CREATE FUNCTION seed_run(p_id uuid,p_digest text,p_chunks integer DEFAULT 2)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO runs(id,digest,expected_chunks,status) VALUES(p_id,p_digest,p_chunks,'running');
  INSERT INTO chunks VALUES
   (p_id,1,p_digest,jsonb_build_array(
     jsonb_build_object('sku','1001','price',1.25,'changed',true))),
   (p_id,2,p_digest,jsonb_build_array(
     jsonb_build_object('sku','1002','price',2.50,'changed',false)));
  INSERT INTO staged_mappings VALUES
   (p_id,'map-1001','1001',1.25,'USD',1,1,true),
   (p_id,'map-1002','1002',2.50,'USD',1,1,true);
  PERFORM record_stage(p_id,'supplier_catalog_validated',p_digest,true,2);
  PERFORM record_stage(p_id,'cache_upsert_complete',p_digest,true,2);
  PERFORM record_stage(p_id,'absent_reconciliation_complete',p_digest,true,0);
  PERFORM record_stage(p_id,'mapping_cost_evaluation_complete',p_digest,true,2);
  PERFORM record_stage(p_id,'change_events_persisted',p_digest,true,1);
END;
$$;

DO $$
DECLARE
  v_id uuid;
  v_digest text;
  v_before jsonb;
  v_after jsonb;
  v_result jsonb;
  v_fail text;
  v_count integer;
BEGIN
  -- Baseline cache state, including one row expected to become absent.
  INSERT INTO live_cache VALUES
    ('old-absent','{"sku":"old-absent"}','old-digest',true),
    ('1001','{"sku":"1001","price":1.00}','old-digest',true);

  -- Every authoritative write boundary is failure-injected and must roll back.
  FOREACH v_fail IN ARRAY ARRAY['cache','absent','mapping','events','evidence','receipt'] LOOP
    v_id:=md5(v_fail)::uuid;
    v_digest:='failure-'||v_fail;
    PERFORM seed_run(v_id,v_digest,2);
    v_before:=jsonb_build_object(
      'cache',(SELECT md5(coalesce(string_agg(to_jsonb(t)::text,'|' ORDER BY supplier_sku),'')) FROM live_cache t),
      'mappings',(SELECT md5(coalesce(string_agg(to_jsonb(t)::text,'|' ORDER BY mapping_id),'')) FROM live_mappings t),
      'events',(SELECT count(*) FROM change_events),
      'evidence',(SELECT count(*) FROM cost_evidence),
      'receipts',(SELECT count(*) FROM receipts)
    );
    BEGIN
      PERFORM promote(v_id,v_fail);
      RAISE EXCEPTION 'failure injection did not fail: %',v_fail;
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM='failure injection did not fail: '||v_fail THEN RAISE; END IF;
    END;
    v_after:=jsonb_build_object(
      'cache',(SELECT md5(coalesce(string_agg(to_jsonb(t)::text,'|' ORDER BY supplier_sku),'')) FROM live_cache t),
      'mappings',(SELECT md5(coalesce(string_agg(to_jsonb(t)::text,'|' ORDER BY mapping_id),'')) FROM live_mappings t),
      'events',(SELECT count(*) FROM change_events),
      'evidence',(SELECT count(*) FROM cost_evidence),
      'receipts',(SELECT count(*) FROM receipts)
    );
    IF v_after IS DISTINCT FROM v_before THEN RAISE EXCEPTION 'partial promotion survived failure at %',v_fail; END IF;
    IF (SELECT status FROM runs WHERE id=v_id)<>'running' THEN
      RAISE EXCEPTION 'failed transaction changed run state at %',v_fail;
    END IF;
  END LOOP;

  -- Successful multi-chunk promotion and replay return the same durable receipt.
  v_id:='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  PERFORM seed_run(v_id,'good-digest',2);
  v_result:=promote(v_id,NULL);
  IF (SELECT status FROM runs WHERE id=v_id)<>'success'
     OR (SELECT count(*) FROM cost_evidence WHERE run_id=v_id)<>2
     OR (SELECT count(*) FROM change_events WHERE run_id=v_id)<>1
     OR (SELECT is_present FROM live_cache WHERE supplier_sku='old-absent') IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'successful promotion did not commit the complete set';
  END IF;
  IF promote(v_id,NULL) IS DISTINCT FROM v_result THEN RAISE EXCEPTION 'same-key retry did not replay receipt'; END IF;
  IF (SELECT count(*) FROM receipts WHERE run_id=v_id)<>1 THEN RAISE EXCEPTION 'duplicate receipt on replay'; END IF;

  -- An explicitly successful zero-event stage is valid and produces zero events.
  v_id:='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  PERFORM seed_run(v_id,'zero-event-digest',2);
  UPDATE chunks SET rows=jsonb_set(rows,'{0,changed}','false'::jsonb) WHERE run_id=v_id;
  UPDATE stages SET row_count=0 WHERE run_id=v_id AND stage='change_events_persisted';
  v_result:=promote(v_id,NULL);
  IF (SELECT count(*) FROM change_events WHERE run_id=v_id)<>0 THEN
    RAISE EXCEPTION 'zero-event successful run generated events';
  END IF;

  -- Missing chunk and digest mismatch fail closed.
  v_id:='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  PERFORM seed_run(v_id,'missing-chunk-digest',2);
  DELETE FROM chunks WHERE run_id=v_id AND chunk_no=2;
  BEGIN PERFORM promote(v_id,NULL); RAISE EXCEPTION 'missing chunk accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM='missing chunk accepted' THEN RAISE; END IF; END;

  v_id:='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  PERFORM seed_run(v_id,'wrong-digest',2);
  UPDATE chunks SET digest='other-digest' WHERE run_id=v_id AND chunk_no=2;
  BEGIN PERFORM promote(v_id,NULL); RAISE EXCEPTION 'digest mismatch accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM='digest mismatch accepted' THEN RAISE; END IF; END;

  -- Missing/failed stage, stale run, and disabled supplier all fail closed.
  v_id:='12121212-1212-4212-8212-121212121212';
  PERFORM seed_run(v_id,'missing-stage',2);
  DELETE FROM stages WHERE run_id=v_id AND stage='change_events_persisted';
  BEGIN PERFORM promote(v_id,NULL); RAISE EXCEPTION 'missing stage accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM='missing stage accepted' THEN RAISE; END IF; END;

  v_id:='13131313-1313-4313-8313-131313131313';
  PERFORM seed_run(v_id,'stale-run',2);
  UPDATE runs SET stale=true WHERE id=v_id;
  BEGIN PERFORM promote(v_id,NULL); RAISE EXCEPTION 'stale run accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM='stale run accepted' THEN RAISE; END IF; END;

  v_id:='14141414-1414-4414-8414-141414141414';
  PERFORM seed_run(v_id,'supplier-disabled',2);
  UPDATE runs SET supplier_enabled=false WHERE id=v_id;
  BEGIN PERFORM promote(v_id,NULL); RAISE EXCEPTION 'disabled supplier accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM='disabled supplier accepted' THEN RAISE; END IF; END;

  -- Changed mapping identity, duplicate preferred mapping, and ambiguous SKU fail closed.
  v_id:='15151515-1515-4515-8515-151515151515';
  PERFORM seed_run(v_id,'mapping-version-change',2);
  UPDATE runs SET mapping_version=2 WHERE id=v_id;
  BEGIN PERFORM promote(v_id,NULL); RAISE EXCEPTION 'changed mapping identity accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM='changed mapping identity accepted' THEN RAISE; END IF; END;

  v_id:='16161616-1616-4616-8616-161616161616';
  PERFORM seed_run(v_id,'duplicate-preferred',2);
  UPDATE staged_mappings SET preferred_count=2 WHERE run_id=v_id AND mapping_id='map-1001';
  BEGIN PERFORM promote(v_id,NULL); RAISE EXCEPTION 'duplicate preferred mapping accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM='duplicate preferred mapping accepted' THEN RAISE; END IF; END;

  v_id:='17171717-1717-4717-8717-171717171717';
  PERFORM seed_run(v_id,'ambiguous-sku',2);
  UPDATE staged_mappings SET supplier_sku='1001' WHERE run_id=v_id AND mapping_id='map-1002';
  BEGIN PERFORM promote(v_id,NULL); RAISE EXCEPTION 'ambiguous SKU accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM='ambiguous SKU accepted' THEN RAISE; END IF; END;

  -- Same run id with a changed digest cannot replay a prior receipt.
  UPDATE runs SET digest='tampered-digest' WHERE id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  BEGIN
    PERFORM promote('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',NULL);
    RAISE EXCEPTION 'same run id with changed digest accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM='same run id with changed digest accepted' THEN RAISE; END IF;
  END;

  -- Order, fulfillment, wallet, payment, supplier-attempt and dispatch sentinels are unchanged.
  IF (SELECT total FROM protected_orders WHERE id='order-1')<>100
     OR (SELECT cost FROM protected_fulfillment WHERE order_id='order-1')<>60
     OR (SELECT balance FROM protected_wallets WHERE user_id='customer-1')<>25
     OR (SELECT amount FROM protected_payment_intents WHERE id='pi-1')<>100
     OR (SELECT status FROM protected_supplier_attempts WHERE id='attempt-1')<>'succeeded'
     OR (SELECT event FROM protected_dispatch_logs WHERE id='dispatch-1')<>'delivered' THEN
    RAISE EXCEPTION 'catalog promotion touched a protected commerce surface';
  END IF;
END;
$$;

ROLLBACK;
