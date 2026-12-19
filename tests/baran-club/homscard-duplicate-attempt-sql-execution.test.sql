-- Executes the candidate against a disposable PostgreSQL service in GitHub Actions only.
-- This fixture has no BARAN data, Supabase credentials, network calls, or supplier integrations.
CREATE OR REPLACE FUNCTION public.baran_create_homscard_selected_order(
  p_order_id uuid,
  p_idempotency_key text,
  p_quantity integer,
  p_currency text,
  p_player text,
  p_product_id uuid,
  p_verified_supplier_unit_cost numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_existing record;
  v_supplier_uuid uuid := '11111111-1111-4111-8111-111111111111';
  v_supplier_sku text := 'TEST-SKU';
  v_attempt_id uuid := '22222222-2222-4222-8222-222222222222';
BEGIN
  SELECT p_order_id AS id, 'pending'::text AS status, p_quantity AS quantity
  INTO v_existing;

    RETURN jsonb_build_object('success',true,'duplicate',true,'order_id',v_existing.id,
      'status',v_existing.status,'supplier_order_uuid',v_supplier_uuid,
      'supplier_sku',v_supplier_sku,'quantity',v_existing.quantity);
END;
$function$;

-- Execute the exact candidate file under test.
\i supabase/migration-recovery/candidates/20261219190000_homscard_duplicate_attempt_id_contract.sql

DO $verify$
DECLARE
  v_result jsonb;
  v_expected_attempt uuid := '22222222-2222-4222-8222-222222222222';
  v_expected_order uuid := '33333333-3333-4333-8333-333333333333';
  v_security_definer boolean;
  v_function_settings text[];
BEGIN
  v_result := public.baran_create_homscard_selected_order(
    v_expected_order, 'idempotency-fixture', 2, 'SYP', 'fixture-player',
    '44444444-4444-4444-8444-444444444444', 1.25
  );

  IF v_result->>'attempt_id' IS DISTINCT FROM v_expected_attempt::text THEN
    RAISE EXCEPTION 'attempt_id mismatch: %', v_result->>'attempt_id';
  END IF;
  IF v_result->>'order_id' IS DISTINCT FROM v_expected_order::text
     OR v_result->>'duplicate' IS DISTINCT FROM 'true'
     OR v_result->>'supplier_sku' IS DISTINCT FROM 'TEST-SKU'
     OR v_result->>'quantity' IS DISTINCT FROM '2' THEN
    RAISE EXCEPTION 'Existing duplicate response fields changed: %', v_result;
  END IF;
  SELECT p.prosecdef, p.proconfig
    INTO v_security_definer, v_function_settings
    FROM pg_proc p
    WHERE p.oid = to_regprocedure('public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric)');
  IF v_security_definer IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'SECURITY DEFINER property was not preserved';
  END IF;
  IF NOT coalesce(v_function_settings @> ARRAY['search_path=""']::text[], false) THEN
    RAISE EXCEPTION 'Pinned empty search_path was not preserved: %', v_function_settings;
  END IF;
  RAISE NOTICE 'PASS: candidate executed; exact attempt_id returned; duplicate contract preserved';
END;
$verify$;
