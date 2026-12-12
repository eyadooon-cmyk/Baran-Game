
DO $migration$
DECLARE
  v_prepare text;
  v_preflight text;
BEGIN
  v_prepare := pg_get_functiondef(
    'public.baran_supplier_prepare_order(uuid)'::regprocedure
  );
  IF position('v_balance is null or v_balance_status<>''ok''' in v_prepare) = 0 THEN
    RAISE EXCEPTION 'Expected supplier prepare balance-status gate was not found';
  END IF;
  v_prepare := replace(
    v_prepare,
    'v_balance is null or v_balance_status<>''ok''',
    'v_balance is null or v_balance_status not in (''ok'',''low'')'
  );
  EXECUTE v_prepare;

  v_preflight := pg_get_functiondef(
    'public.baran_order_preflight(uuid,text,integer,text,text)'::regprocedure
  );
  IF position('v_snapshot.status<>''ok''' in v_preflight) = 0 THEN
    RAISE EXCEPTION 'Expected supplier preflight balance-status gate was not found';
  END IF;
  v_preflight := replace(
    v_preflight,
    'v_snapshot.status<>''ok''',
    'v_snapshot.status not in (''ok'',''low'')'
  );
  EXECUTE v_preflight;
END
$migration$;
