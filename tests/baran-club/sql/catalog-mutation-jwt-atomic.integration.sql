-- Unified disposable rehearsal: JWT identity + atomic product/link/control/provenance/price/audit/receipt.
-- Isolated cm_full schema only. This is NOT a deployed BARAN RPC or production schema.
\set ON_ERROR_STOP on

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
END $$;

CREATE SCHEMA cm_full;
CREATE TABLE cm_full.admin_users(user_id uuid PRIMARY KEY,is_admin boolean NOT NULL);
INSERT INTO cm_full.admin_users VALUES
 ('11111111-1111-4111-8111-111111111111',true),
 ('22222222-2222-4222-8222-222222222222',false);
CREATE TABLE cm_full.suppliers(
 id text PRIMARY KEY,active boolean NOT NULL,api_ready boolean NOT NULL,
 route_enabled boolean NOT NULL,connection_ready boolean NOT NULL
);
INSERT INTO cm_full.suppliers VALUES ('homscard',true,true,true,true),('route-test',true,true,true,true),('ambiguous-test',true,true,true,true);
CREATE TABLE cm_full.products(
 id text PRIMARY KEY,product_code text UNIQUE NOT NULL,name text NOT NULL,
 active boolean NOT NULL DEFAULT false,visible boolean NOT NULL DEFAULT false,
 fulfillment_class text NOT NULL DEFAULT 'review_required'
   CHECK(fulfillment_class IN ('automatic_supplier','manual_only','review_required')),
 base_price numeric NOT NULL,margin_pct numeric NOT NULL,price numeric NOT NULL
);
CREATE TABLE cm_full.mappings(
 product_id text NOT NULL REFERENCES cm_full.products(id),
 supplier_id text NOT NULL REFERENCES cm_full.suppliers(id),
 sku text NOT NULL CHECK(sku<>''),unit_cost numeric NOT NULL CHECK(unit_cost>0),
 currency text NOT NULL CHECK(currency='USD'),preferred boolean NOT NULL,
 PRIMARY KEY(product_id,supplier_id)
);
CREATE UNIQUE INDEX cm_full_one_preferred_mapping
 ON cm_full.mappings(product_id) WHERE preferred;
CREATE TABLE cm_full.controls(
 scope text NOT NULL CHECK(scope IN ('store','supplier','product')),
 scope_key text NOT NULL,allowed boolean NOT NULL,
 PRIMARY KEY(scope,scope_key)
);
INSERT INTO cm_full.controls VALUES
 ('store','checkout',true),('supplier','homscard',true),('supplier','route-test',true);
CREATE TABLE cm_full.control_events(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 scope text NOT NULL,scope_key text NOT NULL,old_enabled boolean,
 new_enabled boolean NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 120),
 actor_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
-- Test-only correlation sidecar: request IDs are deliberately NOT added to the
-- production-shaped event table, whose exact live columns have no request_id.
CREATE TABLE cm_full.control_event_test_requests(
 event_id bigint PRIMARY KEY REFERENCES cm_full.control_events(id),
 actor_id uuid NOT NULL,request_id uuid NOT NULL,
 UNIQUE(actor_id,request_id)
);
DO $event_shape$
DECLARE cols text[];
BEGIN
 SELECT array_agg(column_name::text ORDER BY ordinal_position) INTO cols
 FROM information_schema.columns
 WHERE table_schema='cm_full' AND table_name='control_events';
 IF cols IS DISTINCT FROM ARRAY['id','scope','scope_key','old_enabled','new_enabled','reason','actor_id','created_at']::text[] THEN
  RAISE EXCEPTION 'catalog control event exact production columns mismatch: %',cols;
 END IF;
