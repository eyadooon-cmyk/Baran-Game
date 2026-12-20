-- Disposable production-shaped row-lock contention model for catalog activation vs purchase disable.
-- This is a contract rehearsal only, not a production RPC.
\set ON_ERROR_STOP on
DROP SCHEMA IF EXISTS cm_lock_race CASCADE;
CREATE SCHEMA cm_lock_race;
CREATE TABLE cm_lock_race.products (
  id text PRIMARY KEY, active boolean NOT NULL, visible boolean NOT NULL,
  fulfillment_class text NOT NULL DEFAULT 'review_required'
);
CREATE TABLE cm_lock_race.controls (
  scope text NOT NULL, scope_key text NOT NULL, purchase_allowed boolean NOT NULL,
  PRIMARY KEY(scope,scope_key)
);
CREATE TABLE cm_lock_race.supplier_routes (
  supplier_id text PRIMARY KEY, active boolean NOT NULL,
  integration_enabled boolean NOT NULL, execution_enabled boolean NOT NULL,
  connection_ready boolean NOT NULL
);
INSERT INTO cm_lock_race.products VALUES ('p1',true,true,'automatic_supplier');
INSERT INTO cm_lock_race.controls VALUES
  ('store','checkout',true),('supplier','homscard',true),('product','SKU-P1',true);
INSERT INTO cm_lock_race.supplier_routes VALUES ('homscard',true,true,true,true);

CREATE FUNCTION cm_lock_race.refresh(p_id text) RETURNS void
LANGUAGE plpgsql AS $refresh$
DECLARE
  v_active boolean; v_control_count integer; v_controls_ok boolean;
  v_route_active boolean; v_integration boolean; v_execution boolean; v_ready boolean;
BEGIN
  PERFORM 1 FROM cm_lock_race.products WHERE id=p_id FOR UPDATE;
  PERFORM 1 FROM cm_lock_race.controls
    WHERE (scope='store' AND scope_key='checkout')
       OR (scope='supplier' AND scope_key='homscard')
       OR (scope='product' AND scope_key='SKU-P1')
    ORDER BY scope,scope_key FOR UPDATE;
  SELECT active INTO v_active FROM cm_lock_race.products WHERE id=p_id;
  SELECT count(*),coalesce(bool_and(purchase_allowed),false)
    INTO v_control_count,v_controls_ok
  FROM cm_lock_race.controls
  WHERE (scope='store' AND scope_key='checkout')
     OR (scope='supplier' AND scope_key='homscard')
     OR (scope='product' AND scope_key='SKU-P1');
  SELECT active,integration_enabled,execution_enabled,connection_ready
    INTO v_route_active,v_integration,v_execution,v_ready
  FROM cm_lock_race.supplier_routes WHERE supplier_id='homscard' FOR UPDATE;
  UPDATE cm_lock_race.products
  SET fulfillment_class=CASE
    WHEN v_active AND v_control_count=3 AND v_controls_ok
      AND coalesce(v_route_active,false) AND coalesce(v_integration,false)
      AND coalesce(v_execution,false) AND coalesce(v_ready,false)
    THEN 'automatic_supplier' ELSE 'review_required' END
  WHERE id=p_id;
END $refresh$;

CREATE FUNCTION cm_lock_race.activate(p_id text,p_delay numeric DEFAULT 0) RETURNS void
LANGUAGE plpgsql AS $activate$
BEGIN
  PERFORM 1 FROM cm_lock_race.products WHERE id=p_id FOR UPDATE;
  IF p_delay>0 THEN PERFORM pg_sleep(p_delay::double precision); END IF;
  UPDATE cm_lock_race.products SET active=true,visible=true WHERE id=p_id;
  UPDATE cm_lock_race.controls SET purchase_allowed=true
    WHERE scope='product' AND scope_key='SKU-P1';
  PERFORM cm_lock_race.refresh(p_id);
END $activate$;

