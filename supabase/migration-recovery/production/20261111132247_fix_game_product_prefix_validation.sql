DO $migration$
DECLARE
  v_definition text;
  v_start integer;
  v_end integer;
BEGIN
  SELECT pg_get_functiondef('public.baran_create_wallet_order(text,integer,text,text,uuid)'::regprocedure)
  INTO v_definition;
  v_start := position('IF (p_product_code LIKE' in v_definition);
  v_end := position(E'\n     AND (v_player_id' in substring(v_definition from v_start));
  IF v_start = 0 OR v_end = 0 THEN
    RAISE EXCEPTION 'Expected game product prefix validation not found; no function was changed.';
  END IF;
  v_end := v_start + v_end - 1;
  v_definition := substring(v_definition from 1 for v_start - 1)
    || 'IF (left(p_product_code,5)=''PUBG_'' OR left(p_product_code,9)=''FREEFIRE_'')'
    || substring(v_definition from v_end);
  EXECUTE v_definition;
END
$migration$;