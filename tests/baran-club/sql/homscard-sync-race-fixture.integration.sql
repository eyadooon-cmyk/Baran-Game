-- Shared disposable PostgreSQL state for a real two-session HomsCard promotion race.
\set ON_ERROR_STOP on
DROP SCHEMA IF EXISTS hc_sync_race CASCADE;
CREATE SCHEMA hc_sync_race;
CREATE TABLE hc_sync_race.runs(run_id uuid PRIMARY KEY,digest text NOT NULL,status text NOT NULL DEFAULT 'running');
CREATE TABLE hc_sync_race.staged(run_id uuid NOT NULL,sku text NOT NULL,cost numeric NOT NULL,PRIMARY KEY(run_id,sku));
CREATE TABLE hc_sync_race.cache(sku text PRIMARY KEY,digest text NOT NULL);
CREATE TABLE hc_sync_race.mappings(sku text PRIMARY KEY,cost numeric NOT NULL);
CREATE TABLE hc_sync_race.events(event_key text PRIMARY KEY,run_id uuid NOT NULL);
CREATE TABLE hc_sync_race.evidence(run_id uuid NOT NULL,sku text NOT NULL,digest text NOT NULL,PRIMARY KEY(run_id,sku));
CREATE TABLE hc_sync_race.receipts(run_id uuid PRIMARY KEY,digest text NOT NULL,result jsonb NOT NULL);
INSERT INTO hc_sync_race.runs VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','race-digest','running');
INSERT INTO hc_sync_race.staged VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','SKU-1',1.25),
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','SKU-2',2.50);
CREATE FUNCTION hc_sync_race.promote(p_run uuid,p_digest text,p_delay numeric DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v hc_sync_race.runs%ROWTYPE; prior hc_sync_race.receipts%ROWTYPE; result_value jsonb;
BEGIN
 SELECT * INTO v FROM hc_sync_race.runs WHERE run_id=p_run FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'unknown run'; END IF;
 SELECT * INTO prior FROM hc_sync_race.receipts WHERE run_id=p_run;
 IF FOUND THEN
   IF prior.digest IS DISTINCT FROM p_digest THEN RAISE EXCEPTION 'idempotency payload conflict'; END IF;
   RETURN prior.result;
 END IF;
 IF v.status<>'running' OR v.digest IS DISTINCT FROM p_digest THEN RAISE EXCEPTION 'run/digest mismatch'; END IF;
 IF p_delay>0 THEN PERFORM pg_sleep(p_delay::double precision); END IF;
 INSERT INTO hc_sync_race.cache SELECT sku,p_digest FROM hc_sync_race.staged WHERE run_id=p_run
 ON CONFLICT(sku) DO UPDATE SET digest=excluded.digest;
 INSERT INTO hc_sync_race.mappings SELECT sku,cost FROM hc_sync_race.staged WHERE run_id=p_run
 ON CONFLICT(sku) DO UPDATE SET cost=excluded.cost;
 INSERT INTO hc_sync_race.events SELECT p_run::text||':'||sku,p_run FROM hc_sync_race.staged WHERE run_id=p_run
 ON CONFLICT(event_key) DO NOTHING;
 INSERT INTO hc_sync_race.evidence SELECT run_id,sku,p_digest FROM hc_sync_race.staged WHERE run_id=p_run
 ON CONFLICT(run_id,sku) DO NOTHING;
 result_value:=jsonb_build_object('run_id',p_run,'digest',p_digest,'rows',(SELECT count(*) FROM hc_sync_race.staged WHERE run_id=p_run));
 INSERT INTO hc_sync_race.receipts VALUES(p_run,p_digest,result_value);
 UPDATE hc_sync_race.runs SET status='success' WHERE run_id=p_run;
 RETURN result_value;
END $$;
SELECT 'PASS: HomsCard two-session promotion race fixture ready' AS result;