END $event_shape$;
CREATE TABLE cm_full.audit_events(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_id uuid NOT NULL,request_id uuid NOT NULL,operation text NOT NULL,
 product_id text NOT NULL,fulfillment_class text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE cm_full.receipts(
 actor_id uuid NOT NULL,request_id uuid NOT NULL,payload jsonb NOT NULL,
 result jsonb NOT NULL,PRIMARY KEY(actor_id,request_id)
);
-- Sentinel business/financial tables: catalog mutations must never touch these surfaces.
CREATE TABLE cm_full.orders(id text PRIMARY KEY,status text NOT NULL,total numeric NOT NULL);
CREATE TABLE cm_full.fulfillment(order_id text PRIMARY KEY,provider_ref text NOT NULL,cost numeric NOT NULL);
CREATE TABLE cm_full.wallets(user_id text PRIMARY KEY,balance numeric NOT NULL);
CREATE TABLE cm_full.payment_intents(id text PRIMARY KEY,order_id text NOT NULL,status text NOT NULL,amount numeric NOT NULL);
CREATE TABLE cm_full.supplier_attempts(id text PRIMARY KEY,order_id text NOT NULL,status text NOT NULL);
CREATE TABLE cm_full.dispatch_logs(id text PRIMARY KEY,order_id text NOT NULL,event text NOT NULL);
INSERT INTO cm_full.orders VALUES ('protected-order','completed',12.50);
INSERT INTO cm_full.fulfillment VALUES ('protected-order','HC-REF-001',8.00);
INSERT INTO cm_full.wallets VALUES ('protected-customer',50.00);
INSERT INTO cm_full.payment_intents VALUES ('protected-payment','protected-order','paid',12.50);
INSERT INTO cm_full.supplier_attempts VALUES ('protected-attempt','protected-order','succeeded');
INSERT INTO cm_full.dispatch_logs VALUES ('protected-dispatch','protected-order','delivered');

CREATE FUNCTION cm_full.price_floor() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog,cm_full AS $$
BEGIN
 IF TG_OP='UPDATE' THEN NEW.price:=greatest(OLD.price,NEW.price);
 ELSE NEW.price:=greatest(NEW.price,NEW.base_price*(1+NEW.margin_pct/100)); END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER cm_full_price_floor BEFORE INSERT OR UPDATE OF base_price,margin_pct,price
 ON cm_full.products FOR EACH ROW EXECUTE FUNCTION cm_full.price_floor();

ALTER TABLE cm_full.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE cm_full.mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE cm_full.controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE cm_full.control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE cm_full.audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE cm_full.receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cm_full FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA cm_full FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA auth,cm_full TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;

CREATE FUNCTION cm_full.catalog_prepare_link(
 p_request_id uuid,p_payload jsonb,p_fail_stage text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,auth,cm_full AS $$
DECLARE
 v_actor uuid:=auth.uid();
 v_prior cm_full.receipts%ROWTYPE;
 v_id text;v_code text;v_name text;v_sku text;v_cost numeric;
 v_old boolean;v_class text;v_price numeric;v_result jsonb;v_operation text;v_existing_sku text;v_active boolean;v_affected integer;v_supplier_id text;v_old_supplier_control boolean;v_event_id bigint;
BEGIN
 IF v_actor IS NULL OR NOT EXISTS(
   SELECT 1 FROM cm_full.admin_users WHERE user_id=v_actor AND is_admin
 ) THEN RAISE EXCEPTION 'administrator access required' USING ERRCODE='42501'; END IF;
 IF p_request_id IS NULL OR jsonb_typeof(p_payload)<>'object' THEN
   RAISE EXCEPTION 'invalid request' USING ERRCODE='22023';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(v_actor::text||':'||p_request_id::text,0));
 SELECT * INTO v_prior FROM cm_full.receipts
  WHERE actor_id=v_actor AND request_id=p_request_id;
 IF FOUND THEN
   IF v_prior.payload IS DISTINCT FROM p_payload THEN
     RAISE EXCEPTION 'request id payload conflict' USING ERRCODE='22023';
   END IF;
   RETURN v_prior.result;
 END IF;
 v_id:=btrim(coalesce(p_payload->>'id',''));
 v_code:=btrim(coalesce(p_payload->>'product_code',''));
 v_name:=btrim(coalesce(p_payload->>'name',''));
 v_sku:=btrim(coalesce(p_payload->>'sku',''));
 v_cost:=NULLIF(btrim(p_payload->>'unit_cost'),'')::numeric;
 v_operation:=coalesce(p_payload->>'operation','create');
 IF v_operation NOT IN ('create','repair','hide','set_active','disable_sku','disable_supplier_route')
    OR (p_payload ? 'fulfillment_class') THEN
   RAISE EXCEPTION 'invalid or caller-controlled catalog fields' USING ERRCODE='22023';
 END IF;

 -- Visibility is presentation-only: it must not alter activation, purchase controls or provenance.
 IF v_operation='hide' THEN
  IF v_id='' THEN RAISE EXCEPTION 'product id required'; END IF;
  SELECT fulfillment_class INTO v_class FROM cm_full.products WHERE id=v_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'product not found'; END IF;
  UPDATE cm_full.products SET visible=false WHERE id=v_id;
  INSERT INTO cm_full.audit_events(actor_id,request_id,operation,product_id,fulfillment_class)
   VALUES(v_actor,p_request_id,'hide',v_id,v_class);
  v_result:=jsonb_build_object('ok',true,'operation','hide','product_id',v_id,
    'visible',false,'fulfillment_class',v_class,'actor_id',v_actor);
  INSERT INTO cm_full.receipts(actor_id,request_id,payload,result)
   VALUES(v_actor,p_request_id,p_payload,v_result);
  RETURN v_result;
 END IF;

 -- Activation is independent from visibility and supplier purchase controls.
 IF v_operation='set_active' THEN
  IF v_id='' OR coalesce(p_payload->>'active','') NOT IN ('true','false') THEN
   RAISE EXCEPTION 'product id and boolean active value required';
  END IF;
  v_active:=(p_payload->>'active')::boolean;
  SELECT fulfillment_class INTO v_class FROM cm_full.products WHERE id=v_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'product not found'; END IF;
  UPDATE cm_full.products SET active=v_active WHERE id=v_id;
  INSERT INTO cm_full.audit_events(actor_id,request_id,operation,product_id,fulfillment_class)
   VALUES(v_actor,p_request_id,'set_active',v_id,v_class);
  v_result:=jsonb_build_object('ok',true,'operation','set_active','product_id',v_id,
    'active',v_active,'visible',(SELECT visible FROM cm_full.products WHERE id=v_id),
    'fulfillment_class',v_class,'actor_id',v_actor);
  INSERT INTO cm_full.receipts(actor_id,request_id,payload,result)
   VALUES(v_actor,p_request_id,p_payload,v_result);
  RETURN v_result;
 END IF;

 -- Disabling one supplier SKU closes only its product-scope gate and demotes only mapped products.
 IF v_operation='disable_sku' THEN
  IF v_sku='' THEN RAISE EXCEPTION 'supplier SKU required'; END IF;
  PERFORM 1 FROM cm_full.mappings
   WHERE supplier_id='homscard' AND sku=v_sku ORDER BY product_id FOR UPDATE;
  GET DIAGNOSTICS v_affected = ROW_COUNT;
  IF v_affected=0 THEN RAISE EXCEPTION 'supplier SKU has no mapped products'; END IF;
  SELECT product_id INTO v_id FROM cm_full.mappings
   WHERE supplier_id='homscard' AND sku=v_sku ORDER BY product_id LIMIT 1;
  SELECT allowed INTO v_old FROM cm_full.controls
   WHERE scope='product' AND scope_key=v_sku FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SKU purchase control missing'; END IF;
  UPDATE cm_full.controls SET allowed=false WHERE scope='product' AND scope_key=v_sku;
  UPDATE cm_full.products SET fulfillment_class='review_required'
   WHERE id IN (SELECT product_id FROM cm_full.mappings
     WHERE supplier_id='homscard' AND sku=v_sku);
  INSERT INTO cm_full.control_events(scope,scope_key,old_enabled,new_enabled,reason,actor_id)
   VALUES('product',v_sku,v_old,false,'Selected supplier SKU purchase disabled',v_actor)
   RETURNING id INTO v_event_id;
  INSERT INTO cm_full.control_event_test_requests VALUES(v_event_id,v_actor,p_request_id);
  SELECT fulfillment_class INTO v_class FROM cm_full.products WHERE id=v_id;
  INSERT INTO cm_full.audit_events(actor_id,request_id,operation,product_id,fulfillment_class)
   VALUES(v_actor,p_request_id,'disable_sku',v_id,v_class);
  v_result:=jsonb_build_object('ok',true,'operation','disable_sku','sku',v_sku,
    'affected_products',v_affected,'purchase_allowed',false,'actor_id',v_actor);
  INSERT INTO cm_full.receipts(actor_id,request_id,payload,result)
   VALUES(v_actor,p_request_id,p_payload,v_result);
  RETURN v_result;
 END IF;


 -- Supplier-route disable is broader than a single SKU: lock the supplier and all
 -- mapped rows, close the supplier control, and demote only products on that route.
 IF v_operation='disable_supplier_route' THEN
  v_supplier_id:=btrim(coalesce(p_payload->>'supplier_id',''));
  IF v_supplier_id='' THEN RAISE EXCEPTION 'supplier id required'; END IF;
  PERFORM 1 FROM cm_full.suppliers WHERE id=v_supplier_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'supplier not found'; END IF;
  PERFORM 1 FROM cm_full.mappings
   WHERE supplier_id=v_supplier_id ORDER BY product_id FOR UPDATE;
  GET DIAGNOSTICS v_affected = ROW_COUNT;
  IF v_affected=0 THEN RAISE EXCEPTION 'supplier has no mapped products'; END IF;
  PERFORM 1 FROM cm_full.products
   WHERE id IN (SELECT product_id FROM cm_full.mappings WHERE supplier_id=v_supplier_id)
   ORDER BY id FOR UPDATE;
  SELECT allowed INTO v_old_supplier_control FROM cm_full.controls
   WHERE scope='supplier' AND scope_key=v_supplier_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'supplier purchase control missing'; END IF;
  UPDATE cm_full.suppliers SET route_enabled=false WHERE id=v_supplier_id;
  UPDATE cm_full.controls SET allowed=false
   WHERE scope='supplier' AND scope_key=v_supplier_id;
  UPDATE cm_full.products SET fulfillment_class='review_required'
   WHERE id IN (SELECT product_id FROM cm_full.mappings WHERE supplier_id=v_supplier_id);
  INSERT INTO cm_full.control_events(scope,scope_key,old_enabled,new_enabled,reason,actor_id)
   VALUES('supplier',v_supplier_id,v_old_supplier_control,false,'Automatic supplier route disabled',v_actor)
   RETURNING id INTO v_event_id;
  INSERT INTO cm_full.control_event_test_requests VALUES(v_event_id,v_actor,p_request_id);
  INSERT INTO cm_full.audit_events(actor_id,request_id,operation,product_id,fulfillment_class)
   SELECT v_actor,p_request_id,'disable_supplier_route',p.id,p.fulfillment_class
   FROM cm_full.products p
   JOIN cm_full.mappings m ON m.product_id=p.id
   WHERE m.supplier_id=v_supplier_id
   ORDER BY p.id;
  v_result:=jsonb_build_object('ok',true,'operation','disable_supplier_route',
    'supplier_id',v_supplier_id,'affected_products',v_affected,
    'route_enabled',false,'purchase_allowed',false,'actor_id',v_actor);
  INSERT INTO cm_full.receipts(actor_id,request_id,payload,result)
   VALUES(v_actor,p_request_id,p_payload,v_result);
  RETURN v_result;
 END IF;

 IF v_id='' OR v_code='' OR v_name='' OR v_sku='' OR v_cost IS NULL OR v_cost<=0 THEN
   RAISE EXCEPTION 'missing or invalid catalog identity, SKU, or verified positive cost' USING ERRCODE='22023';
 END IF;
 IF coalesce(p_payload->>'currency','USD')<>'USD' THEN
   RAISE EXCEPTION 'unsupported supplier cost currency' USING ERRCODE='22023';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM cm_full.suppliers
   WHERE id='homscard' AND active AND api_ready AND route_enabled AND connection_ready) THEN
   RAISE EXCEPTION 'supplier route not ready' USING ERRCODE='55000';
 END IF;

 -- Acquire the supplier row lock before touching product/mapping rows.
 -- Mapping inserts take an FK key-share lock on suppliers; upgrading that
 -- lock afterwards from two concurrent sessions can deadlock. Route-disable
 -- uses the same supplier-first order, then locks mappings and products.
 PERFORM 1 FROM cm_full.suppliers WHERE id='homscard' FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM cm_full.suppliers
   WHERE id='homscard' AND active AND api_ready AND route_enabled AND connection_ready) THEN
   RAISE EXCEPTION 'supplier route changed or is not ready' USING ERRCODE='55000';
 END IF;

 IF v_operation='create' THEN
  INSERT INTO cm_full.products(id,product_code,name,base_price,margin_pct,price)
  VALUES(v_id,v_code,v_name,v_cost,2,v_cost*1.02);
 ELSE
  SELECT fulfillment_class INTO v_class FROM cm_full.products WHERE id=v_id AND product_code=v_code FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'existing product not found for repair'; END IF;
  IF v_class='manual_only' THEN RAISE EXCEPTION 'manual_only product cannot be promoted by supplier repair'; END IF;
  PERFORM 1 FROM cm_full.mappings WHERE product_id=v_id AND supplier_id='homscard' AND preferred FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'preferred HomsCard mapping not found for repair'; END IF;
  SELECT sku INTO v_existing_sku FROM cm_full.mappings
   WHERE product_id=v_id AND supplier_id='homscard' AND preferred;
  IF v_existing_sku IS DISTINCT FROM v_sku THEN RAISE EXCEPTION 'repair SKU mismatch'; END IF;
  UPDATE cm_full.products SET name=v_name,base_price=v_cost,margin_pct=2,
   price=greatest(price,v_cost*1.02) WHERE id=v_id;
 END IF;
 IF p_fail_stage='after_product' THEN RAISE EXCEPTION 'injected after_product'; END IF;

 IF v_operation='create' THEN
  INSERT INTO cm_full.mappings(product_id,supplier_id,sku,unit_cost,currency,preferred)
  VALUES(v_id,'homscard',v_sku,v_cost,'USD',true);
 ELSE
  UPDATE cm_full.mappings SET unit_cost=v_cost,currency='USD'
   WHERE product_id=v_id AND supplier_id='homscard' AND preferred;
 END IF;
 IF p_fail_stage='after_mapping' THEN RAISE EXCEPTION 'injected after_mapping'; END IF;

 -- Supplier row is already locked before product/mapping writes; now lock
 -- all three purchase-control rows in deterministic scope/key order.
 INSERT INTO cm_full.controls(scope,scope_key,allowed)
 VALUES('product',v_sku,false) ON CONFLICT(scope,scope_key) DO NOTHING;
 PERFORM 1 FROM cm_full.controls
  WHERE (scope='store' AND scope_key='checkout')
     OR (scope='supplier' AND scope_key='homscard')
     OR (scope='product' AND scope_key=v_sku)
  ORDER BY scope,scope_key FOR UPDATE;
 GET DIAGNOSTICS v_affected = ROW_COUNT;
 IF v_affected<>3 THEN RAISE EXCEPTION 'all three purchase-control rows are required'; END IF;
 IF EXISTS(SELECT 1 FROM cm_full.controls
   WHERE ((scope='store' AND scope_key='checkout')
       OR (scope='supplier' AND scope_key='homscard'))
     AND NOT allowed) THEN
   RAISE EXCEPTION 'store or supplier purchase gate is disabled';
 END IF;
 SELECT allowed INTO v_old FROM cm_full.controls
  WHERE scope='product' AND scope_key=v_sku;
 UPDATE cm_full.controls SET allowed=true WHERE scope='product' AND scope_key=v_sku;
 UPDATE cm_full.products SET active=true,visible=true WHERE id=v_id;
 INSERT INTO cm_full.control_events(scope,scope_key,old_enabled,new_enabled,reason,actor_id)
 VALUES('product',v_sku,v_old,true,'HomsCard product purchase enabled',v_actor)
 RETURNING id INTO v_event_id;
 INSERT INTO cm_full.control_event_test_requests VALUES(v_event_id,v_actor,p_request_id);
 IF p_fail_stage='after_control' THEN RAISE EXCEPTION 'injected after_control'; END IF;

 -- Provenance is server-computed from the complete three-scope gate and trusted supplier/mapping rows.
 IF (SELECT count(*) FROM cm_full.controls
      WHERE (scope='store' AND scope_key='checkout')
         OR (scope='supplier' AND scope_key='homscard')
         OR (scope='product' AND scope_key=v_sku))<>3
    OR EXISTS(SELECT 1 FROM cm_full.controls
      WHERE ((scope='store' AND scope_key='checkout')
          OR (scope='supplier' AND scope_key='homscard')
          OR (scope='product' AND scope_key=v_sku)) AND NOT allowed)
    OR NOT EXISTS(SELECT 1 FROM cm_full.mappings m JOIN cm_full.suppliers s ON s.id=m.supplier_id
      WHERE m.product_id=v_id AND m.supplier_id='homscard' AND m.preferred
        AND m.sku=v_sku AND m.unit_cost>0 AND m.currency='USD'
        AND s.active AND s.api_ready AND s.route_enabled AND s.connection_ready)
 THEN RAISE EXCEPTION 'catalog provenance gates failed'; END IF;
 UPDATE cm_full.products SET fulfillment_class='automatic_supplier' WHERE id=v_id;
 IF p_fail_stage='after_provenance' THEN RAISE EXCEPTION 'injected after_provenance'; END IF;

 INSERT INTO cm_full.audit_events(actor_id,request_id,operation,product_id,fulfillment_class)
 VALUES(v_actor,p_request_id,'prepare_homscard_link',v_id,'automatic_supplier');
 IF p_fail_stage='after_audit' THEN RAISE EXCEPTION 'injected after_audit'; END IF;

 SELECT price INTO v_price FROM cm_full.products WHERE id=v_id;
 v_result:=jsonb_build_object('ok',true,'product_id',v_id,
   'fulfillment_class','automatic_supplier','price',v_price,'actor_id',v_actor);
 INSERT INTO cm_full.receipts(actor_id,request_id,payload,result)
 VALUES(v_actor,p_request_id,p_payload,v_result);
 IF p_fail_stage='after_receipt' THEN RAISE EXCEPTION 'injected after_receipt'; END IF;
 RETURN v_result;
