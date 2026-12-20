-- Reset supplier readiness after the exact legacy stop RPC test (which intentionally disables it).
UPDATE private.baran_supplier_api_configs
   SET integration_enabled=true,execution_enabled=true,connection_status='ready',
       adapter_key='homscard',api_base_url='https://api.homscard.test',
       auth_header_name='api-token',auth_secret_name='HOMSCARD_API_TOKEN',
       create_order_path='/order.php',order_status_path='/check.php',
       last_health_check_at=now(),last_balance_check_at=now(),
       last_balance=100,balance_currency='USD',low_balance_threshold=5
 WHERE supplier_id='31000000-0000-0000-0000-000000000002';

UPDATE private.baran_supplier_balance_snapshots
   SET balance=100,currency='USD',status='ok',checked_at=now(),threshold=5
 WHERE supplier_id='31000000-0000-0000-0000-000000000002';

INSERT INTO private.baran_supplier_events(supplier_id,event_type,severity,message,details,created_at)
VALUES('31000000-0000-0000-0000-000000000002','health_check','info',
  'CI scoped-controls readiness evidence','{"http_status":200}'::jsonb,now());

-- Candidate regression for game-scoped HomsCard controls.
-- Run only after applying both proposal SQL files to the disposable PostgreSQL job.
-- No production database or real supplier call is involved.

UPDATE public.products SET is_active=true,catalog_visible=true
 WHERE product_code IN ('FREEFIRE_ROBOT_110','FREEFIRE_ROBOT_210','FREEFIRE_ROBOT_583',
   'FREEFIRE_ROBOT_1188','FREEFIRE_ROBOT_2420','HOMSCARD_483','HOMSCARD_484');

INSERT INTO public.products(product_code,category,name,price_usd,price_syp,is_active,catalog_visible,
  catalog_group,markup_percent)
VALUES
 ('PUBG_MOBILE_60_UC','game','CI PUBG 60 UC',2.20,351.45,true,true,'homscard_fixed',10),
 ('JAWAKER_TOKENS','game','CI Jawaker Tokens',3.30,527.18,true,true,'homscard_variable',10),
 ('HOMSCARD_TEST_PHONE','telecom','CI Telecom Top-up',4.40,702.90,true,true,'homscard_fixed',2),
 ('HOMSCARD_TEST_LUDO','game','Yalla Ludo Test',5.50,878.63,true,true,'homscard_fixed',10),
 ('HOMSCARD_TEST_BILLIARDS','game','Cash Ball Test',6.60,1054.35,true,true,'homscard_fixed',10),
 ('HOMSCARD_TEST_UNKNOWN_NAME_SPOOF','game','Free Fire display-name spoof',7.70,1230.08,true,true,'homscard_fixed',10)
ON CONFLICT(product_code) DO UPDATE SET
 category=excluded.category,name=excluded.name,price_usd=excluded.price_usd,
 price_syp=excluded.price_syp,is_active=true,catalog_visible=true,
 catalog_group=excluded.catalog_group,markup_percent=excluded.markup_percent;

INSERT INTO public.supplier_products(supplier_id,product_id,supplier_sku,unit_cost,currency,is_preferred,input_schema)
SELECT '31000000-0000-0000-0000-000000000002',p.id,v.sku,v.cost,'USD',true,v.input_schema
FROM (VALUES
 ('PUBG_MOBILE_60_UC','9876543210',2.00,'[{"label":"Player ID","required":true}]'::jsonb),
 ('JAWAKER_TOKENS','9876543211',3.00,'[{"label":"Player ID","required":true}]'::jsonb),
 ('HOMSCARD_TEST_PHONE','9876543212',4.00,'[{"label":"Phone Number","required":true}]'::jsonb),
 ('HOMSCARD_TEST_LUDO','9876543213',5.00,'[{"label":"Player ID","required":true}]'::jsonb),
 ('HOMSCARD_TEST_BILLIARDS','9876543214',6.00,'[{"label":"Player ID","required":true}]'::jsonb),
 ('HOMSCARD_TEST_UNKNOWN_NAME_SPOOF','9876543215',7.00,'[{"label":"Player ID","required":true}]'::jsonb)
) AS v(code,sku,cost,input_schema)
JOIN public.products p ON p.product_code=v.code
;

