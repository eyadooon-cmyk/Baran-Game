-- A supplier SKU must identify at most one local product per supplier.
-- Empty/null SKUs are intentionally excluded for legacy/manual mappings.
-- The preflight audit confirmed there are no duplicate non-empty supplier SKUs.
CREATE UNIQUE INDEX IF NOT EXISTS supplier_products_supplier_sku_key
  ON public.supplier_products (supplier_id, supplier_sku)
  WHERE supplier_sku IS NOT NULL AND btrim(supplier_sku) <> '';
