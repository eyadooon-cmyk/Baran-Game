-- Disposable transactional contract rehearsal for every BARAN catalog mutation.
-- TEMP tables/functions only. No production schema, credentials, network calls or live supplier APIs.
\set ON_ERROR_STOP on

CREATE TEMP TABLE cm_suppliers (
  id text PRIMARY KEY, active boolean NOT NULL, route_enabled boolean NOT NULL
);
CREATE TEMP TABLE cm_products (
  id text PRIMARY KEY, name text NOT NULL, active boolean NOT NULL DEFAULT false,
  visible boolean NOT NULL DEFAULT false, class text NOT NULL DEFAULT 'review_required'
    CHECK (class IN ('automatic_supplier','manual_only','review_required'))
);
CREATE TEMP TABLE cm_controls (
  product_id text PRIMARY KEY REFERENCES cm_products(id),
  purchase_allowed boolean NOT NULL DEFAULT false
);
CREATE TEMP TABLE cm_mappings (
  product_id text NOT NULL REFERENCES cm_products(id),
  supplier_id text NOT NULL REFERENCES cm_suppliers(id),
  sku text NOT NULL, cost numeric NOT NULL CHECK(cost > 0),
  currency text NOT NULL CHECK(currency='USD'), preferred boolean NOT NULL,
  PRIMARY KEY(product_id,supplier_id)
);
CREATE TEMP TABLE cm_orders (
  id text PRIMARY KEY, product_id text NOT NULL REFERENCES cm_products(id),
  class_snapshot text NOT NULL
);
CREATE TEMP TABLE cm_audit (
  audit_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor text NOT NULL, operation text NOT NULL, request_id uuid NOT NULL,
  entity_ids text[] NOT NULL
);
CREATE TEMP TABLE cm_receipts (
  actor text NOT NULL, request_id uuid NOT NULL, payload jsonb NOT NULL,
  result jsonb NOT NULL, PRIMARY KEY(actor,request_id)
);

INSERT INTO cm_suppliers VALUES ('homscard',true,true),('offline',false,false);
INSERT INTO cm_products(id,name,active,visible,class) VALUES
 ('a','A',true,true,'automatic_supplier'),
 ('b','B',true,true,'automatic_supplier'),
 ('manual','Manual',true,false,'manual_only');
INSERT INTO cm_controls VALUES ('a',true),('b',true),('manual',false);
INSERT INTO cm_mappings VALUES
 ('a','homscard','SKU-A',1.25,'USD',true),
 ('b','homscard','SKU-B',2.50,'USD',true);
INSERT INTO cm_orders VALUES ('historic-a','a','automatic_supplier');