END $$;

REVOKE ALL ON FUNCTION cm_full.catalog_prepare_link(uuid,jsonb,text)
 FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION cm_full.catalog_prepare_link(uuid,jsonb,text) TO authenticated;

DO $$
BEGIN
 IF has_function_privilege('anon','cm_full.catalog_prepare_link(uuid,jsonb,text)','EXECUTE')
 OR has_function_privilege('service_role','cm_full.catalog_prepare_link(uuid,jsonb,text)','EXECUTE')
 OR NOT has_function_privilege('authenticated','cm_full.catalog_prepare_link(uuid,jsonb,text)','EXECUTE') THEN
   RAISE EXCEPTION 'least-privilege RPC grants failed';
 END IF;
 IF has_table_privilege('authenticated','cm_full.products','SELECT')
 OR has_table_privilege('authenticated','cm_full.audit_events','INSERT') THEN
   RAISE EXCEPTION 'authenticated direct table access unexpectedly granted';
 END IF;
END $$;

-- Non-admin JWT cannot invoke the mutation.
-- Protected catalog sentinels: a generic catalog mutation must never rewrite these rows.
INSERT INTO cm_full.products(id,product_code,name,base_price,margin_pct,price,active,visible,fulfillment_class)
VALUES
 ('protected-ff','PROTECTED-FF','Free Fire sentinel',10,4,10.4,true,true,'automatic_supplier'),
 ('protected-pubg','PROTECTED-PUBG','PUBG sentinel',20,4,20.8,true,true,'automatic_supplier'),
 ('protected-manual','PROTECTED-MANUAL','Manual-only sentinel',30,4,31.2,true,true,'manual_only');