INSERT INTO public.baran_homscard_audit_items(product_id,product_name,product_data,page_data,page_status,updated_at)
VALUES
 ('9876543210','PUBG 60 UC','{"available":true,"product_type":"package","category":"PUBG","price":2.00,"params":["Player ID"]}'::jsonb,'{"text":"Player ID"}'::jsonb,'success',now()),
 ('9876543211','Jawaker Tokens','{"available":true,"product_type":"quantity","category":"Jawaker","price":3.00,"params":["Player ID"],"qty_values":{"min":1,"max":1000}}'::jsonb,'{"text":"Player ID"}'::jsonb,'success',now()),
 ('9876543212','Phone Top-up','{"available":true,"product_type":"package","category":"Telecom","price":4.00,"params":["Phone Number"]}'::jsonb,'{"text":"Phone Number"}'::jsonb,'success',now())
ON CONFLICT(product_id) DO UPDATE SET product_name=excluded.product_name,
 product_data=excluded.product_data,page_data=excluded.page_data,
 page_status='success',updated_at=now();

INSERT INTO private.baran_purchase_controls(scope,scope_key,enabled,note)
VALUES
 ('store','checkout',true,'CI scoped game controls'),
 ('supplier','homscard',true,'CI scoped game controls'),
 ('game','freefire',true,'CI scoped game controls'),
 ('game','pubg',true,'CI scoped game controls'),
 ('game','jawaker',true,'CI scoped game controls'),
 ('product','95',true,'CI scoped game controls'),
 ('product','96',true,'CI scoped game controls'),
 ('product','92',true,'CI scoped game controls'),
 ('product','93',true,'CI scoped game controls'),
 ('product','94',true,'CI scoped game controls'),
 ('product','483',true,'CI scoped game controls'),
 ('product','484',true,'CI scoped game controls'),
 ('product','9876543210',true,'CI scoped game controls'),
 ('product','9876543211',true,'CI scoped game controls'),
 ('product','9876543212',true,'CI scoped game controls'),
 ('product','9876543213',true,'CI scoped game controls'),
 ('product','9876543214',true,'CI scoped game controls'),
 ('product','9876543215',true,'CI scoped game controls')
ON CONFLICT(scope,scope_key) DO UPDATE SET enabled=true,note='CI scoped game controls';

DO $acl$
BEGIN
  IF has_function_privilege('anon','public.baran_admin_set_homscard_execution(boolean,uuid,text)','EXECUTE')
     OR has_function_privilege('authenticated','public.baran_admin_set_homscard_execution(boolean,uuid,text)','EXECUTE')
     OR NOT has_function_privilege('service_role','public.baran_admin_set_homscard_execution(boolean,uuid,text)','EXECUTE')
     OR has_function_privilege('anon','public.baran_admin_homscard_execution_snapshot()','EXECUTE')
     OR has_function_privilege('authenticated','public.baran_admin_homscard_execution_snapshot()','EXECUTE')
     OR NOT has_function_privilege('service_role','public.baran_admin_homscard_execution_snapshot()','EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: global HomsCard execution RPC ACL is not service-role-only';
  END IF;
END;
$acl$;

DO $assert_setup$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM private.baran_supplier_api_configs
    WHERE supplier_id='31000000-0000-0000-0000-000000000002'
      AND integration_enabled=true AND execution_enabled=true AND connection_status='ready') THEN
    RAISE EXCEPTION 'FAIL: global HomsCard execution must be enabled for scoped game-control test';
  END IF;
  IF NOT public.baran_homscard_selected_purchase_allows('95')
     OR NOT public.baran_homscard_selected_purchase_allows('9876543210')
     OR NOT public.baran_homscard_selected_purchase_allows('9876543211')
     OR NOT public.baran_homscard_selected_purchase_allows('9876543212')
     OR NOT public.baran_homscard_selected_purchase_allows('9876543213')
     OR NOT public.baran_homscard_selected_purchase_allows('9876543214')
     OR NOT public.baran_homscard_selected_purchase_allows('9876543215') THEN
    RAISE EXCEPTION 'FAIL: all six initial test routes should be allowed';
  END IF;
