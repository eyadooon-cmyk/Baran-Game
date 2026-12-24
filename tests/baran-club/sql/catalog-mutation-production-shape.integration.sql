-- Production-shaped disposable rehearsal for catalog mutation semantics.
-- TEMP objects only. This is a behavioral model, not a production RPC.
\set ON_ERROR_STOP on

CREATE TEMP TABLE ps_suppliers (
  id text PRIMARY KEY, active boolean NOT NULL, route_enabled boolean NOT NULL,
  api_ready boolean NOT NULL, connection_ready boolean NOT NULL
);
CREATE TEMP TABLE ps_products (
  id text PRIMARY KEY, product_code text UNIQUE NOT NULL, sku text UNIQUE, name text NOT NULL,
  active boolean NOT NULL DEFAULT false, visible boolean NOT NULL DEFAULT false,
  class text NOT NULL DEFAULT 'review_required'
    CHECK (class IN ('automatic_supplier','manual_only','review_required')),
  base_price numeric NOT NULL DEFAULT 0, margin_pct numeric NOT NULL DEFAULT 0,
  price numeric NOT NULL DEFAULT 0, category text NOT NULL DEFAULT 'game'
);
CREATE TABLE pg_temp.ps_controls (
  scope text NOT NULL CHECK(scope IN ('store','supplier','product')),
  scope_key text NOT NULL, allowed boolean NOT NULL,
  PRIMARY KEY(scope,scope_key)
);
CREATE TEMP TABLE ps_mappings (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id text NOT NULL REFERENCES ps_products(id),
  supplier_id text NOT NULL REFERENCES ps_suppliers(id),
  sku text NOT NULL CHECK(sku<>''), cost numeric NOT NULL CHECK(cost>0),
  currency text NOT NULL CHECK(currency='USD'), preferred boolean NOT NULL
);
CREATE UNIQUE INDEX ps_one_preferred_mapping
  ON ps_mappings(product_id) WHERE preferred;
CREATE TEMP TABLE ps_control_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  scope text NOT NULL, scope_key text NOT NULL, allowed boolean NOT NULL,
  actor text NOT NULL, event_key uuid NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TEMP TABLE ps_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor text NOT NULL, operation text NOT NULL, entity_id text NOT NULL
);

INSERT INTO ps_suppliers VALUES ('homscard',true,true,true,true);
INSERT INTO ps_controls VALUES
 ('store','checkout',true),('supplier','homscard',true);

CREATE FUNCTION pg_temp.ps_price_floor() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_cost numeric;
BEGIN
  IF TG_OP='UPDATE' THEN
    NEW.price := greatest(OLD.price, NEW.price);
  ELSE
    NEW.price := greatest(NEW.price, NEW.base_price * (1 + NEW.margin_pct/100));
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ps_price_floor BEFORE INSERT OR UPDATE OF base_price,margin_pct,price
ON ps_products FOR EACH ROW EXECUTE FUNCTION pg_temp.ps_price_floor();