CREATE FUNCTION cm_lock_race.disable_purchase(p_id text,p_delay numeric DEFAULT 0) RETURNS void
LANGUAGE plpgsql AS $disable$
BEGIN
  PERFORM 1 FROM cm_lock_race.products WHERE id=p_id FOR UPDATE;
  IF p_delay>0 THEN PERFORM pg_sleep(p_delay::double precision); END IF;
  UPDATE cm_lock_race.products SET visible=false WHERE id=p_id;
  UPDATE cm_lock_race.controls SET purchase_allowed=false
    WHERE scope='product' AND scope_key='SKU-P1';
  PERFORM cm_lock_race.refresh(p_id);
END $disable$;

-- Visibility is presentation-only; it must not affect trusted fulfillment provenance.
UPDATE cm_lock_race.products SET visible=false WHERE id='p1';
SELECT cm_lock_race.refresh('p1');
DO $visibility$ BEGIN
  IF (SELECT fulfillment_class FROM cm_lock_race.products WHERE id='p1') <> 'automatic_supplier' THEN
    RAISE EXCEPTION 'hidden product was incorrectly demoted by visibility alone';
  END IF;
END $visibility$;
UPDATE cm_lock_race.products SET visible=true WHERE id='p1';

-- Each of the three production control scopes independently fails closed.
DO $controls$ DECLARE r record; BEGIN
  FOR r IN SELECT scope,scope_key FROM cm_lock_race.controls ORDER BY scope,scope_key LOOP
    UPDATE cm_lock_race.controls SET purchase_allowed=false
      WHERE scope=r.scope AND scope_key=r.scope_key;
    PERFORM cm_lock_race.refresh('p1');
    IF (SELECT fulfillment_class FROM cm_lock_race.products WHERE id='p1') <> 'review_required' THEN
      RAISE EXCEPTION 'disabled control did not demote provenance: %/%',r.scope,r.scope_key;
    END IF;
    UPDATE cm_lock_race.controls SET purchase_allowed=true
      WHERE scope=r.scope AND scope_key=r.scope_key;
    PERFORM cm_lock_race.refresh('p1');
  END LOOP;
END $controls$;

-- Supplier readiness is conjunctive; any missing readiness gate fails closed.
UPDATE cm_lock_race.supplier_routes SET active=false WHERE supplier_id='homscard';
SELECT cm_lock_race.refresh('p1');
DO $route$ BEGIN
  IF (SELECT fulfillment_class FROM cm_lock_race.products WHERE id='p1') <> 'review_required' THEN
    RAISE EXCEPTION 'inactive supplier route did not demote provenance';
  END IF;
END $route$;
UPDATE cm_lock_race.supplier_routes SET active=true,integration_enabled=false WHERE supplier_id='homscard';
SELECT cm_lock_race.refresh('p1');
DO $route$ BEGIN
  IF (SELECT fulfillment_class FROM cm_lock_race.products WHERE id='p1') <> 'review_required' THEN
    RAISE EXCEPTION 'disabled supplier integration did not demote provenance';
  END IF;
END $route$;
UPDATE cm_lock_race.supplier_routes SET integration_enabled=true,execution_enabled=false WHERE supplier_id='homscard';
SELECT cm_lock_race.refresh('p1');
DO $route$ BEGIN
  IF (SELECT fulfillment_class FROM cm_lock_race.products WHERE id='p1') <> 'review_required' THEN
    RAISE EXCEPTION 'disabled supplier execution did not demote provenance';
  END IF;
END $route$;
UPDATE cm_lock_race.supplier_routes SET execution_enabled=true,connection_ready=false WHERE supplier_id='homscard';
SELECT cm_lock_race.refresh('p1');
DO $route$ BEGIN
  IF (SELECT fulfillment_class FROM cm_lock_race.products WHERE id='p1') <> 'review_required' THEN
    RAISE EXCEPTION 'unready supplier connection did not demote provenance';
  END IF;
END $route$;
UPDATE cm_lock_race.supplier_routes SET connection_ready=true WHERE supplier_id='homscard';
SELECT cm_lock_race.refresh('p1');
SELECT 'PASS: three control scopes, supplier readiness, and visibility-independent eligibility' AS result;
