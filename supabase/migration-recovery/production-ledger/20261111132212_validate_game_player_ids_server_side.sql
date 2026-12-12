DO $migration$
DECLARE
  v_definition text;
  v_old text := E'  IF v_product_category=''game'' AND (v_player_id IS NULL OR char_length(v_player_id)<3) THEN\n    RAISE EXCEPTION ''أدخل معرّف اللاعب بشكل صحيح.'' USING errcode=''22023'';\n  END IF;';
  v_new text := E'  IF v_product_category=''game'' AND (v_player_id IS NULL OR char_length(v_player_id)<3) THEN\n    RAISE EXCEPTION ''أدخل معرّف اللاعب بشكل صحيح.'' USING errcode=''22023'';\n  END IF;\n\n  IF (p_product_code LIKE ''PUBG\\_%'' ESCAPE ''\\'' OR p_product_code LIKE ''FREEFIRE\\_%'' ESCAPE ''\\'')\n     AND (v_player_id IS NULL OR v_player_id !~ ''^[0-9]{5,24}$'') THEN\n    RAISE EXCEPTION ''أدخل Player ID رقمياً صحيحاً من 5 إلى 24 رقماً.'' USING errcode=''22023'';\n  END IF;';
BEGIN
  SELECT pg_get_functiondef('public.baran_create_wallet_order(text,integer,text,text,uuid)'::regprocedure)
  INTO v_definition;
  IF position(v_old in v_definition) = 0 THEN
    RAISE EXCEPTION 'Expected Player ID validation block not found; no function was changed.';
  END IF;
  v_definition := replace(v_definition, v_old, v_new);
  EXECUTE v_definition;
END
$migration$;