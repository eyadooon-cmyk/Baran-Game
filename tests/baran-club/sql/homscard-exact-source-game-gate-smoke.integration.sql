-- Runs in the separate disposable database after the combined candidate bundle.
-- Uses existing test products/mappings seeded by the main isolated game-scoped test.
-- Confirms that game classification is based on BARAN product_code, not display text.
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
  'CI exact-source game-gate readiness','{"http_status":200}'::jsonb,now());

UPDATE public.products SET is_active=true,catalog_visible=true,
       category='game',catalog_group='homscard_fixed'
 WHERE product_code IN ('FREEFIRE_ROBOT_110','FREEFIRE_ROBOT_210','FREEFIRE_ROBOT_583',
   'FREEFIRE_ROBOT_1188','FREEFIRE_ROBOT_2420','HOMSCARD_483','HOMSCARD_484');

UPDATE private.baran_purchase_controls SET enabled=true
 WHERE (scope='store' AND scope_key='checkout')
    OR (scope='supplier' AND scope_key='homscard')
    OR (scope='game' AND scope_key IN ('pubg','jawaker'))
    OR (scope='product' AND scope_key IN
      ('95','96','92','93','94','483','484',
       '9876543210','9876543211','9876543212','9876543213','9876543214','9876543215'));

UPDATE private.baran_purchase_controls SET enabled=false
 WHERE scope='game' AND scope_key='freefire';

DO $game_scope$
BEGIN
  IF public.baran_homscard_selected_purchase_allows('95')
     OR public.baran_homscard_selected_purchase_allows('483')
     OR public.baran_homscard_selected_purchase_allows('484') THEN
    RAISE EXCEPTION 'FAIL: Free Fire game-only switch did not block all fixed and membership SKU forms';
  END IF;

  IF NOT public.baran_homscard_selected_purchase_allows('9876543210')
     OR NOT public.baran_homscard_selected_purchase_allows('9876543211')
     OR NOT public.baran_homscard_selected_purchase_allows('9876543212')
     OR NOT public.baran_homscard_selected_purchase_allows('9876543213')
     OR NOT public.baran_homscard_selected_purchase_allows('9876543214')
     OR NOT public.baran_homscard_selected_purchase_allows('9876543215') THEN
    RAISE EXCEPTION 'FAIL: Free Fire game-only switch blocked an unrelated route, including a product whose display name contains Free Fire';
  END IF;
END;
$game_scope$;

DELETE FROM private.baran_purchase_controls
 WHERE scope='game' AND scope_key='freefire';
DO $missing_scope$
BEGIN
  IF public.baran_homscard_selected_purchase_allows('95')
     OR public.baran_homscard_selected_purchase_allows('483')
     OR public.baran_homscard_selected_purchase_allows('484') THEN
    RAISE EXCEPTION 'FAIL: missing game/freefire row did not fail closed';
  END IF;
END;
$missing_scope$;
INSERT INTO private.baran_purchase_controls(scope,scope_key,enabled,note)
VALUES('game','freefire',false,'CI exact-source game gate remains off')
ON CONFLICT(scope,scope_key) DO UPDATE SET enabled=false;

DO $checkout_overloads$
DECLARE
  v_user uuid := '00000000-0000-0000-0000-000000000021';
  v_request_legacy uuid := '00000000-0000-0000-0000-000000000827';
  v_request_live uuid := '00000000-0000-0000-0000-000000000828';
  v_before_wallet jsonb;
BEGIN
  SELECT to_jsonb(w) INTO v_before_wallet FROM public.wallets w WHERE w.user_id=v_user;

  BEGIN
    PERFORM public.baran_create_homscard_selected_order(
      v_user,'FREEFIRE_ROBOT_110',1,'USD','PLAYER-EXACT-SOURCE-LEGACY',v_request_legacy
    );
    RAISE EXCEPTION 'FAIL: six-argument checkout bypassed game/freefire';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    PERFORM public.baran_create_homscard_selected_order(
      v_user,'FREEFIRE_ROBOT_110',1,'USD','PLAYER-EXACT-SOURCE-LIVE',v_request_live,4.00
    );
    RAISE EXCEPTION 'FAIL: seven-argument checkout bypassed game/freefire';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  IF EXISTS (SELECT 1 FROM public.orders WHERE client_request_id IN (v_request_legacy,v_request_live))
     OR EXISTS (SELECT 1 FROM public.wallet_transactions
       WHERE description LIKE '%PLAYER-EXACT-SOURCE-LEGACY%'
          OR description LIKE '%PLAYER-EXACT-SOURCE-LIVE%') THEN
    RAISE EXCEPTION 'FAIL: blocked exact-source checkout left order or wallet transaction residue';
  END IF;
  IF (SELECT to_jsonb(w) FROM public.wallets w WHERE w.user_id=v_user) IS DISTINCT FROM v_before_wallet THEN
    RAISE EXCEPTION 'FAIL: blocked exact-source checkout changed wallet state';
  END IF;
END;
$checkout_overloads$;

SELECT 'PASS: exact-source candidate gate classifies by BARAN product_code, blocks both Free Fire checkout overloads, fails closed on missing game control, and preserves unrelated HomsCard routes.' AS result;
