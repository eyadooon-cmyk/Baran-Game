-- Disposable row-lock contention model for catalog activation vs purchase disable.
-- This is a contract rehearsal only, not a production RPC.
\set ON_ERROR_STOP on
DROP SCHEMA IF EXISTS cm_lock_race CASCADE;
CREATE SCHEMA cm_lock_race;
CREATE TABLE cm_lock_race.products (
  id text PRIMARY KEY, active boolean NOT NULL, visible boolean NOT NULL,
  fulfillment_class text NOT NULL DEFAULT 'review_required'
);
CREATE TABLE cm_lock_race.controls (
  product_id text PRIMARY KEY REFERENCES cm_lock_race.products(id),
  purchase_allowed boolean NOT NULL
);
CREATE TABLE cm_lock_race.supplier_routes (
  supplier_id text PRIMARY KEY, enabled boolean NOT NULL
);
INSERT INTO cm_lock_race.products VALUES ('p1',true,true,'automatic_supplier');
INSERT INTO cm_lock_race.controls VALUES ('p1',true);
INSERT INTO cm_lock_race.supplier_routes VALUES ('homscard',true);

CREATE FUNCTION cm_lock_race.refresh(p_id text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE v_active boolean; v_purchase boolean; v_route boolean;
BEGIN
  SELECT p.active,c.purchase_allowed
    INTO v_active,v_purchase
  FROM cm_lock_race.products p
  JOIN cm_lock_race.controls c ON c.product_id=p.id
  WHERE p.id=p_id FOR UPDATE OF p,c;
  SELECT enabled INTO v_route FROM cm_lock_race.supplier_routes WHERE supplier_id='homscard' FOR UPDATE;
  UPDATE cm_lock_race.products
  SET fulfillment_class=CASE WHEN v_active AND v_purchase AND coalesce(v_route,false)
    THEN 'automatic_supplier' ELSE 'review_required' END
  WHERE id=p_id;
END $$;

CREATE FUNCTION cm_lock_race.activate(p_id text,p_delay numeric DEFAULT 0) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM cm_lock_race.products WHERE id=p_id FOR UPDATE;
  IF p_delay>0 THEN PERFORM pg_sleep(p_delay::double precision); END IF;
  UPDATE cm_lock_race.products SET active=true,visible=true WHERE id=p_id;
  UPDATE cm_lock_race.controls SET purchase_allowed=true WHERE product_id=p_id;
  PERFORM cm_lock_race.refresh(p_id);
END $$;

CREATE FUNCTION cm_lock_race.disable_purchase(p_id text,p_delay numeric DEFAULT 0) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM cm_lock_race.products WHERE id=p_id FOR UPDATE;
  IF p_delay>0 THEN PERFORM pg_sleep(p_delay::double precision); END IF;
  UPDATE cm_lock_race.products SET visible=false WHERE id=p_id;
  UPDATE cm_lock_race.controls SET purchase_allowed=false WHERE product_id=p_id;
  PERFORM cm_lock_race.refresh(p_id);
END $$;
UPDATE cm_lock_race.products SET visible=false WHERE id='p1';
SELECT cm_lock_race.refresh('p1');
DO $visibility$ BEGIN
  IF (SELECT fulfillment_class FROM cm_lock_race.products WHERE id='p1') <> 'automatic_supplier' THEN
    RAISE EXCEPTION 'hidden product was incorrectly demoted by visibility alone';
  END IF;
END $visibility$;
UPDATE cm_lock_race.products SET visible=true WHERE id='p1';
SELECT 'PASS: disposable product-row lock fixture ready; visibility excluded from eligibility' AS result;
