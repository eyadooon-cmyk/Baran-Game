-- Disposable copy of the production HomsCard cost-sync trigger lock behavior.
-- Adds only a deterministic pause before the trigger's products UPDATE so a two-session
-- PostgreSQL test can expose the mapping -> product lock edge. Never run in production.

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.supplier_products
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE OR REPLACE FUNCTION public.sync_homscard_product_usd_price_test()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  supplier_name text;
  pause_seconds numeric := coalesce(
    nullif(current_setting('baran.test_cost_trigger_pause_seconds', true), '')::numeric, 0
  );
BEGIN
  IF NEW.is_preferred IS DISTINCT FROM true
     OR NEW.currency <> 'USD'
     OR NEW.unit_cost IS NULL
     OR NEW.unit_cost <= 0 THEN
    RETURN NEW;
  END IF;

  SELECT s.name INTO supplier_name
  FROM public.suppliers s
  WHERE s.id = NEW.supplier_id;

  IF supplier_name <> 'HomsCard' THEN
    RETURN NEW;
  END IF;

  IF pause_seconds > 0 THEN
    PERFORM pg_sleep(least(pause_seconds, 5));
  END IF;

  -- Mirrors the production AFTER supplier_products UPDATE trigger's mapping-to-product
  -- row-lock edge and upward-only USD pricing rule. SYP is seeded above the required
  -- floor in this fixture so the captured checkout can validate the updated USD price.
  UPDATE public.products p
  SET price_usd = greatest(
        coalesce(p.price_usd, 0),
        round(NEW.unit_cost * (1 + p.markup_percent / 100), 2)
      ),
      updated_at = now()
  WHERE p.id = NEW.product_id
    AND p.category IN ('game','app');

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS supplier_products_sync_homscard_usd_price_test
  ON public.supplier_products;
CREATE TRIGGER supplier_products_sync_homscard_usd_price_test
AFTER INSERT OR UPDATE OF unit_cost, currency, is_preferred, supplier_id, product_id
ON public.supplier_products
FOR EACH ROW
EXECUTE FUNCTION public.sync_homscard_product_usd_price_test();

UPDATE public.products
SET price_usd=4.40,price_syp=1000,markup_percent=10,is_active=true,catalog_visible=true
WHERE product_code='HOMSCARD_TEST_ORDER';
UPDATE public.supplier_products
SET unit_cost=4.00,currency='USD',is_preferred=true
WHERE supplier_sku='12345';