INSERT INTO cm_full.mappings(product_id,supplier_id,sku,unit_cost,currency,preferred)
VALUES
 ('protected-ff','homscard','FF-PROTECTED-SKU',10,'USD',true),
 ('protected-pubg','homscard','PUBG-PROTECTED-SKU',20,'USD',true),
 ('protected-manual','homscard','MANUAL-ONLY-SKU',30,'USD',true);
INSERT INTO cm_full.controls(scope,scope_key,allowed) VALUES
 ('product','FF-PROTECTED-SKU',true),('product','PUBG-PROTECTED-SKU',true);

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
DO $$
BEGIN
 BEGIN
  PERFORM cm_full.catalog_prepare_link('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
   '{"id":"blocked","product_code":"BLOCKED","name":"Blocked","sku":"SKU-BLOCKED","unit_cost":2}'::jsonb);
  RAISE EXCEPTION 'non-admin unexpectedly passed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
RESET ROLE;

-- Invalid evidence and ambiguous preferred mapping must fail closed without side effects.
DO $invalid_catalog$
DECLARE before_products bigint;before_mappings bigint;
BEGIN
 SELECT count(*) INTO before_products FROM cm_full.products;
 SELECT count(*) INTO before_mappings FROM cm_full.mappings;
 BEGIN
  PERFORM cm_full.catalog_prepare_link('10101010-1010-4010-8010-101010101010',
   '{"id":"missing-cost","product_code":"MISSING-COST","name":"Missing Cost","sku":"SKU-MISSING-COST","unit_cost":""}'::jsonb);
  RAISE EXCEPTION 'missing verified cost unexpectedly passed';
 EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
 BEGIN
  PERFORM cm_full.catalog_prepare_link('20202020-2020-4020-8020-202020202020',
   '{"id":"eur-cost","product_code":"EUR-COST","name":"Unsupported Currency","sku":"SKU-EUR","unit_cost":3,"currency":"EUR"}'::jsonb);
  RAISE EXCEPTION 'unsupported currency unexpectedly passed';
 EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
 INSERT INTO cm_full.products(id,product_code,name,base_price,margin_pct,price)
 VALUES('missing-map','MISSING-MAP','Missing mapping',4,2,4.08);
 BEGIN
  PERFORM cm_full.catalog_prepare_link('30303030-3030-4030-8030-303030303030',
   '{"operation":"repair","id":"missing-map","product_code":"MISSING-MAP","name":"Missing mapping","sku":"SKU-MAP-MISSING","unit_cost":4}'::jsonb);
  RAISE EXCEPTION 'repair without preferred mapping unexpectedly passed';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM<>'preferred HomsCard mapping not found for repair' THEN RAISE; END IF;
 END;
 INSERT INTO cm_full.products(id,product_code,name,base_price,margin_pct,price)
 VALUES('multi-pref','MULTI-PREF','Multiple preferred fixture',4,2,4.08);
 INSERT INTO cm_full.mappings(product_id,supplier_id,sku,unit_cost,currency,preferred)
 VALUES('multi-pref','homscard','MULTI-HC',3,'USD',true);
 BEGIN
  INSERT INTO cm_full.mappings(product_id,supplier_id,sku,unit_cost,currency,preferred)
  VALUES('multi-pref','ambiguous-test','MULTI-ROUTE',3,'USD',true);
  RAISE EXCEPTION 'multiple preferred mappings unexpectedly passed';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 IF (SELECT count(*) FROM cm_full.products WHERE id IN ('missing-cost','eur-cost'))<>0
 OR (SELECT count(*) FROM cm_full.mappings WHERE product_id IN ('missing-cost','eur-cost'))<>0
 OR (SELECT count(*) FROM cm_full.mappings WHERE product_id='multi-pref' AND preferred)<>1
 OR (SELECT count(*) FROM cm_full.receipts WHERE request_id IN (
  '10101010-1010-4010-8010-101010101010','20202020-2020-4020-8020-202020202020',
  '30303030-3030-4030-8030-303030303030'))<>0
 OR (SELECT count(*) FROM cm_full.audit_events WHERE request_id IN (
  '10101010-1010-4010-8010-101010101010','20202020-2020-4020-8020-202020202020',
  '30303030-3030-4030-8030-303030303030'))<>0 THEN
  RAISE EXCEPTION 'invalid catalog evidence changed catalog, audit, or receipt state';
 END IF;
