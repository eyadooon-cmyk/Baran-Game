-- Disposable contract rehearsal for the atomic catalogue + supplier-link mutation.
-- TEMP tables only: this does not alter production-shaped public tables or call live APIs.
\set ON_ERROR_STOP on

CREATE TEMP TABLE provenance_products (
  id text PRIMARY KEY,
  name text NOT NULL,
  is_active boolean NOT NULL DEFAULT false,
  purchase_allowed boolean NOT NULL DEFAULT false,
  catalog_visible boolean NOT NULL DEFAULT true,
  catalog_fulfillment_class text NOT NULL DEFAULT 'review_required'
    CHECK (catalog_fulfillment_class IN ('automatic_supplier','manual_only','review_required'))
);

CREATE TEMP TABLE provenance_suppliers (
  id text PRIMARY KEY,
  is_active boolean NOT NULL,
  automatic_route_enabled boolean NOT NULL
);

CREATE TEMP TABLE provenance_mappings (
  product_id text NOT NULL REFERENCES provenance_products(id),
  supplier_id text NOT NULL REFERENCES provenance_suppliers(id),
  supplier_sku text NOT NULL,
  verified_cost numeric NOT NULL CHECK (verified_cost > 0),
  currency text NOT NULL CHECK (currency = 'USD'),
  is_preferred boolean NOT NULL,
  PRIMARY KEY(product_id,supplier_id)
);

CREATE TEMP TABLE provenance_orders (
  id text PRIMARY KEY,
  product_id text NOT NULL REFERENCES provenance_products(id),
  catalog_fulfillment_class text NOT NULL
    CHECK (catalog_fulfillment_class IN ('automatic_supplier','manual_only','review_required'))
);

INSERT INTO provenance_suppliers VALUES ('homscard',true,true),('offline',false,false);
INSERT INTO provenance_products(id,name,is_active,purchase_allowed,catalog_fulfillment_class) VALUES
 ('old-a','Existing A',true,true,'automatic_supplier'),
 ('old-b','Existing B',true,true,'automatic_supplier'),
 ('manual-d','Manual D',true,false,'manual_only');
INSERT INTO provenance_mappings VALUES
 ('old-a','homscard','SKU-A',1.25,'USD',true),
 ('old-b','homscard','SKU-B',2.50,'USD',true);
INSERT INTO provenance_orders VALUES ('historic-a','old-a','automatic_supplier');