CREATE FUNCTION pg_temp.cm_refresh(p_id text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE n integer; route_ok boolean; sku_ok boolean; cost_ok boolean; currency_ok boolean;
        is_active boolean; purchase_ok boolean; current_class text;
BEGIN
  SELECT p.active,p.visible,p.class,c.purchase_allowed
    INTO is_active,current_class,purchase_ok
  FROM cm_products p JOIN cm_controls c ON c.product_id=p.id
  WHERE p.id=p_id FOR UPDATE OF p,c;
  IF NOT FOUND THEN RAISE EXCEPTION 'missing product %',p_id; END IF;
  IF current_class='manual_only' THEN RETURN; END IF;
  SELECT count(*),coalesce(bool_and(s.active AND s.route_enabled),false),
         coalesce(bool_and(m.sku<>''),false),coalesce(bool_and(m.cost>0),false),
         coalesce(bool_and(m.currency='USD'),false)
    INTO n,route_ok,sku_ok,cost_ok,currency_ok
  FROM cm_mappings m JOIN cm_suppliers s ON s.id=m.supplier_id
  WHERE m.product_id=p_id AND m.preferred;
  UPDATE cm_products SET class=CASE
    WHEN is_active AND purchase_ok AND n=1 AND route_ok
      AND sku_ok AND cost_ok AND currency_ok THEN 'automatic_supplier'
    ELSE 'review_required' END
  WHERE id=p_id;
END $$;

CREATE FUNCTION pg_temp.cm_mutate(
  p_operation text, p_request uuid, p_payload jsonb, p_fail text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE actor_id constant text := 'test-admin';
        prior cm_receipts%ROWTYPE; item jsonb; ids text[] := ARRAY[]::text[];
        v_pid text; v_supplier_id text; result jsonb;
BEGIN
  IF p_operation NOT IN ('save_one','save_batch','set_active','save_supplier_mapping',
      'prepare_homscard_link','disable_homscard_purchase') THEN
    RAISE EXCEPTION 'unsupported operation';
  END IF;
  SELECT * INTO prior FROM cm_receipts WHERE actor=actor_id AND request_id=p_request;
  IF FOUND THEN
    IF prior.payload IS DISTINCT FROM p_payload THEN RAISE EXCEPTION 'request id payload conflict'; END IF;
    RETURN prior.result;
  END IF;

  IF p_operation='save_batch' THEN
    IF jsonb_typeof(p_payload->'items')<>'array' OR jsonb_array_length(p_payload->'items')=0 THEN
      RAISE EXCEPTION 'invalid batch';
    END IF;
    FOR item IN SELECT value FROM jsonb_array_elements(p_payload->'items') LOOP
      v_pid := item->>'id';
      IF v_pid IS NULL OR coalesce(item->>'name','')='' THEN RAISE EXCEPTION 'invalid batch row'; END IF;
      INSERT INTO cm_products(id,name) VALUES(v_pid,item->>'name')
      ON CONFLICT(id) DO UPDATE SET name=excluded.name;
      INSERT INTO cm_controls(product_id,purchase_allowed) VALUES(v_pid,false)
      ON CONFLICT(product_id) DO NOTHING;
      ids := array_append(ids,v_pid);
      IF p_fail='after_product' THEN RAISE EXCEPTION 'injected after product'; END IF;
      PERFORM pg_temp.cm_refresh(v_pid);
    END LOOP;
  ELSE
    v_pid := p_payload->>'product_id';
    IF v_pid IS NULL THEN RAISE EXCEPTION 'product_id required'; END IF;
    ids := ARRAY[v_pid];

    IF p_operation IN ('save_one','prepare_homscard_link') THEN
      IF coalesce(p_payload->>'name','')='' THEN RAISE EXCEPTION 'name required'; END IF;
      INSERT INTO cm_products(id,name) VALUES(v_pid,p_payload->>'name')
      ON CONFLICT(id) DO UPDATE SET name=excluded.name;
      INSERT INTO cm_controls(product_id,purchase_allowed) VALUES(v_pid,false)
      ON CONFLICT(product_id) DO NOTHING;
      IF p_fail='after_product' THEN RAISE EXCEPTION 'injected after product'; END IF;
      IF p_operation='prepare_homscard_link' THEN
        INSERT INTO cm_mappings(product_id,supplier_id,sku,cost,currency,preferred)
        VALUES(v_pid,'homscard',p_payload->>'sku',(p_payload->>'cost')::numeric,'USD',true)
        ON CONFLICT(product_id,supplier_id) DO UPDATE SET
          sku=excluded.sku,cost=excluded.cost,currency=excluded.currency,preferred=true;
        IF p_fail='after_mapping' THEN RAISE EXCEPTION 'injected after mapping'; END IF;
        UPDATE cm_products SET active=coalesce((p_payload->>'active')::boolean,false),
          visible=coalesce((p_payload->>'active')::boolean,false) WHERE id=v_pid;
        UPDATE cm_controls SET purchase_allowed=coalesce((p_payload->>'active')::boolean,false)
          WHERE cm_controls.product_id=v_pid;
        IF p_fail='after_control' THEN RAISE EXCEPTION 'injected after control'; END IF;
      END IF;
    ELSIF p_operation='set_active' THEN
      UPDATE cm_products SET active=(p_payload->>'active')::boolean,
        visible=(p_payload->>'active')::boolean WHERE id=v_pid;
      IF NOT FOUND THEN RAISE EXCEPTION 'product not found'; END IF;
      UPDATE cm_controls SET purchase_allowed=(p_payload->>'active')::boolean WHERE cm_controls.product_id=v_pid;
      IF p_fail='after_control' THEN RAISE EXCEPTION 'injected after control'; END IF;
    ELSIF p_operation='save_supplier_mapping' THEN
      v_supplier_id := p_payload->>'supplier_id';
      IF NOT EXISTS(SELECT 1 FROM cm_products WHERE id=v_pid) THEN RAISE EXCEPTION 'product not found'; END IF;
      INSERT INTO cm_mappings(product_id,supplier_id,sku,cost,currency,preferred)
      VALUES(v_pid,v_supplier_id,p_payload->>'sku',(p_payload->>'cost')::numeric,
        coalesce(p_payload->>'currency','USD'),coalesce((p_payload->>'preferred')::boolean,false))
      ON CONFLICT(product_id,supplier_id) DO UPDATE SET sku=excluded.sku,cost=excluded.cost,
        currency=excluded.currency,preferred=excluded.preferred;
      IF p_fail='after_mapping' THEN RAISE EXCEPTION 'injected after mapping'; END IF;
    ELSIF p_operation='disable_homscard_purchase' THEN
      UPDATE cm_controls SET purchase_allowed=false WHERE cm_controls.product_id=v_pid;
      UPDATE cm_products SET active=false,visible=false WHERE id=v_pid;
      IF NOT FOUND THEN RAISE EXCEPTION 'product not found'; END IF;
      IF p_fail='after_control' THEN RAISE EXCEPTION 'injected after control'; END IF;
    END IF;
    PERFORM pg_temp.cm_refresh(v_pid);
  END IF;

  IF p_fail='after_refresh' THEN RAISE EXCEPTION 'injected after refresh'; END IF;
  INSERT INTO cm_audit(actor,operation,request_id,entity_ids)
    VALUES(actor_id,p_operation,p_request,ids);
  IF p_fail='after_audit' THEN RAISE EXCEPTION 'injected after audit'; END IF;
  result := jsonb_build_object('ok',true,'operation',p_operation,'entity_ids',to_jsonb(ids));
  INSERT INTO cm_receipts(actor,request_id,payload,result)
    VALUES(actor_id,p_request,p_payload,result);
  IF p_fail='after_receipt' THEN RAISE EXCEPTION 'injected after receipt'; END IF;
  RETURN result;
END $$;

DO $$
DECLARE stage text; before_state jsonb; after_state jsonb; req uuid;
BEGIN
  -- Inject failure after every durable stage; exact state must remain unchanged.
  FOREACH stage IN ARRAY ARRAY['after_product','after_mapping','after_control','after_refresh','after_audit','after_receipt'] LOOP
    SELECT jsonb_build_object(
      'products',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM cm_products x),
      'controls',(SELECT jsonb_agg(to_jsonb(x) ORDER BY product_id) FROM cm_controls x),
      'mappings',(SELECT jsonb_agg(to_jsonb(x) ORDER BY product_id,supplier_id) FROM cm_mappings x),
      'audit',(SELECT count(*) FROM cm_audit),'receipts',(SELECT count(*) FROM cm_receipts))
    INTO before_state;
    req := gen_random_uuid();
    BEGIN
      PERFORM pg_temp.cm_mutate('prepare_homscard_link',req,
        '{"product_id":"new-fail","name":"New Fail","sku":"SKU-N","cost":4.25,"active":true}'::jsonb,stage);
      RAISE EXCEPTION 'expected failure at %',stage;
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM NOT LIKE 'injected after%' THEN RAISE; END IF;
    END;
    SELECT jsonb_build_object(
      'products',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM cm_products x),
      'controls',(SELECT jsonb_agg(to_jsonb(x) ORDER BY product_id) FROM cm_controls x),
      'mappings',(SELECT jsonb_agg(to_jsonb(x) ORDER BY product_id,supplier_id) FROM cm_mappings x),
      'audit',(SELECT count(*) FROM cm_audit),'receipts',(SELECT count(*) FROM cm_receipts))
    INTO after_state;
    IF after_state IS DISTINCT FROM before_state THEN RAISE EXCEPTION 'rollback incomplete at %',stage; END IF;
  END LOOP;
