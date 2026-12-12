
DO $migration$
DECLARE
  v_definition text;
  v_count integer;
BEGIN
  v_definition := pg_get_functiondef(
    'public.baran_supplier_record_balance(uuid,numeric,text,jsonb)'::regprocedure
  );
  v_count := (
    length(v_definition) - length(replace(v_definition, 'p_supplier_id::text', ''))
  ) / length('p_supplier_id::text');

  IF v_count <> 2 THEN
    RAISE EXCEPTION 'Expected exactly 2 supplier UUID text casts in balance recorder, found %', v_count;
  END IF;

  v_definition := replace(v_definition, 'p_supplier_id::text', 'p_supplier_id');
  EXECUTE v_definition;
END
$migration$;