END $invalid_catalog$;

-- Every injected failure must roll back all business rows, event, audit and receipt.
-- Run the injected calls as the database owner while retaining the authenticated JWT claim;
-- direct assertions remain outside the client role and do not weaken table grants.
RESET ROLE;
DO $$
DECLARE stage text;before_state jsonb;after_state jsonb;
 req uuid:='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
 payload jsonb:='{"id":"atomic","product_code":"ATOMIC","name":"Atomic","sku":"SKU-ATOMIC","unit_cost":5.00}'::jsonb;
BEGIN
 FOREACH stage IN ARRAY ARRAY['after_product','after_mapping','after_control','after_provenance','after_audit','after_receipt'] LOOP
  SELECT jsonb_build_object(
   'products',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM cm_full.products x),
   'mappings',(SELECT jsonb_agg(to_jsonb(x) ORDER BY product_id) FROM cm_full.mappings x),
   'controls',(SELECT jsonb_agg(to_jsonb(x) ORDER BY scope,scope_key) FROM cm_full.controls x),
   'events',(SELECT count(*) FROM cm_full.control_events),
   'audit',(SELECT count(*) FROM cm_full.audit_events),
   'receipts',(SELECT count(*) FROM cm_full.receipts),
   'orders',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM cm_full.orders x),
   'fulfillment',(SELECT jsonb_agg(to_jsonb(x) ORDER BY order_id) FROM cm_full.fulfillment x),
   'wallets',(SELECT jsonb_agg(to_jsonb(x) ORDER BY user_id) FROM cm_full.wallets x),
   'payment_intents',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM cm_full.payment_intents x),
   'supplier_attempts',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM cm_full.supplier_attempts x),
   'dispatch_logs',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM cm_full.dispatch_logs x)) INTO before_state;
  BEGIN
   PERFORM cm_full.catalog_prepare_link(req,payload,stage);
   RAISE EXCEPTION 'expected failure at %',stage;
  EXCEPTION WHEN OTHERS THEN
   IF SQLERRM NOT LIKE 'injected after_%' THEN RAISE; END IF;
  END;
  SELECT jsonb_build_object(
   'products',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM cm_full.products x),
   'mappings',(SELECT jsonb_agg(to_jsonb(x) ORDER BY product_id) FROM cm_full.mappings x),
   'controls',(SELECT jsonb_agg(to_jsonb(x) ORDER BY scope,scope_key) FROM cm_full.controls x),
   'events',(SELECT count(*) FROM cm_full.control_events),
   'audit',(SELECT count(*) FROM cm_full.audit_events),
   'receipts',(SELECT count(*) FROM cm_full.receipts),
   'orders',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM cm_full.orders x),
   'fulfillment',(SELECT jsonb_agg(to_jsonb(x) ORDER BY order_id) FROM cm_full.fulfillment x),
   'wallets',(SELECT jsonb_agg(to_jsonb(x) ORDER BY user_id) FROM cm_full.wallets x),
   'payment_intents',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM cm_full.payment_intents x),
   'supplier_attempts',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM cm_full.supplier_attempts x),
   'dispatch_logs',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM cm_full.dispatch_logs x)) INTO after_state;
  IF before_state IS DISTINCT FROM after_state THEN
   RAISE EXCEPTION 'combined transaction rollback incomplete at %',stage;
  END IF;
 END LOOP;
