-- Fail-closed selected HomsCard checkout gates.
-- Keep all existing switch values, thresholds, prices, and supplier state unchanged.
-- A selected order is allowed only when its balance and health evidence are fresh,
-- the latest balance snapshot is above its recorded threshold, and the exact game switch is ON.

CREATE OR REPLACE FUNCTION public.baran_homscard_selected_purchase_allows(p_product_sku text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH selected_product AS (
    SELECT p.id AS product_id,
           p.category,
           p.product_code,
           sp.supplier_id,
           CASE
             WHEN p.product_code LIKE 'PUBG_MOBILE_%' THEN 'pubg'
             WHEN p.product_code LIKE 'FREEFIRE_ROBOT_%' THEN 'freefire'
             WHEN EXISTS (
               SELECT 1
               FROM public.baran_homscard_audit_items ai
               WHERE ai.product_id = sp.supplier_sku
                 AND ai.page_status = 'success'
                 AND (
                   coalesce(ai.product_name, '') ~* '(فري\s*فاير|free\s*fire)'
                   OR coalesce(ai.product_data->>'category', '') ~* '(فري\s*فاير|free\s*fire)'
                   OR coalesce(ai.product_data->>'name', '') ~* '(فري\s*فاير|free\s*fire)'
                   OR coalesce(ai.page_data->>'text', '') ~* '(فري\s*فاير|free\s*fire)'
                 )
             ) THEN 'freefire'
             WHEN p.product_code LIKE 'JAWAKER_%' THEN 'jawaker'
             ELSE NULL
           END AS game_key
    FROM public.supplier_products sp
    JOIN public.products p ON p.id = sp.product_id
    JOIN public.suppliers s ON s.id = sp.supplier_id
    WHERE sp.supplier_sku = coalesce(p_product_sku, '')
      AND sp.is_preferred = true
      AND sp.currency = 'USD'
      AND lower(s.name) = 'homscard'
      AND s.is_active = true
    ORDER BY p.updated_at DESC
    LIMIT 1
  )
  SELECT
    EXISTS (SELECT 1 FROM selected_product)
    AND EXISTS (
      SELECT 1
      FROM selected_product sp
      WHERE sp.category <> 'game' OR sp.game_key IS NOT NULL
    )
    AND coalesce((
      SELECT bool_and(c.enabled)
         AND count(*) = CASE WHEN bool_or(sp.category = 'game') THEN 4 ELSE 3 END
      FROM selected_product sp
      JOIN private.baran_purchase_controls c
        ON (c.scope = 'store' AND c.scope_key = 'checkout')
        OR (c.scope = 'supplier' AND c.scope_key = 'homscard')
        OR (c.scope = 'product' AND c.scope_key = coalesce(p_product_sku, ''))
        OR (sp.category = 'game' AND c.scope = 'game' AND c.scope_key = sp.game_key)
    ), false)
    AND EXISTS (
      SELECT 1
      FROM selected_product sp
      JOIN private.baran_supplier_api_configs cfg
        ON cfg.supplier_id = sp.supplier_id
      WHERE cfg.integration_enabled = true
        AND cfg.execution_enabled = true
        AND cfg.connection_status = 'ready'
        AND cfg.create_order_path = '/order.php'
        AND cfg.order_status_path = '/check.php'
        AND cfg.auth_secret_name IS NOT NULL
        AND cfg.last_health_check_at >= now() - interval '10 minutes'
        AND cfg.last_balance_check_at >= now() - interval '10 minutes'
        AND cfg.last_balance IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM (
            SELECT b.balance, b.threshold, b.status, b.checked_at
            FROM private.baran_supplier_balance_snapshots b
            WHERE b.supplier_id = sp.supplier_id
              AND b.currency = coalesce(cfg.balance_currency, 'USD')
            ORDER BY b.checked_at DESC
            LIMIT 1
          ) latest_balance
          WHERE latest_balance.checked_at >= now() - interval '10 minutes'
            AND latest_balance.status = 'ok'
            AND latest_balance.balance > greatest(
              coalesce(cfg.low_balance_threshold, 0),
              coalesce(latest_balance.threshold, 0)
            )
            AND cfg.last_balance > greatest(
              coalesce(cfg.low_balance_threshold, 0),
              coalesce(latest_balance.threshold, 0)
            )
        )
    );
$function$;
