-- Disposable test only: replace the production's read-only purchase gate with the
-- proposed row-locking gate while retaining the captured production checkout RPC.
-- The checkout RPC itself is not replaced. No production database is touched.
-- The preceding contract fixture removes its temporary triggers during cleanup.
-- Match the captured production HomsCard config columns in this disposable schema.
-- The compact CLUB fixture intentionally starts with a reduced supplier-config table.
ALTER TABLE private.baran_supplier_api_configs
  ADD COLUMN IF NOT EXISTS adapter_key text,
  ADD COLUMN IF NOT EXISTS api_base_url text,
  ADD COLUMN IF NOT EXISTS auth_header_name text,
  ADD COLUMN IF NOT EXISTS auth_secret_name text,
  ADD COLUMN IF NOT EXISTS balance_currency text,
  ADD COLUMN IF NOT EXISTS connection_status text,
  ADD COLUMN IF NOT EXISTS create_order_path text,
  ADD COLUMN IF NOT EXISTS execution_enabled boolean,
  ADD COLUMN IF NOT EXISTS integration_enabled boolean,
  ADD COLUMN IF NOT EXISTS last_balance numeric,
  ADD COLUMN IF NOT EXISTS last_balance_check_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_health_check_at timestamptz,
  ADD COLUMN IF NOT EXISTS low_balance_threshold numeric,
  ADD COLUMN IF NOT EXISTS order_status_path text;

-- Reattach the captured production price snapshot trigger for the concurrency phase.
DROP TRIGGER IF EXISTS orders_set_price_snapshot ON public.orders;
CREATE TRIGGER orders_set_price_snapshot
BEFORE INSERT ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.set_order_price_snapshot();

CREATE OR REPLACE FUNCTION public.baran_homscard_selected_purchase_allows(p_product_sku text)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_control record;
  v_count integer := 0;
  v_enabled boolean := true;
  v_pause numeric := 0;
  v_is_freefire boolean := false;
BEGIN
  SELECT EXISTS (
    SELECT 1
      FROM public.supplier_products sp
      JOIN public.products p ON p.id=sp.product_id
      JOIN public.suppliers s ON s.id=sp.supplier_id
     WHERE sp.supplier_sku=coalesce(p_product_sku,'')
       AND sp.is_preferred=true AND sp.currency='USD'
       AND lower(s.name)='homscard' AND s.is_active=true
       AND (
         p.product_code LIKE 'FREEFIRE_ROBOT_%'
         OR EXISTS (
           SELECT 1 FROM public.baran_homscard_audit_items ai
            WHERE ai.product_id=sp.supplier_sku AND ai.page_status='success'
              AND (coalesce(ai.product_name,'') ~* '(فري\s*فاير|free\s*fire)'
                OR coalesce(ai.product_data->>'category','') ~* '(فري\s*فاير|free\s*fire)'
                OR coalesce(ai.product_data->>'name','') ~* '(فري\s*فاير|free\s*fire)'
                OR coalesce(ai.page_data->>'text','') ~* '(فري\s*فاير|free\s*fire)')
         )
       )
  ) INTO v_is_freefire;

  FOR v_control IN
    SELECT c.scope, c.scope_key, c.enabled
      FROM private.baran_purchase_controls c
     WHERE (c.scope='store' AND c.scope_key='checkout')
        OR (c.scope='supplier' AND c.scope_key='homscard')
        OR (c.scope='product' AND c.scope_key=coalesce(p_product_sku,''))
        OR (v_is_freefire AND c.scope='game' AND c.scope_key='freefire')
     ORDER BY CASE c.scope
       WHEN 'store' THEN 1
       WHEN 'supplier' THEN 2
       WHEN 'game' THEN 3
       WHEN 'product' THEN 4
       ELSE 5
     END, c.scope_key
     FOR SHARE
  LOOP
    v_count := v_count + 1;
    v_enabled := v_enabled AND v_control.enabled;
  END LOOP;

  IF v_count <> (CASE WHEN v_is_freefire THEN 4 ELSE 3 END) THEN
    RETURN false;
  END IF;

  v_pause := coalesce(nullif(current_setting('baran.test_purchase_control_pause_seconds',true),''),'0')::numeric;
  IF v_pause > 0 AND v_pause <= 5 THEN
    PERFORM pg_sleep(v_pause::double precision);
  END IF;

  RETURN v_enabled AND EXISTS (
    SELECT 1
      FROM public.suppliers s
      JOIN private.baran_supplier_api_configs cfg ON cfg.supplier_id=s.id
     WHERE lower(s.name)='homscard' AND s.is_active=true
       AND cfg.integration_enabled=true AND cfg.execution_enabled=true
       AND cfg.connection_status='ready'
       AND cfg.create_order_path='/order.php'
       AND cfg.order_status_path='/check.php'
       AND cfg.auth_secret_name IS NOT NULL
  );
END;
$function$;
-- Reset the disposable supplier gate explicitly: this helper is also used
-- in a fresh clone that does not inherit the earlier Free Fire readiness fixture.
UPDATE private.baran_supplier_api_configs
   SET integration_enabled=true,execution_enabled=true,connection_status='ready',
       create_order_path='/order.php',order_status_path='/check.php',
       auth_secret_name='HOMSCARD_API_TOKEN'
 WHERE supplier_id='31000000-0000-0000-0000-000000000002';

UPDATE private.baran_purchase_controls
   SET enabled=true
 WHERE (scope='store' AND scope_key='checkout')
    OR (scope='supplier' AND scope_key='homscard')
    OR (scope='product' AND scope_key='12345');
UPDATE private.baran_supplier_balance_snapshots
   SET balance=100, checked_at=now(), status='ok'
 WHERE supplier_id='31000000-0000-0000-0000-000000000002';
DO $assert$
BEGIN
  IF (SELECT count(*) FROM private.baran_purchase_controls
       WHERE (scope='store' AND scope_key='checkout')
          OR (scope='supplier' AND scope_key='homscard')
          OR (scope='product' AND scope_key='12345')) <> 3 THEN
    RAISE EXCEPTION 'Fixture missing one or more exact purchase controls';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.suppliers WHERE id='31000000-0000-0000-0000-000000000002' AND is_active)
     OR NOT EXISTS (SELECT 1 FROM private.baran_supplier_api_configs
       WHERE supplier_id='31000000-0000-0000-0000-000000000002'
         AND integration_enabled AND execution_enabled AND connection_status='ready') THEN
    RAISE EXCEPTION 'Fixture supplier readiness is not valid';
  END IF;
END;
$assert$;