END;
$assert_setup$;

SELECT set_config('request.jwt.claims','{"role":"service_role"}',false);

DO $execution_snapshot$
DECLARE v jsonb;
BEGIN
  v:=public.baran_admin_homscard_execution_snapshot();
  IF v->>'success' IS DISTINCT FROM 'true' OR v->>'execution_enabled' IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'FAIL: global HomsCard execution snapshot is not accurate: %',v;
  END IF;
END;
$execution_snapshot$;

DO $execution_off$
DECLARE v jsonb;
BEGIN
  v:=public.baran_admin_set_homscard_execution(false,
    '00000000-0000-0000-0000-000000000099',
    'CI verify separate global HomsCard execution stop');
  IF v->>'success' IS DISTINCT FROM 'true' OR v->>'execution_enabled' IS DISTINCT FROM 'false'
     OR v->>'purchase_controls_changed' IS DISTINCT FROM 'false' THEN
    RAISE EXCEPTION 'FAIL: global execution stop changed an unexpected control: %',v;
  END IF;
  IF NOT (SELECT enabled FROM private.baran_purchase_controls WHERE scope='store' AND scope_key='checkout')
     OR NOT (SELECT enabled FROM private.baran_purchase_controls WHERE scope='supplier' AND scope_key='homscard')
     OR NOT (SELECT enabled FROM private.baran_purchase_controls WHERE scope='game' AND scope_key='freefire')
     OR NOT (SELECT enabled FROM private.baran_purchase_controls WHERE scope='game' AND scope_key='pubg')
     OR NOT (SELECT enabled FROM private.baran_purchase_controls WHERE scope='game' AND scope_key='jawaker')
     OR (SELECT count(*) FROM private.baran_purchase_controls WHERE scope='product' AND scope_key IN ('95','96','92','93','94','483','484') AND enabled=true)<>7
     OR (SELECT count(*) FROM public.products WHERE product_code IN
       ('FREEFIRE_ROBOT_110','FREEFIRE_ROBOT_210','FREEFIRE_ROBOT_583',
        'FREEFIRE_ROBOT_1188','FREEFIRE_ROBOT_2420','HOMSCARD_483','HOMSCARD_484')
        AND is_active=true AND catalog_visible=true)<>7 THEN
    RAISE EXCEPTION 'FAIL: global execution stop modified game controls or product activation';
  END IF;
  IF public.baran_homscard_selected_purchase_allows('95')
     OR public.baran_homscard_selected_purchase_allows('9876543210')
     OR public.baran_homscard_selected_purchase_allows('9876543211')
     OR public.baran_homscard_selected_purchase_allows('9876543212') THEN
    RAISE EXCEPTION 'FAIL: global HomsCard execution OFF did not block every supplier route';
  END IF;
END;
$execution_off$;

DO $launch_blocked$
BEGIN
  BEGIN
    PERFORM public.baran_admin_set_freefire_launch(true,
      '00000000-0000-0000-0000-000000000099',
      'CI launch must require explicit global supplier execution');
    RAISE EXCEPTION 'FAIL: Free Fire launch silently enabled global HomsCard execution';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    NULL;
  END;
END;
$launch_blocked$;

DO $execution_on$
DECLARE v jsonb;
BEGIN
  v:=public.baran_admin_set_homscard_execution(true,
    '00000000-0000-0000-0000-000000000099',
    'CI verify separate global HomsCard execution enable');
  IF v->>'success' IS DISTINCT FROM 'true' OR v->>'execution_enabled' IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'FAIL: fresh readiness did not permit explicit global execution enable: %',v;
  END IF;
END;
$execution_on$;

