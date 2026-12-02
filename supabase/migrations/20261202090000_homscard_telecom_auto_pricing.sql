-- Keep HomsCard telecom product pricing synchronized with the selected local margin.
-- Telecom uses a transparent 1% product margin; all other existing category rules remain unchanged.
CREATE OR REPLACE FUNCTION public.sync_homscard_product_usd_price()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  supplier_name text;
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

  UPDATE public.products p
  SET markup_percent = CASE WHEN p.category = 'telecom' THEN 1 ELSE p.markup_percent END,
      price_usd = CASE
        WHEN p.category = 'telecom' THEN round(NEW.unit_cost * 1.01, 8)
        ELSE greatest(coalesce(p.price_usd, 0), round(NEW.unit_cost * (1 + p.markup_percent / 100), 2))
      END,
      price_syp = CASE
        WHEN p.category = 'telecom' THEN round(
          round(NEW.unit_cost * 1.01, 8)
          * ss.market_exchange_rate
          * (1 + ss.fx_buffer_percent / 100) / 100,
          2
        )
        ELSE p.price_syp
      END,
      updated_at = now()
  FROM public.store_settings ss
  WHERE ss.id = 'main'
    AND p.id = NEW.product_id
    AND p.category IN ('game','app','telecom');

  RETURN NEW;
END;
$function$;

-- Apply the agreed 1% margin only to hidden, inactive HomsCard telecom drafts.
-- Existing live products and all BARO records are left untouched.
UPDATE public.products p
SET markup_percent = 1.000,
    price_usd = round(sp.unit_cost * 1.01, 8),
    price_syp = round(
      round(sp.unit_cost * 1.01, 8)
      * ss.market_exchange_rate
      * (1 + ss.fx_buffer_percent / 100) / 100,
      2
    ),
    updated_at = now()
FROM public.supplier_products sp
JOIN public.suppliers su ON su.id = sp.supplier_id
CROSS JOIN public.store_settings ss
WHERE sp.product_id = p.id
  AND su.name = 'HomsCard'
  AND sp.is_preferred = true
  AND sp.currency = 'USD'
  AND sp.unit_cost > 0
  AND p.category = 'telecom'
  AND p.is_active = false
  AND p.catalog_visible = false
  AND ss.id = 'main';