END $$;

-- Every entry point: single save, all-or-nothing batch, active toggle, mapping, link and disable.
SELECT pg_temp.cm_mutate('save_one',gen_random_uuid(),
  '{"product_id":"one","name":"One"}'::jsonb);
SELECT pg_temp.cm_mutate('save_batch',gen_random_uuid(),
  '{"items":[{"id":"batch-a","name":"Batch A"},{"id":"batch-b","name":"Batch B"}]}'::jsonb);
SELECT pg_temp.cm_mutate('prepare_homscard_link',gen_random_uuid(),
  '{"product_id":"linked","name":"Linked","sku":"SKU-L","cost":2.75,"active":true}'::jsonb);
SELECT pg_temp.cm_mutate('set_active',gen_random_uuid(),
  '{"product_id":"linked","active":false}'::jsonb);
SELECT pg_temp.cm_mutate('save_supplier_mapping',gen_random_uuid(),
  '{"product_id":"one","supplier_id":"offline","sku":"SKU-O","cost":1.00,"currency":"USD","preferred":false}'::jsonb);
SELECT pg_temp.cm_mutate('disable_homscard_purchase',gen_random_uuid(),
  '{"product_id":"linked"}'::jsonb);

DO $$
DECLARE req uuid := gen_random_uuid(); payload jsonb := '{"product_id":"replay","name":"Replay"}'::jsonb;
        first_result jsonb; second_result jsonb;
