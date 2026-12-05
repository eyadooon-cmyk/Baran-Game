-- Set the HomsCard telecom target margin to 2% and keep customer prices upward-only.
-- The 30-minute catalog sync updates preferred USD supplier costs; this trigger raises
-- retail USD/SYP prices when supplier cost rises, while a supplier-cost decrease never
-- reduces an already displayed customer price. Wallets and game/app pricing are unchanged.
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
  SET markup_percent = CASE WHEN p.category = 'telecom' THEN 2 ELSE p.markup_percent END,
      price_usd = CASE
        WHEN p.category = 'telecom' THEN greatest(
          coalesce(p.price_usd, 0),
          round(NEW.unit_cost * 1.02, 8)
        )
        ELSE greatest(
          coalesce(p.price_usd, 0),
          round(NEW.unit_cost * (1 + p.markup_percent / 100), 2)
        )
      END,
      price_syp = CASE
        WHEN p.category = 'telecom' THEN greatest(
          coalesce(p.price_syp, 0),
          round(
            greatest(
              coalesce(p.price_usd, 0),
              round(NEW.unit_cost * 1.02, 8)
            )
            * ss.market_exchange_rate
            * (1 + ss.fx_buffer_percent / 100) / 100,
            2
          )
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

-- Apply the new 2% telecom target to every existing preferred HomsCard USD mapping.
-- greatest() deliberately preserves any higher customer price already in the store.
UPDATE public.products p
SET markup_percent = 2,
    price_usd = greatest(coalesce(p.price_usd, 0), round(sp.unit_cost * 1.02, 8)),
    price_syp = greatest(
      coalesce(p.price_syp, 0),
      round(
        greatest(coalesce(p.price_usd, 0), round(sp.unit_cost * 1.02, 8))
        * ss.market_exchange_rate
        * (1 + ss.fx_buffer_percent / 100) / 100,
        2
      )
    ),
    updated_at = now()
FROM public.supplier_products sp
JOIN public.suppliers s ON s.id = sp.supplier_id
CROSS JOIN public.store_settings ss
WHERE sp.product_id = p.id
  AND lower(s.name) = 'homscard'
  AND s.is_active = true
  AND sp.is_preferred = true
  AND sp.currency = 'USD'
  AND sp.unit_cost > 0
  AND ss.id = 'main'
  AND p.category = 'telecom';