END $$;

-- Snapshot non-catalog financial/shipping surfaces across successful create + repair calls.
CREATE TEMP TABLE cm_full_non_interference_before(snapshot jsonb);
INSERT INTO cm_full_non_interference_before
SELECT jsonb_build_object(
 'orders',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM cm_full.orders x),
 'fulfillment',(SELECT jsonb_agg(to_jsonb(x) ORDER BY order_id) FROM cm_full.fulfillment x),
 'wallets',(SELECT jsonb_agg(to_jsonb(x) ORDER BY user_id) FROM cm_full.wallets x),
 'payment_intents',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM cm_full.payment_intents x),
 'supplier_attempts',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM cm_full.supplier_attempts x),
 'dispatch_logs',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM cm_full.dispatch_logs x));

-- Successful RPC invocation and replay are performed as the authenticated client role.
SET ROLE authenticated;
DO $$
DECLARE req uuid:='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
 payload jsonb:='{"id":"live-model","product_code":"LIVE-MODEL","name":"Unified","sku":"SKU-UNIFIED","unit_cost":8.00}'::jsonb;
 a jsonb;b jsonb;
BEGIN
 a:=cm_full.catalog_prepare_link(req,payload);
 b:=cm_full.catalog_prepare_link(req,payload);
 IF a IS DISTINCT FROM b THEN RAISE EXCEPTION 'same request replay changed result'; END IF;
 -- Repair existing product and mapping via the same RPC; table assertions run after RESET ROLE.
 a:=cm_full.catalog_prepare_link(
  'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  '{"operation":"repair","id":"live-model","product_code":"LIVE-MODEL","name":"Unified repaired","sku":"SKU-UNIFIED","unit_cost":9.00}'::jsonb);
 IF a->>'product_id'<>'live-model' OR (a->>'price')::numeric<9.18 THEN
  RAISE EXCEPTION 'existing product/mapping repair RPC result failed';
 END IF;

 BEGIN
  PERFORM cm_full.catalog_prepare_link(req,
   '{"id":"live-model","product_code":"LIVE-MODEL","name":"Different","sku":"SKU-UNIFIED","unit_cost":8.00}'::jsonb);
  RAISE EXCEPTION 'expected payload conflict';
 EXCEPTION WHEN OTHERS THEN
  IF SQLERRM NOT LIKE 'request id payload conflict' THEN RAISE; END IF;
 END;
END $$;
RESET ROLE;
DO $$
DECLARE after_state jsonb;
BEGIN
 SELECT jsonb_build_object(
  'orders',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM cm_full.orders x),
  'fulfillment',(SELECT jsonb_agg(to_jsonb(x) ORDER BY order_id) FROM cm_full.fulfillment x),
  'wallets',(SELECT jsonb_agg(to_jsonb(x) ORDER BY user_id) FROM cm_full.wallets x),
  'payment_intents',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM cm_full.payment_intents x),
  'supplier_attempts',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM cm_full.supplier_attempts x),
  'dispatch_logs',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM cm_full.dispatch_logs x)) INTO after_state;
 IF after_state IS DISTINCT FROM (SELECT snapshot FROM cm_full_non_interference_before) THEN
  RAISE EXCEPTION 'successful catalog create/repair changed a financial or shipping surface';
 END IF;
 IF (SELECT fulfillment_class FROM cm_full.products WHERE id='live-model')<>'automatic_supplier'
 OR (SELECT unit_cost FROM cm_full.mappings WHERE product_id='live-model' AND supplier_id='homscard')<>9.00
 OR (SELECT price FROM cm_full.products WHERE id='live-model')<9.18
 OR (SELECT name FROM cm_full.products WHERE id='live-model')<>'Unified repaired'
 OR (SELECT name FROM cm_full.products WHERE id='protected-ff')<>'Free Fire sentinel'
 OR (SELECT name FROM cm_full.products WHERE id='protected-pubg')<>'PUBG sentinel'
 OR (SELECT unit_cost FROM cm_full.mappings WHERE product_id='protected-ff' AND supplier_id='homscard')<>10
 OR (SELECT unit_cost FROM cm_full.mappings WHERE product_id='protected-pubg' AND supplier_id='homscard')<>20
 OR (SELECT allowed FROM cm_full.controls WHERE scope='product' AND scope_key='SKU-UNIFIED') IS NOT TRUE
 OR (SELECT count(*) FROM cm_full.control_events e JOIN cm_full.control_event_test_requests r ON r.event_id=e.id WHERE r.request_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc')<>1
 OR (SELECT count(*) FROM cm_full.audit_events WHERE request_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc')<>1
 OR (SELECT count(*) FROM cm_full.receipts WHERE request_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc')<>1
 OR (SELECT actor_id FROM cm_full.audit_events WHERE request_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc')<>'11111111-1111-4111-8111-111111111111'::uuid
 OR (SELECT count(*) FROM cm_full.control_events e JOIN cm_full.control_event_test_requests r ON r.event_id=e.id WHERE r.request_id='dddddddd-dddd-4ddd-8ddd-dddddddddddd')<>1
 OR (SELECT count(*) FROM cm_full.audit_events WHERE request_id='dddddddd-dddd-4ddd-8ddd-dddddddddddd')<>1
 OR (SELECT count(*) FROM cm_full.receipts WHERE request_id='dddddddd-dddd-4ddd-8ddd-dddddddddddd')<>1 THEN
  RAISE EXCEPTION 'existing product/mapping repair failed: audit/event/receipt or protected state mismatch';
 END IF;
END $$;
-- A manual_only product must remain manual even if it has a seemingly valid HomsCard mapping.
SET ROLE authenticated;
DO $manual$
BEGIN
 BEGIN
  PERFORM cm_full.catalog_prepare_link(
   'dededede-dede-4ded-8ded-dededededede',
   '{"operation":"repair","id":"protected-manual","product_code":"PROTECTED-MANUAL","name":"Manual must stay manual","sku":"MANUAL-ONLY-SKU","unit_cost":31}'::jsonb);
  RAISE EXCEPTION 'manual_only product unexpectedly promoted';
 EXCEPTION WHEN OTHERS THEN
  IF SQLERRM NOT LIKE 'manual_only product cannot be promoted%' THEN RAISE; END IF;
 END;
END $manual$;
RESET ROLE;
DO $manual$
BEGIN
 IF (SELECT fulfillment_class FROM cm_full.products WHERE id='protected-manual')<>'manual_only'
 OR (SELECT name FROM cm_full.products WHERE id='protected-manual')<>'Manual-only sentinel'
 OR (SELECT unit_cost FROM cm_full.mappings WHERE product_id='protected-manual' AND supplier_id='homscard')<>30 THEN
  RAISE EXCEPTION 'manual_only product or mapping changed during rejected repair';
 END IF;
END $manual$;

-- Exercise visibility, activation, and selected-SKU disable independently under the same JWT RPC.
SET ROLE authenticated;
DO $op$
BEGIN
 PERFORM cm_full.catalog_prepare_link(
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  '{"operation":"hide","id":"protected-ff"}'::jsonb);
 PERFORM cm_full.catalog_prepare_link(
  'ffffffff-ffff-4fff-8fff-ffffffffffff',
  '{"operation":"set_active","id":"protected-pubg","active":false}'::jsonb);
 PERFORM cm_full.catalog_prepare_link(
  'abababab-abab-4bab-8bab-abababababab',
  '{"operation":"set_active","id":"protected-pubg","active":true}'::jsonb);
 PERFORM cm_full.catalog_prepare_link(
  'cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd',
  '{"operation":"disable_sku","sku":"SKU-UNIFIED"}'::jsonb);
END $op$;
RESET ROLE;
DO $op$
BEGIN
 IF (SELECT visible FROM cm_full.products WHERE id='protected-ff') IS NOT FALSE
 OR (SELECT active FROM cm_full.products WHERE id='protected-ff') IS NOT TRUE
 OR (SELECT fulfillment_class FROM cm_full.products WHERE id='protected-ff')<>'automatic_supplier'
 OR (SELECT allowed FROM cm_full.controls WHERE scope='product' AND scope_key='FF-PROTECTED-SKU') IS NOT TRUE THEN
  RAISE EXCEPTION 'hide changed activation, provenance, or SKU purchase control';
 END IF;
 IF (SELECT active FROM cm_full.products WHERE id='protected-pubg') IS NOT TRUE
 OR (SELECT visible FROM cm_full.products WHERE id='protected-pubg') IS NOT TRUE
 OR (SELECT fulfillment_class FROM cm_full.products WHERE id='protected-pubg')<>'automatic_supplier'
 OR (SELECT allowed FROM cm_full.controls WHERE scope='product' AND scope_key='PUBG-PROTECTED-SKU') IS NOT TRUE THEN
  RAISE EXCEPTION 'activation changed visibility, provenance, or SKU purchase control';
 END IF;
 IF (SELECT fulfillment_class FROM cm_full.products WHERE id='live-model')<>'review_required'
 OR (SELECT allowed FROM cm_full.controls WHERE scope='product' AND scope_key='SKU-UNIFIED') IS NOT FALSE
 OR (SELECT active FROM cm_full.products WHERE id='live-model') IS NOT TRUE
 OR (SELECT visible FROM cm_full.products WHERE id='live-model') IS NOT TRUE
 OR (SELECT allowed FROM cm_full.controls WHERE scope='product' AND scope_key='FF-PROTECTED-SKU') IS NOT TRUE
 OR (SELECT allowed FROM cm_full.controls WHERE scope='product' AND scope_key='PUBG-PROTECTED-SKU') IS NOT TRUE THEN
  RAISE EXCEPTION 'selected SKU disable changed unrelated product state or failed demotion';
 END IF;
 IF (SELECT count(*) FROM cm_full.control_events e JOIN cm_full.control_event_test_requests r ON r.event_id=e.id WHERE r.request_id='cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd' AND e.scope='product' AND e.scope_key='SKU-UNIFIED' AND e.new_enabled=false)<>1
 OR (SELECT count(*) FROM cm_full.audit_events WHERE request_id IN (
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','ffffffff-ffff-4fff-8fff-ffffffffffff',
  'abababab-abab-4bab-8bab-abababababab','cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd'))<>4
 OR (SELECT count(*) FROM cm_full.receipts WHERE request_id IN (
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','ffffffff-ffff-4fff-8fff-ffffffffffff',
  'abababab-abab-4bab-8bab-abababababab','cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd'))<>4 THEN
  RAISE EXCEPTION 'visibility/activation/SKU disable audit, event, or receipt mismatch';
 END IF;
END $op$;


-- A separate supplier fixture proves route disable demotes all and only its mapped products.
INSERT INTO cm_full.products(id,product_code,name,active,visible,fulfillment_class,base_price,margin_pct,price)
VALUES
 ('route-prod-a','ROUTE-A','Route A',true,true,'automatic_supplier',5,4,5.20),
 ('route-prod-b','ROUTE-B','Route B',true,true,'automatic_supplier',6,4,6.24);
INSERT INTO cm_full.mappings(product_id,supplier_id,sku,unit_cost,currency,preferred)
VALUES
 ('route-prod-a','route-test','ROUTE-SKU-A',4,'USD',true),
 ('route-prod-b','route-test','ROUTE-SKU-B',5,'USD',true);
INSERT INTO cm_full.controls(scope,scope_key,allowed)
VALUES ('product','ROUTE-SKU-A',true),('product','ROUTE-SKU-B',true);

CREATE TEMP TABLE cm_full_non_interference_route_before(snapshot jsonb);
INSERT INTO cm_full_non_interference_route_before
SELECT jsonb_build_object(
 'orders',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM cm_full.orders x),
 'fulfillment',(SELECT jsonb_agg(to_jsonb(x) ORDER BY order_id) FROM cm_full.fulfillment x),
 'wallets',(SELECT jsonb_agg(to_jsonb(x) ORDER BY user_id) FROM cm_full.wallets x),
 'payment_intents',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM cm_full.payment_intents x),
 'supplier_attempts',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM cm_full.supplier_attempts x),
 'dispatch_logs',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM cm_full.dispatch_logs x));

