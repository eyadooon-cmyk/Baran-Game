-- Shared disposable PostgreSQL schema for real multi-session catalog mutation contention.
\set ON_ERROR_STOP on
DROP SCHEMA IF EXISTS cm_concurrency CASCADE;
CREATE SCHEMA cm_concurrency;
CREATE TABLE cm_concurrency.products (id text PRIMARY KEY, name text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE cm_concurrency.receipts (actor text NOT NULL, request_id uuid NOT NULL, payload jsonb NOT NULL, result jsonb NOT NULL, PRIMARY KEY(actor,request_id));
CREATE TABLE cm_concurrency.audit (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, actor text NOT NULL, request_id uuid NOT NULL, product_id text NOT NULL);
CREATE FUNCTION cm_concurrency.mutate(p_actor text,p_request uuid,p_product text,p_name text,p_delay_seconds numeric DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE prior cm_concurrency.receipts%ROWTYPE; v_result jsonb;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(p_actor || ':' || p_request::text,0));
 SELECT * INTO prior FROM cm_concurrency.receipts WHERE actor=p_actor AND request_id=p_request;
 IF FOUND THEN
  IF prior.payload IS DISTINCT FROM jsonb_build_object('product_id',p_product,'name',p_name) THEN RAISE EXCEPTION 'idempotency payload conflict'; END IF;
  RETURN prior.result;
 END IF;
 IF p_delay_seconds>0 THEN PERFORM pg_sleep(p_delay_seconds::double precision); END IF;
 INSERT INTO cm_concurrency.products(id,name) VALUES(p_product,p_name)
 ON CONFLICT(id) DO UPDATE SET name=excluded.name,updated_at=now();
 INSERT INTO cm_concurrency.audit(actor,request_id,product_id) VALUES(p_actor,p_request,p_product);
 v_result:=jsonb_build_object('ok',true,'product_id',p_product,'name',p_name);
 INSERT INTO cm_concurrency.receipts(actor,request_id,payload,result)
 VALUES(p_actor,p_request,jsonb_build_object('product_id',p_product,'name',p_name),v_result);
 RETURN v_result;
END $$;
SELECT 'PASS: shared disposable PostgreSQL concurrency fixture created' AS result;
