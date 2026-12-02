-- Preserve the store, supplier, and exact-SKU switches for selected products,
-- and also honor the game switch for game-category products.
-- Game identity is derived from the local product plus the latest HomsCard catalog audit.
CREATE OR REPLACE FUNCTION public.baran_homscard_selected_purchase_allows(p_product_sku text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_category text;
  v_product_code text;
  v_identity text;
  v_game_scope text;
  v_controls_allowed boolean := false;
BEGIN
  IF p_product_sku IS NULL OR p_product_sku !~ '^[0-9]{1,10}$' THEN
    RETURN false;
  END IF;

  SELECT p.category,
         p.product_code,
         lower(concat_ws(' ',
           p.name,
           p.product_code,
           ai.product_data->>'category',
           ai.product_data->>'name'
         ))
    INTO v_category, v_product_code, v_identity
    FROM public.suppliers s
    JOIN public.supplier_products sp ON sp.supplier_id=s.id
    JOIN public.products p ON p.id=sp.product_id
    LEFT JOIN LATERAL (
      SELECT a.product_data
        FROM public.baran_homscard_audit_items a
       WHERE a.product_id=sp.supplier_sku
         AND a.page_status='success'
       ORDER BY a.updated_at DESC
       LIMIT 1
    ) ai ON true
   WHERE lower(s.name)='homscard'
     AND s.is_active=true
     AND sp.supplier_sku=p_product_sku
     AND sp.is_preferred=true
     AND sp.currency='USD'
     AND sp.unit_cost>0
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF v_category='game' THEN
    v_game_scope := CASE
      WHEN v_product_code LIKE 'PUBG_%'
        OR v_identity ~* '(pubg|ببجي|ببجى)' THEN 'pubg'
      WHEN v_product_code LIKE 'FREEFIRE_%'
        OR v_product_code IN ('HOMSCARD_483','HOMSCARD_484')
        OR v_identity ~* '(free\s*fire|freefire|فري\s*فاير|فريفاير)' THEN 'freefire'
      WHEN v_product_code LIKE 'JAWAKER_%'
        OR v_product_code='JAWAKER_TOKENS'
        OR v_identity ~* '(jawaker|جواكر)' THEN 'jawaker'
      ELSE NULL
    END;

    -- Unknown game identity is fail-closed: a game product cannot bypass its
    -- game-level purchase switch merely because its SKU was selected locally.
    IF v_game_scope IS NULL THEN
      RETURN false;
    END IF;

    SELECT coalesce(bool_and(c.enabled),false) AND count(*)=4
      INTO v_controls_allowed
      FROM private.baran_purchase_controls c
     WHERE (c.scope='store' AND c.scope_key='checkout')
        OR (c.scope='supplier' AND c.scope_key='homscard')
        OR (c.scope='game' AND c.scope_key=v_game_scope)
        OR (c.scope='product' AND c.scope_key=p_product_sku);
  ELSE
    SELECT coalesce(bool_and(c.enabled),false) AND count(*)=3
      INTO v_controls_allowed
      FROM private.baran_purchase_controls c
     WHERE (c.scope='store' AND c.scope_key='checkout')
        OR (c.scope='supplier' AND c.scope_key='homscard')
        OR (c.scope='product' AND c.scope_key=p_product_sku);
  END IF;

  RETURN coalesce(v_controls_allowed,false)
    AND EXISTS (
      SELECT 1
        FROM public.suppliers s
        JOIN private.baran_supplier_api_configs cfg ON cfg.supplier_id=s.id
       WHERE lower(s.name)='homscard'
         AND s.is_active=true
         AND cfg.integration_enabled=true
         AND cfg.execution_enabled=true
         AND cfg.connection_status='ready'
         AND cfg.create_order_path='/order.php'
         AND cfg.order_status_path='/check.php'
         AND cfg.auth_secret_name IS NOT NULL
    );
END;
$function$;
