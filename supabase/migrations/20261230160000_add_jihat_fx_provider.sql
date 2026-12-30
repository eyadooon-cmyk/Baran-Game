-- Add Jihat as the current second market source while retaining legacy LiraScope evidence.
ALTER TABLE public.fx_rate_snapshots
  DROP CONSTRAINT IF EXISTS fx_rate_snapshots_provider_check;

ALTER TABLE public.fx_rate_snapshots
  ADD CONSTRAINT fx_rate_snapshots_provider_check
  CHECK (provider IN ('Liraty','LiraScope','Jihat'));

-- Existing order-time FX guards accept either the legacy LiraScope row or the
-- replacement Jihat row alongside Liraty. Historical snapshots remain untouched.
DO $migration$
DECLARE
  v_definition text;
BEGIN
  v_definition := pg_get_functiondef('public.set_order_price_snapshot()'::regprocedure);
  IF position('max(s.id) FILTER (WHERE s.provider=''LiraScope'')' IN v_definition) = 0
     OR position('s.provider IN (''Liraty'',''LiraScope'')' IN v_definition) = 0
     OR position('x.provider IN (''Liraty'',''LiraScope'')' IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Unexpected set_order_price_snapshot FX provider contract; migration stopped.';
  END IF;
  v_definition := replace(v_definition,
    'max(s.id) FILTER (WHERE s.provider=''LiraScope'')',
    'max(s.id) FILTER (WHERE s.provider IN (''LiraScope'',''Jihat''))');
  v_definition := replace(v_definition,
    's.provider IN (''Liraty'',''LiraScope'')',
    's.provider IN (''Liraty'',''LiraScope'',''Jihat'')');
  v_definition := replace(v_definition,
    'x.provider IN (''Liraty'',''LiraScope'')',
    'x.provider IN (''Liraty'',''LiraScope'',''Jihat'')');
  EXECUTE v_definition;

  v_definition := pg_get_functiondef('public.admin_approve_product_syp_price(uuid,uuid,numeric)'::regprocedure);
  IF position('max(s.id) FILTER (WHERE s.provider=''LiraScope'')' IN v_definition) = 0
     OR position('s.provider IN (''Liraty'',''LiraScope'')' IN v_definition) = 0
     OR position('x.provider IN (''Liraty'',''LiraScope'')' IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Unexpected admin_approve_product_syp_price FX provider contract; migration stopped.';
  END IF;
  v_definition := replace(v_definition,
    'max(s.id) FILTER (WHERE s.provider=''LiraScope'')',
    'max(s.id) FILTER (WHERE s.provider IN (''LiraScope'',''Jihat''))');
  v_definition := replace(v_definition,
    's.provider IN (''Liraty'',''LiraScope'')',
    's.provider IN (''Liraty'',''LiraScope'',''Jihat'')');
  v_definition := replace(v_definition,
    'x.provider IN (''Liraty'',''LiraScope'')',
    'x.provider IN (''Liraty'',''LiraScope'',''Jihat'')');
  EXECUTE v_definition;
END;
$migration$;