DO $stop$
DECLARE v jsonb;
BEGIN
  v:=public.baran_admin_set_freefire_launch(false,
    '00000000-0000-0000-0000-000000000099',
    'CI scoped Free Fire stop must preserve other HomsCard routes');
  IF v->>'success' IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'FAIL: candidate Free Fire stop failed: %',v;
  END IF;
END;
$stop$;

DO $assert_stop$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM private.baran_supplier_api_configs
    WHERE supplier_id='31000000-0000-0000-0000-000000000002'
      AND execution_enabled=true AND connection_status='ready') THEN
    RAISE EXCEPTION 'FAIL: Free Fire stop disabled global HomsCard execution';
  END IF;
  IF NOT (SELECT enabled FROM private.baran_purchase_controls WHERE scope='store' AND scope_key='checkout')
     OR NOT (SELECT enabled FROM private.baran_purchase_controls WHERE scope='supplier' AND scope_key='homscard') THEN
    RAISE EXCEPTION 'FAIL: Free Fire stop changed global store/supplier controls';
  END IF;
  IF (SELECT count(*) FROM private.baran_purchase_controls
      WHERE (scope='game' AND scope_key='freefire' AND enabled=false)
         OR (scope='product' AND scope_key IN ('95','96','92','93','94','483','484') AND enabled=false) )<>8 THEN
    RAISE EXCEPTION 'FAIL: Free Fire stop did not disable exactly its game key and seven product keys';
  END IF;
  IF (SELECT count(*) FROM public.products
      WHERE product_code IN ('FREEFIRE_ROBOT_110','FREEFIRE_ROBOT_210','FREEFIRE_ROBOT_583',
        'FREEFIRE_ROBOT_1188','FREEFIRE_ROBOT_2420','HOMSCARD_483','HOMSCARD_484')
        AND is_active=false AND catalog_visible=false)<>7 THEN
    RAISE EXCEPTION 'FAIL: Free Fire stop did not deactivate all seven Free Fire products';
  END IF;
  IF NOT (SELECT enabled FROM private.baran_purchase_controls WHERE scope='game' AND scope_key='pubg')
     OR NOT (SELECT enabled FROM private.baran_purchase_controls WHERE scope='game' AND scope_key='jawaker') THEN
    RAISE EXCEPTION 'FAIL: Free Fire stop changed PUBG or Jawaker controls';
  END IF;
  IF public.baran_homscard_selected_purchase_allows('95')
     OR public.baran_homscard_selected_purchase_allows('483')
     OR public.baran_homscard_selected_purchase_allows('484') THEN
    RAISE EXCEPTION 'FAIL: a stopped Free Fire SKU remained purchasable';
  END IF;
  IF NOT public.baran_homscard_selected_purchase_allows('9876543210')
     OR NOT public.baran_homscard_selected_purchase_allows('9876543211')
     OR NOT public.baran_homscard_selected_purchase_allows('9876543212')
     OR NOT public.baran_homscard_selected_purchase_allows('9876543213')
     OR NOT public.baran_homscard_selected_purchase_allows('9876543214')
     OR NOT public.baran_homscard_selected_purchase_allows('9876543215') THEN
    RAISE EXCEPTION 'FAIL: PUBG, Jawaker, telecom, Yalla Ludo, Cash Ball, or an unrelated game with a misleading display name was blocked by the Free Fire stop';
  END IF;
END;
$assert_stop$;

-- Missing game control rows must fail closed rather than silently reverting to three-scope checks.
DELETE FROM private.baran_purchase_controls
 WHERE scope='game' AND scope_key='freefire';
DO $missing_game_control$
BEGIN
  IF public.baran_homscard_selected_purchase_allows('95')
     OR public.baran_homscard_selected_purchase_allows('483')
     OR public.baran_homscard_selected_purchase_allows('484') THEN
    RAISE EXCEPTION 'FAIL: missing game/freefire control did not fail closed';
  END IF;
