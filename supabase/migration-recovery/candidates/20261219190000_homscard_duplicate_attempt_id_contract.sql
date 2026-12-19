-- Candidate only: NOT a deployable migration.
-- Narrowly add the existing exact supplier attempt id to the duplicate JSON response.
-- This preserves both overload signatures and all checkout/dispatch behavior.
DO $baran$
DECLARE
  v_def text;
  v_old text := $old$
    RETURN jsonb_build_object('success',true,'duplicate',true,'order_id',v_existing.id,
      'status',v_existing.status,'supplier_order_uuid',v_supplier_uuid,
      'supplier_sku',v_supplier_sku,'quantity',v_existing.quantity);
$old$;
  v_new text := $new$
    RETURN jsonb_build_object('success',true,'duplicate',true,'order_id',v_existing.id,
      'status',v_existing.status,'supplier_order_uuid',v_supplier_uuid,
      'supplier_sku',v_supplier_sku,'attempt_id',v_attempt_id,'quantity',v_existing.quantity);
$new$;
BEGIN
  SELECT pg_get_functiondef(
    'public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric)'::regprocedure
  ) INTO v_def;

  IF v_def IS NULL THEN
    RAISE EXCEPTION 'Live-cost selected checkout overload is missing; no function changed';
  END IF;
  IF position(v_old IN v_def)=0
     OR length(v_def)-length(replace(v_def,v_old,''))<>length(v_old) THEN
    RAISE EXCEPTION 'Expected exactly one duplicate response contract; no function changed';
  END IF;

  v_def:=replace(v_def,v_old,v_new);
  EXECUTE v_def;
END
$baran$;