SET ROLE authenticated;
DO $route$
BEGIN
 PERFORM cm_full.catalog_prepare_link(
  'abab0000-abab-4bab-8bab-abababababab',
  '{"operation":"disable_supplier_route","supplier_id":"route-test"}'::jsonb);
END $route$;
RESET ROLE;
DO $route$
DECLARE after_state jsonb;
BEGIN
 SELECT jsonb_build_object(
  'orders',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM cm_full.orders x),
  'fulfillment',(SELECT jsonb_agg(to_jsonb(x) ORDER BY order_id) FROM cm_full.fulfillment x),
  'wallets',(SELECT jsonb_agg(to_jsonb(x) ORDER BY user_id) FROM cm_full.wallets x),
  'payment_intents',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM cm_full.payment_intents x),
  'supplier_attempts',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM cm_full.supplier_attempts x),
  'dispatch_logs',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM cm_full.dispatch_logs x)) INTO after_state;
 IF after_state IS DISTINCT FROM (SELECT snapshot FROM cm_full_non_interference_route_before) THEN
  RAISE EXCEPTION 'supplier route disable changed a financial or shipping surface';
 END IF;
 IF (SELECT route_enabled FROM cm_full.suppliers WHERE id='route-test') IS NOT FALSE
 OR (SELECT allowed FROM cm_full.controls WHERE scope='supplier' AND scope_key='route-test') IS NOT FALSE
 OR (SELECT count(*) FROM cm_full.control_events e JOIN cm_full.control_event_test_requests r ON r.event_id=e.id WHERE r.request_id='abab0000-abab-4bab-8bab-abababababab'
      AND e.scope='supplier' AND e.scope_key='route-test' AND e.new_enabled=false)<>1
 OR (SELECT count(*) FROM cm_full.audit_events WHERE request_id='abab0000-abab-4bab-8bab-abababababab')<>2
 OR (SELECT count(*) FROM cm_full.receipts WHERE request_id='abab0000-abab-4bab-8bab-abababababab')<>1
 OR EXISTS(SELECT 1 FROM cm_full.products WHERE id IN ('route-prod-a','route-prod-b')
      AND fulfillment_class<>'review_required')
 OR EXISTS(SELECT 1 FROM cm_full.products WHERE id IN ('protected-ff','protected-pubg')
      AND fulfillment_class<>'automatic_supplier')
 OR (SELECT allowed FROM cm_full.controls WHERE scope='product' AND scope_key='FF-PROTECTED-SKU') IS NOT TRUE
 OR (SELECT allowed FROM cm_full.controls WHERE scope='product' AND scope_key='PUBG-PROTECTED-SKU') IS NOT TRUE THEN
  RAISE EXCEPTION 'supplier route disable demotion, audit, or unrelated SKU isolation failed';
 END IF;
END $route$;


-- Monotonic price trigger must not let a later lower margin/cost lower the saved customer price.
UPDATE cm_full.products SET margin_pct=0,base_price=1,price=1 WHERE id='live-model';
DO $$ BEGIN
 IF (SELECT price FROM cm_full.products WHERE id='live-model')<8.16 THEN
  RAISE EXCEPTION 'price floor decreased after lower cost/margin';
 END IF;
END $$;

SELECT 'PASS: unified JWT admin identity, atomic product+HomsCard mapping+3-scope controls+provenance+price floor+audit+receipt, rollback, replay and payload conflict' AS result;
