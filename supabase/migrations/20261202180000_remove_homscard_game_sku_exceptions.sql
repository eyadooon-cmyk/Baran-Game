-- Resolve game-level purchase controls from the actual local product and
-- latest successful supplier audit only. Product-code/SKU exceptions are retired.
CREATE OR REPLACE FUNCTION public.baran_homscard_selected_purchase_allows(p_product_sku text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_category text;
  v_identity text;
  v_game_scope text;
  v_controls_allowed boolean := false;
BEGIN
  IF p_product_sku IS NULL OR p_product_sku !~ '^[0-9]{1,10}$' THEN
    RETURN false;
  END IF;

  SELECT p.category,
         lower(concat_ws(' ',
           p.name,
           p.product_code,
           ai.product_data->>'category',
           ai.product_data->>'name'
         ))
    INTO v_category, v_identity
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
      WHEN v_identity ~* '(pubg|ببجي|ببجى)' THEN 'pubg'
      WHEN v_identity ~* '(free\s*fire|freefire|فري\s*فاير|فريفاير)' THEN 'freefire'
      WHEN v_identity ~* '(jawaker|جواكر)' THEN 'jawaker'
      ELSE NULL
    END;

    -- Ambiguous game identity fails closed rather than guessing a game switch.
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
