DO $migration$
DECLARE
  v_definition text;
  v_old text := E'  IF NOT FOUND THEN\n    RAISE EXCEPTION ''المنتج غير متاح حالياً.'' USING errcode=''P0002'';\n  END IF;\n\n  IF v_product_category=''game''';
  v_new text := E'  IF NOT FOUND THEN\n    RAISE EXCEPTION ''المنتج غير متاح حالياً.'' USING errcode=''P0002'';\n  END IF;\n\n  -- Never charge a customer unless this product has an active, explicitly execution-enabled supplier integration.\n  IF NOT EXISTS (\n    SELECT 1\n    FROM public.products p\n    JOIN public.supplier_products sp ON sp.product_id = p.id\n    JOIN public.suppliers s ON s.id = sp.supplier_id AND s.is_active = true\n    JOIN private.baran_supplier_api_configs c ON c.supplier_id = s.id\n    WHERE p.product_code = p_product_code\n      AND p.is_active = true\n      AND c.integration_enabled = true\n      AND c.execution_enabled = true\n      AND c.api_base_url IS NOT NULL\n      AND c.auth_secret_name IS NOT NULL\n      AND c.create_order_path IS NOT NULL\n  ) THEN\n    RAISE EXCEPTION ''الشراء غير متاح حالياً: لم يتم اعتماد مورد وتنشيط تنفيذ API لهذا المنتج.'' USING errcode=''55000'';\n  END IF;\n\n  IF v_product_category=''game''';
BEGIN
  SELECT pg_get_functiondef('public.baran_create_wallet_order(text,integer,text,text,uuid)'::regprocedure)
  INTO v_definition;
  IF position(v_old in v_definition) = 0 THEN
    RAISE EXCEPTION 'Expected order validation block not found; no function was changed.';
  END IF;
  v_definition := replace(v_definition, v_old, v_new);
  EXECUTE v_definition;
END
$migration$;