END;
$missing_game_control$;
INSERT INTO private.baran_purchase_controls(scope,scope_key,enabled,note)
VALUES('game','freefire',true,'CI restore after missing-control fail-closed test')
ON CONFLICT(scope,scope_key) DO UPDATE SET enabled=true,note=excluded.note;

-- Re-enable Free Fire using the exact launch readiness requirements, then prove a
-- game-only switch is independently enforced by the candidate purchase gate.
DO $launch$
DECLARE v jsonb;
BEGIN
  v:=public.baran_admin_set_freefire_launch(true,
    '00000000-0000-0000-0000-000000000099',
    'CI scoped Free Fire launch after isolated stop');
  IF v->>'success' IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'FAIL: candidate Free Fire launch failed after valid stop: %',v;
  END IF;
END;
$launch$;

UPDATE private.baran_purchase_controls SET enabled=false
 WHERE scope='game' AND scope_key='freefire';

DO $assert_game_only$
BEGIN
  IF public.baran_homscard_selected_purchase_allows('95')
     OR public.baran_homscard_selected_purchase_allows('483')
     OR public.baran_homscard_selected_purchase_allows('484') THEN
    RAISE EXCEPTION 'FAIL: game-only Free Fire disable did not block all three SKU forms';
  END IF;
  IF NOT public.baran_homscard_selected_purchase_allows('9876543210')
     OR NOT public.baran_homscard_selected_purchase_allows('9876543211')
     OR NOT public.baran_homscard_selected_purchase_allows('9876543212')
     OR NOT public.baran_homscard_selected_purchase_allows('9876543215') THEN
    RAISE EXCEPTION 'FAIL: game-only Free Fire disable affected PUBG, Jawaker, telecom, or unrelated game whose display name contains Free Fire';
  END IF;
END;
$assert_game_only$;

-- The candidate checkout overload must reject before inserting an order or wallet charge.
DO $checkout_guard$
DECLARE
  v_request uuid := '00000000-0000-0000-0000-000000000793';
  v_legacy_request uuid := '00000000-0000-0000-0000-000000000796';
  v_before_wallet jsonb;
BEGIN
  SELECT to_jsonb(w) INTO v_before_wallet
    FROM public.wallets w
   WHERE w.user_id='00000000-0000-0000-0000-000000000021';

  BEGIN
    PERFORM public.baran_create_homscard_selected_order(
      '00000000-0000-0000-0000-000000000021',
      'FREEFIRE_ROBOT_110',1,'USD','PLAYER-FREEFIRE-GAME-GATE',v_request,4.00
    );
    RAISE EXCEPTION 'FAIL: seven-argument checkout accepted Free Fire while game/freefire was disabled';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    PERFORM public.baran_create_homscard_selected_order(
      '00000000-0000-0000-0000-000000000021',
      'FREEFIRE_ROBOT_110',1,'USD','PLAYER-FREEFIRE-GAME-GATE-LEGACY',v_legacy_request
    );
    RAISE EXCEPTION 'FAIL: six-argument checkout accepted Free Fire while game/freefire was disabled';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  IF EXISTS (SELECT 1 FROM public.orders WHERE client_request_id IN (v_request,v_legacy_request))
     OR EXISTS (SELECT 1 FROM public.wallet_transactions
       WHERE description LIKE '%PLAYER-FREEFIRE-GAME-GATE%'
          OR description LIKE '%PLAYER-FREEFIRE-GAME-GATE-LEGACY%') THEN
    RAISE EXCEPTION 'FAIL: blocked game-only checkout left order or wallet transaction residue';
  END IF;
  IF (SELECT to_jsonb(w) FROM public.wallets w
       WHERE w.user_id='00000000-0000-0000-0000-000000000021') IS DISTINCT FROM v_before_wallet THEN
    RAISE EXCEPTION 'FAIL: blocked game-only checkout changed wallet balance';
  END IF;
END;
$checkout_guard$;

SELECT 'PASS: scoped Free Fire stop and game-level checkout guard preserve PUBG, Jawaker, telecom, and global HomsCard execution' AS result;