CREATE FUNCTION pg_temp.ps_refresh(p_product text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE p ps_products%ROWTYPE; m ps_mappings%ROWTYPE; n integer;
        controls_ok boolean; control_count integer; route_ok boolean;
BEGIN
  SELECT * INTO p FROM ps_products WHERE id=p_product FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'product missing'; END IF;
  IF p.class='manual_only' THEN RETURN p.class; END IF;
  SELECT count(*) INTO n FROM ps_mappings WHERE product_id=p_product AND preferred;
  IF n=1 THEN SELECT * INTO m FROM ps_mappings WHERE product_id=p_product AND preferred; END IF;
  SELECT count(*), coalesce(bool_and(allowed),false)
    INTO control_count,controls_ok
  FROM ps_controls
  WHERE (scope='store' AND scope_key='checkout')
     OR (scope='supplier' AND scope_key='homscard')
     OR (scope='product' AND scope_key=coalesce(m.sku,''));
  -- Missing any one of the three authoritative scopes must fail closed.
  controls_ok := control_count=3 AND controls_ok;
  SELECT active AND route_enabled AND api_ready AND connection_ready
    INTO route_ok FROM ps_suppliers WHERE id=m.supplier_id;
  IF p.active AND controls_ok AND coalesce(route_ok,false) AND n=1
     AND m.cost>0 AND m.currency='USD' AND m.sku<>'' THEN
    UPDATE ps_products SET class='automatic_supplier' WHERE id=p_product;
  ELSE
    UPDATE ps_products SET class='review_required' WHERE id=p_product;
  END IF;
  RETURN (SELECT class FROM ps_products WHERE id=p_product);
END $$;

CREATE FUNCTION pg_temp.ps_set_control(
 p_scope text,p_key text,p_allowed boolean,p_actor text,p_event uuid
) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO ps_controls(scope,scope_key,allowed) VALUES(p_scope,p_key,p_allowed)
 ON CONFLICT(scope,scope_key) DO UPDATE SET allowed=excluded.allowed;
 INSERT INTO ps_control_events(scope,scope_key,allowed,actor,event_key)
 VALUES(p_scope,p_key,p_allowed,p_actor,p_event);
END $$;

CREATE FUNCTION pg_temp.ps_prepare_link(
 p_id text,p_code text,p_name text,p_sku text,p_cost numeric,p_actor text
) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO ps_products(id,product_code,sku,name,active,visible,base_price,margin_pct,price)
 VALUES(p_id,p_code,p_sku,p_name,false,false,p_cost,2,p_cost*1.02);
 INSERT INTO ps_mappings(product_id,supplier_id,sku,cost,currency,preferred)
 VALUES(p_id,'homscard',p_sku,p_cost,'USD',true);
 INSERT INTO ps_controls(scope,scope_key,allowed) VALUES('product',p_sku,false)
 ON CONFLICT(scope,scope_key) DO NOTHING;
 PERFORM pg_temp.ps_refresh(p_id);
 INSERT INTO ps_audit(actor,operation,entity_id) VALUES(p_actor,'prepare_link',p_id);
END $$;

CREATE FUNCTION pg_temp.ps_set_active(p_id text,p_active boolean,p_actor text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 UPDATE ps_products SET active=p_active WHERE id=p_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'product missing'; END IF;
 PERFORM pg_temp.ps_refresh(p_id);
 INSERT INTO ps_audit(actor,operation,entity_id) VALUES(p_actor,'set_active',p_id);
END $$;

CREATE FUNCTION pg_temp.ps_disable_sku(p_sku text,p_actor text,p_event uuid)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE p record;
BEGIN
 PERFORM pg_temp.ps_set_control('product',p_sku,false,p_actor,p_event);
 FOR p IN SELECT DISTINCT product_id FROM ps_mappings
          WHERE supplier_id='homscard' AND sku=p_sku LOOP
   UPDATE ps_products SET visible=false WHERE id=p.product_id;
   PERFORM pg_temp.ps_refresh(p.product_id);
   INSERT INTO ps_audit(actor,operation,entity_id)
     VALUES(p_actor,'disable_homscard_purchase',p.product_id);
 END LOOP;
END $$;

-- Existing active product with all three scoped controls allowed.
INSERT INTO ps_products(id,product_code,sku,name,active,visible,base_price,margin_pct,price)
VALUES('existing','P-EXIST','SKU-E','Existing',true,true,10,2,10.2);
INSERT INTO ps_mappings(product_id,supplier_id,sku,cost,currency,preferred)
VALUES('existing','homscard','SKU-E',8,'USD',true);
INSERT INTO ps_controls VALUES('product','SKU-E',true);
DO $$ BEGIN
 IF pg_temp.ps_refresh('existing')<>'automatic_supplier' THEN RAISE EXCEPTION 'expected eligible'; END IF;
END $$;

-- Catalog visibility is presentation-only; it must not be a purchase-eligibility gate.
UPDATE ps_products SET visible=false WHERE id='existing';
DO $$ BEGIN
 IF pg_temp.ps_refresh('existing')<>'automatic_supplier' THEN
   RAISE EXCEPTION 'hidden catalog item incorrectly lost automatic eligibility';
 END IF;
END $$;
UPDATE ps_products SET visible=true WHERE id='existing';

-- Generic active toggle must not silently mutate visibility or purchase controls.
SELECT pg_temp.ps_set_active('existing',false,'admin-a');
DO $$ BEGIN
 IF (SELECT visible FROM ps_products WHERE id='existing') IS NOT TRUE THEN
   RAISE EXCEPTION 'set_active unexpectedly changed visibility';
 END IF;
 IF (SELECT allowed FROM ps_controls WHERE scope='product' AND scope_key='SKU-E') IS NOT TRUE THEN
   RAISE EXCEPTION 'set_active unexpectedly changed product control';
 END IF;
 IF (SELECT class FROM ps_products WHERE id='existing')<>'review_required' THEN
   RAISE EXCEPTION 'inactive product not demoted';
 END IF;
END $$;
SELECT pg_temp.ps_set_active('existing',true,'admin-a');

-- New link is not auto-approved from Player-ID/SKU evidence alone.
SELECT pg_temp.ps_prepare_link('new-product','P-NEW','New','SKU-N',4.00,'admin-a');
DO $$ BEGIN
 IF (SELECT active FROM ps_products WHERE id='new-product') IS TRUE
    OR (SELECT visible FROM ps_products WHERE id='new-product') IS TRUE
    OR (SELECT class FROM ps_products WHERE id='new-product')<>'review_required'
    OR (SELECT allowed FROM ps_controls WHERE scope='product' AND scope_key='SKU-N') IS NOT FALSE THEN
   RAISE EXCEPTION 'new link was implicitly activated';
 END IF;
END $$;
-- Trusted activation plus explicit product control permits promotion.
SELECT pg_temp.ps_set_control('product','SKU-N',true,'admin-a',gen_random_uuid());
SELECT pg_temp.ps_set_active('new-product',true,'admin-a');
DO $$ BEGIN
 IF (SELECT class FROM ps_products WHERE id='new-product')<>'automatic_supplier' THEN
   RAISE EXCEPTION 'fully eligible product not promoted';
 END IF;
END $$;

-- SKU disable changes the product scope + visibility, not product active state.
SELECT pg_temp.ps_disable_sku('SKU-E','admin-a',gen_random_uuid());
DO $$ BEGIN
 IF (SELECT active FROM ps_products WHERE id='existing') IS NOT TRUE THEN
   RAISE EXCEPTION 'SKU disable unexpectedly changed product active flag';
 END IF;
 IF (SELECT visible FROM ps_products WHERE id='existing') IS NOT FALSE THEN
   RAISE EXCEPTION 'SKU disable did not hide mapped product';
 END IF;
 IF (SELECT allowed FROM ps_controls WHERE scope='product' AND scope_key='SKU-E') IS NOT FALSE THEN
   RAISE EXCEPTION 'SKU control was not disabled';
 END IF;
 IF (SELECT class FROM ps_products WHERE id='existing')<>'review_required' THEN
   RAISE EXCEPTION 'disabled SKU remained eligible';
 END IF;
END $$;

-- Missing product-scope control must fail closed; bool_and over only the
-- remaining store/supplier rows must never accidentally approve the product.
DELETE FROM ps_controls WHERE scope='product' AND scope_key='SKU-N';
DO $$ BEGIN
 IF pg_temp.ps_refresh('new-product')<>'review_required' THEN
   RAISE EXCEPTION 'missing product control did not fail closed';
 END IF;
END $$;
INSERT INTO ps_controls VALUES('product','SKU-N',true);
SELECT pg_temp.ps_refresh('new-product');

-- Supplier readiness and store-level controls are independent gates.
UPDATE ps_suppliers SET connection_ready=false WHERE id='homscard';
DO $$ BEGIN
 IF pg_temp.ps_refresh('new-product')<>'review_required' THEN
   RAISE EXCEPTION 'supplier connection failure did not fail closed';
 END IF;
END $$;
UPDATE ps_suppliers SET connection_ready=true WHERE id='homscard';
UPDATE ps_controls SET allowed=false WHERE scope='store' AND scope_key='checkout';
DO $$ BEGIN
 IF pg_temp.ps_refresh('new-product')<>'review_required' THEN
   RAISE EXCEPTION 'store checkout disable did not fail closed';
 END IF;
END $$;

-- Live price triggers are modeled as monotonic floor; neither margin nor mapping-cost refresh lowers price.
UPDATE ps_products SET margin_pct=0,price=1 WHERE id='new-product';
DO $$ BEGIN
 IF (SELECT price FROM ps_products WHERE id='new-product')<4.08 THEN
   RAISE EXCEPTION 'price floor was lowered by margin update';
 END IF;
END $$;
UPDATE ps_products SET base_price=2,margin_pct=2,price=2.04 WHERE id='new-product';
DO $$ BEGIN
 IF (SELECT price FROM ps_products WHERE id='new-product')<4.08 THEN
   RAISE EXCEPTION 'price floor was lowered by base-price update';
 END IF;
END $$;

-- Control history is append-only in this model.
CREATE FUNCTION pg_temp.ps_reject_control_event_change() RETURNS trigger
LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'control events are append-only'; END $$;
CREATE TRIGGER ps_control_events_immutable BEFORE UPDATE OR DELETE ON ps_control_events
FOR EACH ROW EXECUTE FUNCTION pg_temp.ps_reject_control_event_change();
DO $$ BEGIN
 BEGIN UPDATE ps_control_events SET allowed=true WHERE scope_key='SKU-E';
 EXCEPTION WHEN OTHERS THEN
   IF SQLERRM<>'control events are append-only' THEN RAISE; END IF;
 END;
 IF NOT EXISTS(SELECT 1 FROM ps_control_events WHERE scope_key='SKU-E' AND allowed=false) THEN
   RAISE EXCEPTION 'missing disable audit event';
 END IF;
END $$;

SELECT 'PASS: scoped controls, separate active/visibility semantics, fail-closed provenance, new-link review default, monotonic price floor and immutable control events' AS result;