CREATE FUNCTION pg_temp.refresh_provenance(p_product_id text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_count integer;
  v_supplier text;
  v_route boolean;
  v_sku text;
  v_cost numeric;
  v_currency text;
  v_preferred boolean;
  v_active boolean;
  v_purchase boolean;
  v_class text;
BEGIN
  SELECT is_active,purchase_allowed,catalog_fulfillment_class
    INTO v_active,v_purchase,v_class
  FROM provenance_products WHERE id=p_product_id FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT count(*) INTO v_count FROM provenance_mappings
    WHERE product_id=p_product_id AND is_preferred;
  IF v_count=1 THEN
    SELECT m.supplier_id,s.is_active AND s.automatic_route_enabled,
           m.supplier_sku,m.verified_cost,m.currency,m.is_preferred
      INTO v_supplier,v_route,v_sku,v_cost,v_currency,v_preferred
    FROM provenance_mappings m JOIN provenance_suppliers s ON s.id=m.supplier_id
    WHERE m.product_id=p_product_id AND m.is_preferred;
  ELSE
    v_route:=false; v_sku:=null; v_cost:=null; v_currency:=null; v_preferred:=false;
  END IF;
  IF v_class='manual_only' THEN
    UPDATE provenance_products SET catalog_fulfillment_class='manual_only' WHERE id=p_product_id;
  ELSIF v_active AND v_purchase AND v_count=1 AND v_route
        AND coalesce(v_sku,'')<>'' AND v_cost>0 AND v_currency='USD' AND v_preferred THEN
    UPDATE provenance_products SET catalog_fulfillment_class='automatic_supplier' WHERE id=p_product_id;
  ELSE
    UPDATE provenance_products SET catalog_fulfillment_class='review_required' WHERE id=p_product_id;
  END IF;
END $$;

CREATE FUNCTION pg_temp.atomic_prepare_link(
  p_product_id text,
  p_name text,
  p_supplier_sku text,
  p_cost numeric,
  p_activate boolean,
  p_fail_at text DEFAULT NULL
) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  -- New local products are always born review_required; never trust a caller's class.
  INSERT INTO provenance_products(id,name,is_active,purchase_allowed,catalog_fulfillment_class)
  VALUES(p_product_id,p_name,false,false,'review_required')
  ON CONFLICT(id) DO UPDATE SET name=excluded.name;

  IF p_fail_at='after_product' THEN RAISE EXCEPTION 'injected after product'; END IF;

  INSERT INTO provenance_mappings(product_id,supplier_id,supplier_sku,verified_cost,currency,is_preferred)
  VALUES(p_product_id,'homscard',p_supplier_sku,p_cost,'USD',true)
  ON CONFLICT(product_id,supplier_id) DO UPDATE SET
    supplier_sku=excluded.supplier_sku,verified_cost=excluded.verified_cost,
    currency=excluded.currency,is_preferred=true;

  IF p_fail_at='after_mapping' THEN RAISE EXCEPTION 'injected after mapping'; END IF;

  UPDATE provenance_products SET is_active=p_activate,purchase_allowed=p_activate,catalog_visible=p_activate
    WHERE id=p_product_id;

  IF p_fail_at='after_control' THEN RAISE EXCEPTION 'injected after control'; END IF;

  PERFORM pg_temp.refresh_provenance(p_product_id);

  IF p_fail_at='after_refresh' THEN RAISE EXCEPTION 'injected after provenance refresh'; END IF;
END $$;


CREATE FUNCTION pg_temp.atomic_set_purchase(
  p_product_id text,
  p_enabled boolean,
  p_fail_at text DEFAULT NULL
) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_enabled THEN RAISE EXCEPTION 'this connector contract only supports disable'; END IF;
  UPDATE provenance_products
    SET purchase_allowed=false,catalog_visible=false
    WHERE id=p_product_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'product not found'; END IF;
  IF p_fail_at='after_control' THEN RAISE EXCEPTION 'injected after purchase disable'; END IF;
  PERFORM pg_temp.refresh_provenance(p_product_id);
  IF p_fail_at='after_refresh' THEN RAISE EXCEPTION 'injected after purchase provenance refresh'; END IF;
END $$;

DO $$
DECLARE
  v_before_products jsonb;
  v_before_mappings jsonb;
  v_after_products jsonb;
  v_after_mappings jsonb;
  v_stage text;
BEGIN
  -- Each injected failure must roll back product, mapping, controls and class together.
  FOREACH v_stage IN ARRAY ARRAY['after_product','after_mapping','after_control','after_refresh'] LOOP
    SELECT jsonb_agg(to_jsonb(p) ORDER BY id) INTO v_before_products FROM provenance_products p;
    SELECT jsonb_agg(to_jsonb(m) ORDER BY product_id,supplier_id) INTO v_before_mappings FROM provenance_mappings m;
    BEGIN
      PERFORM pg_temp.atomic_prepare_link('new-c','New C','SKU-C',3.75,true,v_stage);
      RAISE EXCEPTION 'FAIL: expected injected failure at %',v_stage;
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM NOT LIKE 'injected at%' AND SQLERRM NOT LIKE 'injected after%' THEN RAISE; END IF;
    END;
    SELECT jsonb_agg(to_jsonb(p) ORDER BY id) INTO v_after_products FROM provenance_products p;
    SELECT jsonb_agg(to_jsonb(m) ORDER BY product_id,supplier_id) INTO v_after_mappings FROM provenance_mappings m;
    IF v_after_products IS DISTINCT FROM v_before_products
       OR v_after_mappings IS DISTINCT FROM v_before_mappings THEN
      RAISE EXCEPTION 'FAIL: atomic rollback incomplete at %',v_stage;
    END IF;
  END LOOP;

  -- Successful new product: created, mapped, activated and classified atomically.
  PERFORM pg_temp.atomic_prepare_link('new-c','New C','SKU-C',3.75,true,NULL);
  IF (SELECT catalog_fulfillment_class FROM provenance_products WHERE id='new-c') <> 'automatic_supplier' THEN
    RAISE EXCEPTION 'FAIL: eligible new product was not promoted';
  END IF;

  -- Creating a mapping for one SKU must not disturb other products' preferred HomsCard links.
  IF (SELECT catalog_fulfillment_class FROM provenance_products WHERE id='old-a') <> 'automatic_supplier'
     OR (SELECT catalog_fulfillment_class FROM provenance_products WHERE id='old-b') <> 'automatic_supplier' THEN
    RAISE EXCEPTION 'FAIL: unrelated products lost automatic eligibility';
  END IF;
  IF (SELECT supplier_sku FROM provenance_mappings WHERE product_id='old-a' AND supplier_id='homscard') <> 'SKU-A'
     OR (SELECT supplier_sku FROM provenance_mappings WHERE product_id='old-b' AND supplier_id='homscard') <> 'SKU-B' THEN
    RAISE EXCEPTION 'FAIL: unrelated supplier mappings were modified';
  END IF;

  -- Existing-product repair updates only that product's single HomsCard mapping.
  PERFORM pg_temp.atomic_prepare_link('old-a','Existing A Updated','SKU-A-UPDATED',1.50,true,NULL);
  IF (SELECT supplier_sku FROM provenance_mappings WHERE product_id='old-a' AND supplier_id='homscard') <> 'SKU-A-UPDATED'
     OR (SELECT supplier_sku FROM provenance_mappings WHERE product_id='old-b' AND supplier_id='homscard') <> 'SKU-B' THEN
    RAISE EXCEPTION 'FAIL: existing-product update escaped its product scope';
  END IF;

  -- Disabling a HomsCard product must atomically hide it and demote its provenance.
  SELECT jsonb_agg(to_jsonb(p) ORDER BY id) INTO v_before_products FROM provenance_products p;
  SELECT jsonb_agg(to_jsonb(m) ORDER BY product_id,supplier_id) INTO v_before_mappings FROM provenance_mappings m;
  BEGIN
    PERFORM pg_temp.atomic_set_purchase('new-c',false,'after_control');
    RAISE EXCEPTION 'FAIL: expected purchase-disable injection';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'injected after purchase disable' THEN RAISE; END IF;
  END;
  SELECT jsonb_agg(to_jsonb(p) ORDER BY id) INTO v_after_products FROM provenance_products p;
  SELECT jsonb_agg(to_jsonb(m) ORDER BY product_id,supplier_id) INTO v_after_mappings FROM provenance_mappings m;
  IF v_after_products IS DISTINCT FROM v_before_products OR v_after_mappings IS DISTINCT FROM v_before_mappings THEN
    RAISE EXCEPTION 'FAIL: purchase-disable rollback was incomplete';
  END IF;
  PERFORM pg_temp.atomic_set_purchase('new-c',false,NULL);
  IF (SELECT purchase_allowed OR catalog_visible OR catalog_fulfillment_class<>'review_required'
      FROM provenance_products WHERE id='new-c') THEN
    RAISE EXCEPTION 'FAIL: product disable did not hide and demote atomically';
  END IF;

  -- Re-prepare the same product through the trusted path before testing supplier-route disable.
  PERFORM pg_temp.atomic_prepare_link('new-c','New C','SKU-C',3.75,true,NULL);
  IF (SELECT NOT catalog_visible OR NOT purchase_allowed OR catalog_fulfillment_class<>'automatic_supplier'
      FROM provenance_products WHERE id='new-c') THEN
    RAISE EXCEPTION 'FAIL: trusted prepare did not restore visibility, purchase control and eligibility together';
  END IF;

  -- A route/control failure must not retain automatic eligibility.
  UPDATE provenance_suppliers SET automatic_route_enabled=false WHERE id='homscard';
  PERFORM pg_temp.refresh_provenance('new-c');
  IF (SELECT catalog_fulfillment_class FROM provenance_products WHERE id='new-c') <> 'review_required' THEN
    RAISE EXCEPTION 'FAIL: route disable did not demote product';
  END IF;

  -- Historical order-time provenance is immutable despite later product changes.
  UPDATE provenance_products SET catalog_fulfillment_class='review_required' WHERE id='old-a';
  IF (SELECT catalog_fulfillment_class FROM provenance_orders WHERE id='historic-a') <> 'automatic_supplier' THEN
    RAISE EXCEPTION 'FAIL: historical order snapshot changed with catalogue';
  END IF;

  -- Manual-only is never promoted by supplier linkage.
  PERFORM pg_temp.atomic_prepare_link('manual-d','Manual D','SKU-D',4.00,true,NULL);
  UPDATE provenance_products SET catalog_fulfillment_class='manual_only' WHERE id='manual-d';
  PERFORM pg_temp.refresh_provenance('manual-d');
  IF (SELECT catalog_fulfillment_class FROM provenance_products WHERE id='manual-d') <> 'manual_only' THEN
    RAISE EXCEPTION 'FAIL: manual-only product was promoted';
  END IF;
END $$;

SELECT 'PASS: injected failures rolled back product, mapping, purchase control and provenance; successful new-product and existing-product scoped mutation passed' AS result;
