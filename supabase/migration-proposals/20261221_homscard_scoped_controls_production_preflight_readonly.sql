-- PRODUCTION PREFLIGHT ONLY — READ ONLY, NOT A MIGRATION.
-- Run only after an explicit release decision, using a read-only database role.
-- This script performs SELECTs only. It does not update controls, products, prices,
-- supplier settings, orders, wallets, migration history, or Edge Functions.

BEGIN READ ONLY;

-- 1) Current production function signatures, SECURITY DEFINER and effective grants.
SELECT p.oid::regprocedure AS function_signature,
       p.prosecdef AS security_definer,
       pg_get_userbyid(p.proowner) AS owner,
       p.proacl::text AS acl,
       has_function_privilege('anon',p.oid,'EXECUTE') AS anon_can_execute,
       has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_can_execute,
       has_function_privilege('service_role',p.oid,'EXECUTE') AS service_role_can_execute
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public'
   AND p.proname IN (
     'baran_homscard_selected_purchase_allows',
     'baran_admin_set_freefire_launch',
     'baran_create_homscard_selected_order'
   )
 ORDER BY p.proname,pg_get_function_identity_arguments(p.oid);

-- 2) Candidate-only RPCs must not already exist before applying the proposal.
SELECT
  to_regprocedure('public.baran_admin_set_homscard_execution(boolean,uuid,text)') IS NOT NULL
    AS candidate_execution_set_rpc_already_exists,
  to_regprocedure('public.baran_admin_homscard_execution_snapshot()') IS NOT NULL
    AS candidate_execution_snapshot_rpc_already_exists;

-- 3) Supplier execution/readiness snapshot. Secret values are never selected.
SELECT s.id AS supplier_id,s.name,s.is_active,
       c.integration_enabled,c.execution_enabled,c.connection_status,c.adapter_key,
       (c.auth_secret_name IS NOT NULL AND length(c.auth_secret_name)>0) AS secret_name_configured,
       c.last_balance,c.balance_currency,c.low_balance_threshold,
       c.last_health_check_at,
       now()-c.last_health_check_at AS health_age,
       (c.last_health_check_at >= now()-interval '10 minutes') AS health_timestamp_fresh,
       c.last_balance_check_at,
       now()-c.last_balance_check_at AS balance_age,
       (c.last_balance_check_at >= now()-interval '10 minutes') AS balance_timestamp_fresh,
       EXISTS (
         SELECT 1 FROM private.baran_supplier_events e
          WHERE e.supplier_id=s.id AND e.event_type='health_check'
            AND e.created_at >= now()-interval '10 minutes'
            AND e.severity='info' AND e.details->>'http_status'='200'
       ) AS successful_health_event_within_10m
  FROM public.suppliers s
  LEFT JOIN private.baran_supplier_api_configs c ON c.supplier_id=s.id
 WHERE lower(s.name)='homscard';

-- 4) Latest persisted balance snapshot. This is separate from the profile health event.
SELECT b.supplier_id,b.balance,b.currency,b.status,b.threshold,b.checked_at,
       now()-b.checked_at AS snapshot_age,
       (b.status='ok' AND b.currency='USD' AND b.balance>b.threshold
         AND b.checked_at >= now()-interval '10 minutes') AS launch_balance_snapshot_fresh
  FROM private.baran_supplier_balance_snapshots b
  JOIN public.suppliers s ON s.id=b.supplier_id
 WHERE lower(s.name)='homscard'
 ORDER BY b.checked_at DESC
 LIMIT 1;

-- 5) Required global/game/product controls. Missing rows are visible, not auto-created.
WITH required(scope,scope_key) AS (
  VALUES
    ('store','checkout'),('supplier','homscard'),
    ('game','freefire'),('game','pubg'),('game','jawaker'),
    ('product','95'),('product','96'),('product','92'),('product','93'),
    ('product','94'),('product','483'),('product','484')
)
SELECT r.scope,r.scope_key,c.enabled,
       (c.scope IS NOT NULL) AS control_row_exists,
       c.note,c.updated_at
  FROM required r
  LEFT JOIN private.baran_purchase_controls c
    ON c.scope=r.scope AND c.scope_key=r.scope_key
 ORDER BY CASE r.scope WHEN 'store' THEN 1 WHEN 'supplier' THEN 2
                       WHEN 'game' THEN 3 WHEN 'product' THEN 4 ELSE 5 END,
          r.scope_key;

-- 6) Exact Free Fire product state snapshot for pre/post comparison and manual rollback.
SELECT product_code,category,is_active,catalog_visible,catalog_group,
       price_usd,price_syp,markup_percent
  FROM public.products
 WHERE product_code IN (
   'FREEFIRE_ROBOT_110','FREEFIRE_ROBOT_210','FREEFIRE_ROBOT_583',
   'FREEFIRE_ROBOT_1188','FREEFIRE_ROBOT_2420','HOMSCARD_483','HOMSCARD_484'
 )
 ORDER BY product_code;

-- 7) Preferred HomsCard mapping anomalies; any returned row is a release blocker.
SELECT 'duplicate_preferred_sku' AS issue,sp.supplier_sku AS key,count(*) AS rows,
       string_agg(p.product_code,', ' ORDER BY p.product_code) AS products
  FROM public.supplier_products sp
  JOIN public.suppliers s ON s.id=sp.supplier_id AND lower(s.name)='homscard'
  JOIN public.products p ON p.id=sp.product_id
 WHERE s.is_active=true AND sp.is_preferred=true
 GROUP BY sp.supplier_sku HAVING count(*)>1
UNION ALL
SELECT 'duplicate_preferred_product',p.product_code,count(*),
       string_agg(sp.supplier_sku,', ' ORDER BY sp.supplier_sku)
  FROM public.supplier_products sp
  JOIN public.suppliers s ON s.id=sp.supplier_id AND lower(s.name)='homscard'
  JOIN public.products p ON p.id=sp.product_id
 WHERE s.is_active=true AND sp.is_preferred=true
 GROUP BY p.product_code HAVING count(*)>1
 ORDER BY issue,key;

-- 8) Current HomsCard active product classification using BARAN product_code only.
WITH mapped AS (
  SELECT p.product_code,p.category,p.name,sp.supplier_sku,
    CASE
      WHEN p.category='game' AND (
        p.product_code LIKE 'FREEFIRE_ROBOT_%'
        OR p.product_code IN ('HOMSCARD_483','HOMSCARD_484')
      ) THEN 'freefire'
      WHEN p.category='game' AND p.product_code LIKE 'PUBG_%' THEN 'pubg'
      WHEN p.category='game' AND p.product_code LIKE 'JAWAKER_%' THEN 'jawaker'
      WHEN p.category='game' THEN 'other_game'
      ELSE 'non_game'
    END AS candidate_scope
  FROM public.products p
  JOIN public.supplier_products sp ON sp.product_id=p.id AND sp.is_preferred=true
  JOIN public.suppliers s ON s.id=sp.supplier_id AND lower(s.name)='homscard' AND s.is_active=true
  WHERE p.is_active=true
)
SELECT candidate_scope,category,count(*) AS active_preferred_products,
       string_agg(product_code,', ' ORDER BY product_code) FILTER (WHERE candidate_scope='other_game') AS other_game_codes
  FROM mapped
 GROUP BY candidate_scope,category
 ORDER BY candidate_scope,category;

COMMIT;
