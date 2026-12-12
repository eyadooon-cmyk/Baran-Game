-- Retire the old owner wallet currency-exchange and USD-sale workflow.
-- Keep wallet_exchange_transactions as an archival table; do not touch balances or wallet history.
CREATE OR REPLACE FUNCTION public.baran_owner_wallet_gateway(
  p_actor_id uuid,
  p_action text,
  p_args jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_owner CONSTANT uuid := '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid;
  v_result jsonb;
BEGIN
  IF p_actor_id IS DISTINCT FROM v_owner THEN
    RAISE EXCEPTION 'غير مصرح: بوابة محفظة المالك فقط.' USING errcode='42501';
  END IF;

  IF p_action IS DISTINCT FROM 'submit_funding_request' THEN
    RAISE EXCEPTION 'إجراء غير مسموح.' USING errcode='22023';
  END IF;

  IF p_args IS NULL OR jsonb_typeof(p_args) <> 'object'
     OR (SELECT count(*) FROM pg_catalog.jsonb_object_keys(p_args)) <> 4
     OR NOT (p_args ?& ARRAY['p_amount','p_currency','p_transfer_reference','p_receipt_path']) THEN
    RAISE EXCEPTION 'حقول طلب تمويل المالك غير صحيحة.' USING errcode='22023';
  END IF;

  PERFORM pg_catalog.set_config('request.jwt.claim.sub', p_actor_id::text, true);
  PERFORM pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.jsonb_build_object('sub',p_actor_id::text,'role','authenticated')::text,
    true
  );

  SELECT public.baran_submit_owner_funding_request(
    (p_args->>'p_amount')::numeric,
    p_args->>'p_currency',
    p_args->>'p_transfer_reference',
    p_args->>'p_receipt_path'
  ) INTO v_result;

  RETURN coalesce(v_result,'{}'::jsonb);
END;
$function$;

DROP FUNCTION IF EXISTS public.baran_exchange_wallet_currency(uuid,text,numeric);
DROP FUNCTION IF EXISTS public.baran_get_wallet_exchange_settings();
DROP FUNCTION IF EXISTS public.baran_update_wallet_exchange_rates(numeric,numeric);
DROP FUNCTION IF EXISTS public.baran_submit_owner_usd_sale_request(uuid,numeric,text,text);
DROP TABLE IF EXISTS public.wallet_exchange_settings;
