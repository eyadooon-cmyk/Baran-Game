-- Disposable lock-contract rehearsal for HomsCard purchase controls.
-- Models the required serialization only; it does not install or call production RPCs.
\set ON_ERROR_STOP on
CREATE SCHEMA hc_gate_race;
CREATE TABLE hc_gate_race.purchase_controls(
  scope text NOT NULL,
  scope_key text NOT NULL,
  enabled boolean NOT NULL,
  PRIMARY KEY(scope,scope_key)
);
INSERT INTO hc_gate_race.purchase_controls VALUES
 ('store','checkout',true),('supplier','homscard',true),('product','2420',true);

CREATE FUNCTION hc_gate_race.checkout_authorize(p_pause_seconds numeric DEFAULT 0)
RETURNS boolean LANGUAGE plpgsql
SET search_path=pg_catalog,hc_gate_race AS $$
DECLARE r record; v_enabled boolean; v_allowed boolean:=true;
BEGIN
  -- Same required control scopes as selected HomsCard checkout, acquired
  -- in a deterministic order and held FOR SHARE until transaction end.
  FOR r IN
    SELECT * FROM (VALUES
      ('store'::text,'checkout'::text),
      ('supplier'::text,'homscard'::text),
      ('product'::text,'2420'::text)
    ) AS required(scope,scope_key)
    ORDER BY scope,scope_key
  LOOP
    SELECT enabled INTO v_enabled
      FROM hc_gate_race.purchase_controls
     WHERE scope=r.scope AND scope_key=r.scope_key
     FOR SHARE;
    IF NOT FOUND OR v_enabled IS NOT TRUE THEN v_allowed:=false; END IF;
  END LOOP;
  IF p_pause_seconds>0 THEN PERFORM pg_sleep(p_pause_seconds); END IF;
  RETURN v_allowed;
END $$;

CREATE FUNCTION hc_gate_race.disable_supplier(p_pause_seconds numeric DEFAULT 0)
RETURNS boolean LANGUAGE plpgsql
SET search_path=pg_catalog,hc_gate_race AS $$
DECLARE v_old boolean;
BEGIN
  SELECT enabled INTO v_old
    FROM hc_gate_race.purchase_controls
   WHERE scope='supplier' AND scope_key='homscard'
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'supplier purchase control missing'; END IF;
  IF p_pause_seconds>0 THEN PERFORM pg_sleep(p_pause_seconds); END IF;
  UPDATE hc_gate_race.purchase_controls SET enabled=false
   WHERE scope='supplier' AND scope_key='homscard';
  RETURN v_old;
END $$;

-- Assertions on isolated schema shape and initial readiness.
DO $$
BEGIN
 IF (SELECT count(*) FROM hc_gate_race.purchase_controls)<>3
    OR NOT (SELECT bool_and(enabled) FROM hc_gate_race.purchase_controls) THEN
   RAISE EXCEPTION 'purchase-control fixture did not initialize ready';
 END IF;
END $$;