BEGIN
  first_result := pg_temp.cm_mutate('save_one',req,payload);
  second_result := pg_temp.cm_mutate('save_one',req,payload);
  IF first_result IS DISTINCT FROM second_result THEN RAISE EXCEPTION 'idempotent replay changed result'; END IF;
  IF (SELECT count(*) FROM cm_audit WHERE request_id=req)<>1
     OR (SELECT count(*) FROM cm_receipts WHERE request_id=req)<>1 THEN
    RAISE EXCEPTION 'replay duplicated audit or receipt';
  END IF;
  BEGIN
    PERFORM pg_temp.cm_mutate('save_one',req,'{"product_id":"replay","name":"Different"}'::jsonb);
    RAISE EXCEPTION 'expected request payload conflict';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'request id payload conflict' THEN RAISE; END IF;
  END;
  IF (SELECT class FROM cm_products WHERE id='manual')<>'manual_only' THEN
    RAISE EXCEPTION 'manual-only product was promoted';
  END IF;
  IF (SELECT class_snapshot FROM cm_orders WHERE id='historic-a')<>'automatic_supplier' THEN
    RAISE EXCEPTION 'historic order snapshot changed';
  END IF;
  IF (SELECT class FROM cm_products WHERE id='a')<>'automatic_supplier'
     OR (SELECT sku FROM cm_mappings WHERE product_id='b' AND supplier_id='homscard')<>'SKU-B' THEN
    RAISE EXCEPTION 'unrelated product or mapping changed';
  END IF;
END $$;

-- Catalog visibility is presentation-only and must not grant or revoke purchase eligibility.
DO $
BEGIN
  UPDATE cm_products SET visible=false WHERE id='a';
  PERFORM pg_temp.cm_refresh('a');
  IF (SELECT class FROM cm_products WHERE id='a')<>'automatic_supplier' THEN
    RAISE EXCEPTION 'hiding a catalog item incorrectly revoked automatic eligibility';
  END IF;
  UPDATE cm_products SET visible=true WHERE id='a';
  PERFORM pg_temp.cm_refresh('a');
  IF (SELECT class FROM cm_products WHERE id='a')<>'automatic_supplier' THEN
    RAISE EXCEPTION 'showing a catalog item changed automatic eligibility';
  END IF;
  UPDATE cm_products SET visible=true WHERE id='manual';
  PERFORM pg_temp.cm_refresh('manual');
  IF (SELECT class FROM cm_products WHERE id='manual')<>'manual_only' THEN
    RAISE EXCEPTION 'visibility change promoted manual-only item';
  END IF;
END $;

-- Batch rollback: second invalid row must also roll back first inserted row.
DO $$
DECLARE req uuid := gen_random_uuid();
BEGIN
  BEGIN
    PERFORM pg_temp.cm_mutate('save_batch',req,
      '{"items":[{"id":"batch-rollback-a","name":"Valid"},{"id":"batch-rollback-b","name":""}]}'::jsonb);
    RAISE EXCEPTION 'expected invalid batch failure';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'invalid batch row' THEN RAISE; END IF;
  END;
  IF EXISTS(SELECT 1 FROM cm_products WHERE id IN ('batch-rollback-a','batch-rollback-b')) THEN
    RAISE EXCEPTION 'batch was partially committed';
  END IF;
END $$;

SELECT 'PASS: all catalog mutation entry points, injected rollback stages, batch atomicity, idempotent replay, payload conflict, manual-only and historical snapshot guards' AS result;
